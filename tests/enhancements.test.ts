/** G4: rescheduling, alternative slots and occupancy heatmap over real HTTP. */
import { PrismaClient, type Status } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DEMO_PASSWORD } from "../prisma/demo";
import { rescheduleBlockedReason } from "../src/lib/appointments";
import { addDays, istDate, istToUtc } from "../src/lib/time";
import { BASE_URL, TEST_DB_URL } from "./env";

const db = new PrismaClient({ datasourceUrl: TEST_DB_URL });
const day = (n: number) => addDays(istDate(), n);
const at = (n: number, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return istToUtc(day(n), h * 60 + m).toISOString();
};

function client() {
  let cookie = "";
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(BASE_URL + path, {
      method,
      headers: { cookie, ...(method === "GET" ? {} : { "content-type": "application/json" }) },
      body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
    });
    const set = res.headers.getSetCookie().find((c) => c.startsWith("ss_session="));
    if (set) cookie = set.split(";")[0];
    return { status: res.status, ...((await res.json()) as { data?: any; error?: any }) };
  };
  return {
    get: (p: string) => call("GET", p),
    post: (p: string, b?: unknown) => call("POST", p, b),
    patch: (p: string, b?: unknown) => call("PATCH", p, b),
    login: (who: string) => call("POST", "/api/auth/login", { email: `${who}@slotsync.test`, password: DEMO_PASSWORD }),
  };
}

const asha = client();
const rohan = client();
const manager = client();
let ashaId = "";
const cars: string[] = [];
let n = 0;

const book = (car: number, startAt: string, serviceId = "general") =>
  asha.post("/api/appointments", { vehicleId: cars[car], serviceId, startAt });
const move = (a: { id: string; startAt: string }, startAt: string, who = asha) =>
  who.post(`/api/appointments/${a.id}/reschedule`, { fromStartAt: a.startAt, startAt });
const row = (id: string) =>
  db.appointment.findUniqueOrThrow({ where: { id }, include: { _count: { select: { events: true } } } });
const fixture = (startAt: Date, o: { min?: number; bay?: number; car?: number; status?: Status } = {}) =>
  db.appointment.create({
    data: {
      reference: `SS-G${String(++n).padStart(5, "0")}`, customerId: ashaId, vehicleId: cars[o.car ?? 0], serviceId: "brake",
      bayId: `bay-${o.bay ?? 1}`, technicianId: `tech-${o.bay ?? 1}`, startAt, durationMin: o.min ?? 30,
      endAt: new Date(startAt.getTime() + (o.min ?? 30) * 60_000), priceInr: 499, status: o.status ?? "CONFIRMED",
    },
  });
/** Occupies all three bays with the first three cars. */
async function fill(startAt: string, serviceId = "general") {
  const list = [await book(0, startAt, serviceId), await book(1, startAt, serviceId), await book(2, startAt, serviceId)];
  expect(list.map((r) => r.status)).toEqual([201, 201, 201]);
  return list.map((r) => r.data);
}
async function reset() {
  await db.$executeRaw`TRUNCATE "AppointmentEvent", "Appointment" CASCADE`;
  await db.bay.updateMany({ data: { isActive: true } });
  await db.technician.updateMany({ data: { isActive: true } });
}

beforeAll(async () => {
  await reset();
  for (const [c, who] of [[asha, "asha"], [rohan, "rohan"], [manager, "manager"]] as const) await c.login(who);
  ashaId = (await db.user.findUniqueOrThrow({ where: { email: "asha@slotsync.test" } })).id;
  await db.vehicle.deleteMany({ where: { registrationNumber: { startsWith: "EN" } } });
  for (let i = 0; i < 5; i++) {
    const v = await db.vehicle.create({
      data: { ownerId: ashaId, manufacturer: "Kia", model: "Sonet", registrationNumber: `EN01AA000${i}`, year: 2022, fuelType: "PETROL" },
    });
    cars.push(v.id);
  }
});
beforeEach(reset);
afterAll(async () => {
  await reset();
  await db.$disconnect();
});

