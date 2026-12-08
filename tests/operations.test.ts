/** AC15-AC22: lifecycle, cancellation, resources, analytics and persistence over real HTTP. */
import { spawn } from "node:child_process";
import { PrismaClient, type Status } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DEMO_PASSWORD } from "../prisma/demo";
import { cancelBlockedReason } from "../src/lib/appointments";
import { addDays, istDate, istToUtc } from "../src/lib/time";
import { BASE_URL, TEST_DB_URL } from "./env";

const db = new PrismaClient({ datasourceUrl: TEST_DB_URL });
const day = (n: number) => addDays(istDate(), n);
const at = (n: number, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return istToUtc(day(n), h * 60 + m);
};

function client() {
  let cookie = "";
  const call = async (method: string, path: string, body?: unknown, base = BASE_URL) => {
    const res = await fetch(base + path, {
      method,
      headers: { cookie, ...(method === "GET" ? {} : { "content-type": "application/json" }) },
      body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
    });
    const set = res.headers.getSetCookie().find((c) => c.startsWith("ss_session="));
    if (set) cookie = set.split(";")[0];
    return { status: res.status, ...((await res.json()) as { data?: any; error?: any }) };
  };
  return {
    get: (p: string, base?: string) => call("GET", p, undefined, base),
    post: (p: string, b?: unknown) => call("POST", p, b),
    patch: (p: string, b?: unknown) => call("PATCH", p, b),
    login: (who: string) => call("POST", "/api/auth/login", { email: `${who}@slotsync.test`, password: DEMO_PASSWORD }),
  };
}

const asha = client();
const rohan = client();
const manager = client();
let ashaId = "";
let cars: string[] = [];
let n = 0;

/** Inserts a known row directly, for dates the booking API would refuse (past or minutes from now). */
function fixture(startAt: Date, o: Partial<{ min: number; price: number; bay: number; tech: number; car: number; status: Status }> = {}) {
  const min = o.min ?? 30;
  return db.appointment.create({
    data: {
      reference: `SS-T${String(++n).padStart(5, "0")}`,
      customerId: ashaId,
      vehicleId: cars[o.car ?? 0],
      serviceId: "brake",
      bayId: `bay-${o.bay ?? 1}`,
      technicianId: `tech-${o.tech ?? 1}`,
      startAt,
      endAt: new Date(startAt.getTime() + min * 60_000),
      durationMin: min,
      priceInr: o.price ?? 499,
      status: o.status ?? "CONFIRMED",
    },
  });
}
const advance = (id: string, fromStatus: Status, toStatus: Status, who = manager) =>
  who.post(`/api/appointments/${id}/status`, { fromStatus, toStatus });
const minutesFromNow = (m: number) => new Date(Date.now() + m * 60_000);

async function reset() {
  await db.$executeRaw`TRUNCATE "AppointmentEvent", "Appointment" CASCADE`;
  await db.bay.updateMany({ data: { isActive: true } });
  await db.technician.updateMany({ data: { isActive: true } });
}

beforeAll(async () => {
  await reset();
  for (const [c, who] of [[asha, "asha"], [rohan, "rohan"], [manager, "manager"]] as const) await c.login(who);
  const user = await db.user.findUniqueOrThrow({ where: { email: "asha@slotsync.test" }, include: { vehicles: true } });
  ashaId = user.id;
  await db.vehicle.deleteMany({ where: { registrationNumber: { startsWith: "OP" } } });
  for (let i = 0; i < 4; i++) {
    const v = await db.vehicle.create({
      data: { ownerId: ashaId, manufacturer: "Kia", model: "Sonet", registrationNumber: `OP01AA000${i}`, year: 2022, fuelType: "PETROL" },
    });
    cars.push(v.id);
  }
});
beforeEach(reset);
afterAll(async () => {
  await reset();
  await db.$disconnect();
});

describe("AC15 cancellation rules", () => {
  it("allows exactly two hours of notice and nothing less", () => {
    const user = { id: "u", name: "u", email: "u", role: "CUSTOMER" as const };
    const now = new Date("2026-01-01T00:00:00Z");
    expect(cancelBlockedReason(user, "CONFIRMED", new Date("2026-01-01T02:00:00.000Z"), now)).toBeNull();
    expect(cancelBlockedReason(user, "CONFIRMED", new Date("2026-01-01T01:59:59.999Z"), now)).toMatch(/two hours/);
  });

  it("enforces the notice period, ownership and status over HTTP", async () => {
    const soon = await fixture(minutesFromNow(119));
    const later = await fixture(minutesFromNow(121), { bay: 2, tech: 2, car: 1 });

    const detail = (await asha.get(`/api/appointments/${soon.id}`)).data;
    expect(detail).toMatchObject({ canCancel: false, nextStatus: null });
    expect((await asha.post(`/api/appointments/${soon.id}/cancel`)).error.code).toBe("CANCEL_NOT_ALLOWED");
    expect((await rohan.post(`/api/appointments/${later.id}/cancel`)).status).toBe(404);

    const done = await asha.post(`/api/appointments/${later.id}/cancel`);
    expect(done.data.status).toBe("CANCELLED");
    expect((await asha.post(`/api/appointments/${later.id}/cancel`)).error.code).toBe("CANCEL_NOT_ALLOWED");
  });

  it("requires a reason from managers and records it with the actor", async () => {
    const a = await fixture(minutesFromNow(30));
    expect((await manager.post(`/api/appointments/${a.id}/cancel`, {})).error.fields.reason).toBeTruthy();
    expect((await manager.post(`/api/appointments/${a.id}/cancel`, { reason: "   " })).status).toBe(400);
    const r = await manager.post(`/api/appointments/${a.id}/cancel`, { reason: "Lift under repair" });
    expect(r.data.events.at(-1)).toMatchObject({ status: "CANCELLED", remark: "Lift under repair", actor: { role: "MANAGER" } });
    expect((await asha.get(`/api/appointments/${a.id}`)).data.events.at(-1).remark).toBe("Lift under repair");
  });
});

describe("AC16 capacity release", () => {
  it("frees the bay and technician when a booking is cancelled, but not when completed", async () => {
    const startAt = at(3, "10:00").toISOString();
    const book = (car: number) => asha.post("/api/appointments", { vehicleId: cars[car], serviceId: "general", startAt });
    const first = [await book(0), await book(1), await book(2)];
    expect((await book(3)).error.code).toBe("SLOT_UNAVAILABLE");

    await db.appointment.update({ where: { id: first[1].data.id }, data: { status: "COMPLETED" } });
    expect((await book(3)).status).toBe(409);

    await asha.post(`/api/appointments/${first[0].data.id}/cancel`);
    const retry = await book(3);
    expect(retry.status).toBe(201);
    expect(retry.data.bay.id).toBe(first[0].data.bay.id);
  });
});