describe("rescheduling", () => {
  it("moves the booking, keeps reference and price, and records audit history", async () => {
    const a = (await book(0, at(3, "10:00"))).data;
    const r = await move(a, at(4, "14:00"));
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ reference: a.reference, priceInr: a.priceInr, status: "CONFIRMED", startAt: at(4, "14:00"), endAt: at(4, "15:30"), canReschedule: true });
    expect(r.data.events.at(-1)).toMatchObject({ status: null, reschedule: { fromStartAt: a.startAt, toStartAt: at(4, "14:00") } });
    expect((await manager.get(`/api/manager/schedule?date=${day(4)}`)).data.appointments.map((x: any) => x.id)).toEqual([a.id]);
    expect((await manager.get(`/api/manager/schedule?date=${day(3)}`)).data.appointments).toEqual([]);
  });

  it("ignores its own reservation, even when every bay is taken", async () => {
    const [first] = await fill(at(3, "10:00"));
    const grid = (await asha.get(`/api/availability?vehicleId=${cars[0]}&serviceId=general&date=${day(3)}&appointmentId=${first.id}`)).data.slots;
    expect(grid.find((s: any) => s.startAt === at(3, "10:15")).available).toBe(true);
    const r = await move(first, at(3, "10:15"));
    expect(r.status).toBe(200);
    expect(r.data.bay.id).toBe(first.bay.id);
  });

  it("leaves the original unchanged when the target is full, invalid or conflicting", async () => {
    await fill(at(3, "10:00"));
    const a = (await book(3, at(4, "10:00"))).data;
    const own = (await book(0, at(5, "10:00"))).data;
    const before = await row(a.id);
    expect((await move(a, at(3, "10:00"))).error.code).toBe("SLOT_UNAVAILABLE");
    for (const t of [at(-1, "10:00"), at(4, "10:10"), at(4, "17:00"), a.startAt]) {
      expect((await move(a, t)).error.code, t).toBe("INVALID_SLOT");
    }
    const other = (await book(3, at(6, "10:00"))).data;
    expect((await move(other, at(4, "10:30"))).error.code).toBe("VEHICLE_CONFLICT");
    expect(await row(a.id)).toEqual(before);
    expect(own.status).toBe("CONFIRMED");
  });

  it("rolls back the move if writing the history fails", async () => {
    const a = (await book(0, at(3, "10:00"))).data;
    const before = await row(a.id);
    await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION test_fail_history() RETURNS trigger AS $$ BEGIN IF NEW.reschedule IS NOT NULL THEN RAISE EXCEPTION 'forced'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
    await db.$executeRawUnsafe(`CREATE TRIGGER test_fail_history BEFORE INSERT ON "AppointmentEvent" FOR EACH ROW EXECUTE FUNCTION test_fail_history()`);
    try {
      expect((await move(a, at(3, "14:00"))).status).toBe(500);
      expect(await row(a.id)).toEqual(before);
    } finally {
      await db.$executeRawUnsafe(`DROP TRIGGER test_fail_history ON "AppointmentEvent"`);
      await db.$executeRawUnsafe(`DROP FUNCTION test_fail_history()`);
    }
  });

  it("applies the two-hour cutoff to the original start, ownership, role and status", async () => {
    const user = { id: "u", name: "u", email: "u", role: "CUSTOMER" as const };
    const now = new Date("2026-01-01T00:00:00Z");
    expect(rescheduleBlockedReason(user, "CONFIRMED", new Date("2026-01-01T02:00:00.000Z"), now)).toBeNull();
    expect(rescheduleBlockedReason(user, "CONFIRMED", new Date("2026-01-01T01:59:59.999Z"), now)).toMatch(/two hours/);

    const soon = await fixture(new Date(Date.now() + 119 * 60_000));
    const later = await fixture(new Date(Date.now() + 121 * 60_000), { bay: 2, car: 1 });
    const dto = (x: { id: string; startAt: Date }) => ({ id: x.id, startAt: x.startAt.toISOString() });
    expect((await move(dto(soon), at(3, "10:00"))).error.code).toBe("RESCHEDULE_NOT_ALLOWED");
    expect((await move(dto(later), at(3, "10:00"), rohan)).status).toBe(404);
    expect((await move(dto(later), at(3, "10:00"), manager)).status).toBe(403);
    expect((await move(dto(later), at(3, "10:00"), client())).status).toBe(401);
    expect((await move(dto(later), at(3, "10:00"))).status).toBe(200);
    const done = await fixture(new Date(at(3, "14:00")), { status: "CHECKED_IN" });
    expect((await move(dto(done), at(4, "10:00"))).error.code).toBe("RESCHEDULE_NOT_ALLOWED");
  });

  it("gives the last bay to only one of a reschedule and a booking, or of two reschedules", async () => {
    const outcomes: string[] = [];
    for (let i = 0; i < 6; i++) {
      await reset();
      await book(0, at(3, "10:00"));
      await book(1, at(3, "10:00"));
      const a = (await book(2, at(4, "10:00"))).data;
      const b = i % 2 ? (await book(3, at(5, "10:00"))).data : null;
      const race = await Promise.all([move(a, at(3, "10:00")), b ? move(b, at(3, "10:00")) : book(3, at(3, "10:00"))]);
      expect(race.filter((r) => r.status < 300)).toHaveLength(1);
      expect(race.find((r) => r.status === 409)!.error.code).toBe("SLOT_UNAVAILABLE");
      expect(await db.appointment.count({ where: { startAt: new Date(at(3, "10:00")) } })).toBe(3);
      outcomes.push(race.map((r) => r.status).join("/"));
    }
    console.log("reschedule races:", outcomes.join(" "));
  });

  it("stays consistent against another reschedule, cancellation and deactivation", async () => {
    const a = (await book(0, at(3, "10:00"))).data;
    const twice = await Promise.all([move(a, at(3, "12:00")), move(a, at(3, "14:00"))]);
    expect(twice.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(twice.find((r) => r.status === 409)!.error.code).toBe("STALE_STATUS");

    const b = (await book(1, at(4, "10:00"))).data;
    const [moved, cancelled] = await Promise.all([move(b, at(4, "14:00")), asha.post(`/api/appointments/${b.id}/cancel`)]);
    expect(cancelled.status).toBe(200);
    expect([200, 409]).toContain(moved.status);
    expect((await row(b.id)).status).toBe("CANCELLED");

    for (let i = 0; i < 4; i++) {
      await reset();
      await db.technician.updateMany({ where: { id: { notIn: ["tech-1", "tech-2"] } }, data: { isActive: false } });
      const c = (await book(0, at(3, "10:00"))).data;
      await book(1, at(4, "10:00"));
      const target = c.technician.id === "tech-1" ? "tech-2" : "tech-1";
      await db.appointment.deleteMany({ where: { technicianId: target } });
      await Promise.all([move(c, at(5, "10:00")), manager.patch(`/api/manager/resources/technician/${target}`, { isActive: false })]);
      const tech = await db.technician.findUniqueOrThrow({ where: { id: target } });
      const future = await db.appointment.count({ where: { technicianId: target, status: { not: "CANCELLED" } } });
      expect(tech.isActive || future === 0).toBe(true);
    }
  });
});