describe("AC17-AC18 lifecycle", () => {
  it("walks every legal step once and keeps the history", async () => {
    const a = await fixture(at(0, "09:00"));
    const steps: Status[] = ["CONFIRMED", "CHECKED_IN", "IN_PROGRESS", "READY_FOR_PICKUP", "COMPLETED"];
    for (let i = 0; i < steps.length - 1; i++) {
      const r = await advance(a.id, steps[i], steps[i + 1]);
      expect(r.data.status).toBe(steps[i + 1]);
      expect(r.data.nextStatus).toBe(steps[i + 2] ?? null);
    }
    const detail = (await asha.get(`/api/appointments/${a.id}`)).data;
    expect(detail.events.map((e: any) => e.status)).toEqual(steps.slice(1));
    expect(detail.events.every((e: any) => e.actor.role === "MANAGER" && e.at)).toBe(true);
  });

  it("rejects skips, reversals, reopening, stale writes and customers", async () => {
    const a = await fixture(at(0, "09:00"));
    expect((await advance(a.id, "CONFIRMED", "IN_PROGRESS")).error.code).toBe("INVALID_TRANSITION");
    expect((await advance(a.id, "CONFIRMED", "CANCELLED")).error.code).toBe("INVALID_TRANSITION");
    expect((await advance(a.id, "CONFIRMED", "CHECKED_IN", asha)).status).toBe(403);
    expect((await advance(a.id, "IN_PROGRESS", "READY_FOR_PICKUP")).error.code).toBe("STALE_STATUS");
    for (const status of ["COMPLETED", "CANCELLED"] as const) {
      await db.appointment.update({ where: { id: a.id }, data: { status } });
      for (const to of ["CONFIRMED", "CHECKED_IN", "IN_PROGRESS"] as const) {
        expect((await advance(a.id, status, to)).error.code).toBe("INVALID_TRANSITION");
      }
      expect((await manager.post(`/api/appointments/${a.id}/cancel`, { reason: "x" })).status).toBe(409);
    }
  });

  it("blocks check-in before the service date", async () => {
    const a = await fixture(at(1, "09:00"));
    const r = await advance(a.id, "CONFIRMED", "CHECKED_IN");
    expect([r.status, r.error.code]).toEqual([409, "INVALID_TRANSITION"]);
  });

  it("lets only one of two simultaneous updates win and writes one history row", async () => {
    const a = await fixture(at(0, "09:00"));
    const race = await Promise.all([advance(a.id, "CONFIRMED", "CHECKED_IN"), advance(a.id, "CONFIRMED", "CHECKED_IN")]);
    expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await db.appointmentEvent.count({ where: { appointmentId: a.id } })).toBe(1);
  });

  it("stores manager remarks that the customer can read, and refuses customer remarks", async () => {
    const a = await fixture(at(1, "09:00"));
    expect((await asha.post(`/api/appointments/${a.id}/remarks`, { remark: "hi" })).status).toBe(403);
    expect((await manager.post(`/api/appointments/${a.id}/remarks`, { remark: "Front pads at 30%" })).status).toBe(201);
    const events = (await asha.get(`/api/appointments/${a.id}`)).data.events;
    expect(events).toMatchObject([{ status: null, remark: "Front pads at 30%" }]);
  });
});

describe("AC19-AC20 resources", () => {
  const setTech = (id: string, isActive: boolean, who = manager) => who.patch(`/api/manager/resources/technician/${id}`, { isActive });

  it("refuses deactivation while reservations end in the future, then allows it", async () => {
    const a = await fixture(at(2, "09:00"));
    expect((await setTech("tech-1", false)).error.code).toBe("RESOURCE_IN_USE");
    expect((await manager.patch("/api/manager/resources/bay/bay-1", { isActive: false })).error.code).toBe("RESOURCE_IN_USE");
    await manager.post(`/api/appointments/${a.id}/cancel`, { reason: "moved" });
    await fixture(at(-2, "09:00"), { status: "COMPLETED" }); // past work does not block
    expect((await setTech("tech-1", false)).status).toBe(200);
    expect((await setTech("tech-1", false, asha)).status).toBe(403);
  });

  it("gives unavailable resources no new bookings and reports schedules", async () => {
    for (const id of ["bay-1", "bay-2"]) expect((await manager.patch(`/api/manager/resources/bay/${id}`, { isActive: false })).status).toBe(200);
    const r = await asha.post("/api/appointments", { vehicleId: cars[0], serviceId: "oil", startAt: at(4, "10:00").toISOString() });
    expect(r.data.bay.id).toBe("bay-3");
    const view = (await manager.get(`/api/manager/resources?date=${day(4)}`)).data;
    expect(view.bays.map((b: any) => b.isActive)).toEqual([false, false, true]);
    expect(view.bays[2]).toMatchObject({ futureReservations: 1, reservedMin: 60, utilizationPct: 11.1 });
    expect(view.bays[2].schedule[0].id).toBe(r.data.id);
  });

  it("never lets a booking and a deactivation both succeed", async () => {
    const outcomes: string[] = [];
    for (let i = 0; i < 12; i++) {
      await reset();
      await db.technician.updateMany({ where: { id: { not: "tech-1" } }, data: { isActive: false } });
      const book = () => asha.post("/api/appointments", { vehicleId: cars[0], serviceId: "oil", startAt: at(5, "10:00").toISOString() });
      // Every third round gives the booking a head start so both winners are exercised.
      const toggle = async () => {
        if (i % 3 === 0) await new Promise((r) => setTimeout(r, 150));
        return setTech("tech-1", false);
      };
      const [b, t] = i % 2 ? await Promise.all([toggle(), book()]).then(([t, b]) => [b, t]) : await Promise.all([book(), toggle()]);
      outcomes.push(`${b.status}/${t.status}`);
      expect(["201/409", "409/200"]).toContain(`${b.status}/${t.status}`);
      const tech = await db.technician.findUniqueOrThrow({ where: { id: "tech-1" } });
      expect(tech.isActive).toBe((await db.appointment.count()) === 1);
    }
    console.log("booking/deactivation outcomes:", outcomes.join(" "));
    expect(new Set(outcomes).size).toBe(2);
  });
});