describe("alternative slots", () => {
  const alternatives = async (car: number, startAt: string, serviceId = "general") =>
    (await asha.get(`/api/availability/alternatives?vehicleId=${cars[car]}&serviceId=${serviceId}&startAt=${encodeURIComponent(startAt)}`)).data.alternatives;

  it("returns the three closest free starts", async () => {
    await fill(at(3, "10:00"));
    const list = await alternatives(3, at(3, "10:00"));
    expect(list.map((x: any) => x.startAt)).toEqual([at(3, "11:30"), at(3, "11:45"), at(3, "12:00")]);
    expect(list[0]).toMatchObject({ durationMin: 90, reason: "1 h 30 min later, same day" });
  });

  it("breaks ties toward the earlier time", async () => {
    await fill(at(3, "12:00"), "brake");
    const list = await alternatives(3, at(3, "12:00"), "brake");
    expect(list.map((x: any) => x.startAt)).toEqual([at(3, "11:30"), at(3, "12:30"), at(3, "11:15")]);
  });

  it("is revalidated at confirmation when it has gone stale", async () => {
    await fill(at(3, "10:00"));
    const [suggestion] = await alternatives(3, at(3, "10:00"));
    await fill(suggestion.startAt);
    expect((await book(3, suggestion.startAt)).error.code).toBe("SLOT_UNAVAILABLE");
  });

  it("only works for the caller's own vehicle and appointment", async () => {
    const q = `vehicleId=${cars[0]}&serviceId=general&startAt=${encodeURIComponent(at(3, "10:00"))}`;
    expect((await rohan.get(`/api/availability/alternatives?${q}`)).status).toBe(404);
    expect((await manager.get(`/api/availability/alternatives?${q}`)).status).toBe(403);
    expect((await asha.get(`/api/availability/alternatives?${q}&appointmentId=nope`)).status).toBe(404);
  });
});

describe("occupancy heatmap", () => {
  it("splits real interval overlap into hourly buckets and ignores cancellations", async () => {
    await fixture(new Date(at(-10, "09:30")), { min: 90 });
    await fixture(new Date(at(-10, "10:00")), { min: 30, bay: 2, car: 1 });
    await fixture(new Date(at(-10, "10:00")), { min: 120, bay: 3, car: 2, status: "CANCELLED" });
    const h = (await manager.get(`/api/manager/heatmap?from=${day(-10)}&to=${day(-9)}`)).data;
    expect(h).toMatchObject({ bucketMin: 60, bayCount: 3 });
    expect(h.days).toHaveLength(2);
    expect(h.days[0].buckets).toHaveLength(9);
    expect(h.days[0].buckets.slice(0, 3)).toMatchObject([
      { startMin: 540, reservedMin: 30, capacityMin: 180, pct: 16.7, appointments: 1 },
      { startMin: 600, reservedMin: 90, pct: 50, appointments: 2 },
      { startMin: 660, reservedMin: 0, pct: 0, appointments: 0 },
    ]);
    expect(h.days[1].buckets.every((b: any) => b.reservedMin === 0)).toBe(true);
  });

  it("rejects long ranges and customers", async () => {
    expect((await manager.get(`/api/manager/heatmap?from=${day(-10)}&to=${day(0)}`)).status).toBe(400);
    expect((await asha.get("/api/manager/heatmap")).status).toBe(403);
  });
});