describe("AC21 analytics against known fixtures", () => {
  it("computes volume, revenue, counts and utilization", async () => {
    await fixture(at(-10, "09:00"), { min: 90, price: 1499, status: "COMPLETED" });
    await fixture(at(-10, "09:00"), { min: 60, price: 899, bay: 2, tech: 2, car: 1, status: "COMPLETED" });
    await fixture(at(-10, "13:00"), { min: 120, price: 1999, status: "CANCELLED" });
    await fixture(at(-9, "09:00"), { min: 30, price: 499 });

    const a = (await manager.get(`/api/manager/analytics?from=${day(-10)}&to=${day(-8)}`)).data;
    expect(a).toMatchObject({ completed: 2, cancelled: 1, estimatedRevenueInr: 2897, todayTotal: 0, upcoming: 0 });
    expect(a.volume.map((v: any) => v.count)).toEqual([2, 1, 0]);
    expect(a.bayUtilization[0]).toMatchObject({ reservedMin: 120, capacityMin: 1620, pct: 7.4 });
    expect(a.technicianUtilization[1]).toMatchObject({ reservedMin: 60, pct: 3.7 });

    const oneDay = (await manager.get(`/api/manager/resources?date=${day(-10)}`)).data;
    expect(oneDay.bays[0]).toMatchObject({ reservedMin: 90, utilizationPct: 16.7 });
    const schedule = (await manager.get(`/api/manager/schedule?date=${day(-10)}`)).data;
    expect(schedule.appointments).toHaveLength(2);
    expect(schedule.technicians).toHaveLength(4);

    const filtered = (await manager.get(`/api/appointments?status=COMPLETED&date=${day(-10)}&serviceId=brake&q=op01aa0001`)).data;
    expect(filtered).toHaveLength(1);
  });

  it("rejects bad periods and non-managers", async () => {
    expect((await manager.get(`/api/manager/analytics?from=${day(0)}&to=${day(-1)}`)).status).toBe(400);
    expect((await manager.get(`/api/manager/analytics?from=${day(-100)}&to=${day(0)}`)).status).toBe(400);
    expect((await asha.get("/api/manager/analytics")).status).toBe(403);
  });
});

describe("AC22 persistence", () => {
  it("serves the same history and session from a freshly started server process", async () => {
    const a = await fixture(at(0, "09:00"));
    await advance(a.id, "CONFIRMED", "CHECKED_IN");
    const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", "3101"], {
      env: { ...process.env, DATABASE_URL: TEST_DB_URL, DIRECT_URL: TEST_DB_URL, NODE_ENV: "production" },
      stdio: "ignore",
    });
    try {
      let detail: any;
      for (let i = 0; i < 40 && !detail; i++) {
        await new Promise((r) => setTimeout(r, 500));
        detail = await asha.get(`/api/appointments/${a.id}`, "http://localhost:3101").catch(() => null);
      }
      expect(detail.data.status).toBe("CHECKED_IN");
      expect(detail.data.events).toHaveLength(1);
    } finally {
      server.kill();
    }
  });
});
