/** End-to-end rules over real HTTP against the production build and a real PostgreSQL database. */
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEMO_PASSWORD } from "../prisma/demo";
import { addDays, istDate, istToUtc } from "../src/lib/time";
import { BASE_URL, TEST_DB_URL } from "./env";

const db = new PrismaClient({ datasourceUrl: TEST_DB_URL });
const day = (n: number) => addDays(istDate(), n);
const at = (n: number, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return istToUtc(day(n), h * 60 + m).toISOString();
};

type Reply = { status: number; data: any; error: any };

function client() {
  let cookie = "";
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> => {
    const res = await fetch(BASE_URL + path, {
      method,
      headers: { cookie, ...(method === "GET" ? {} : { "content-type": "application/json" }), ...headers },
      body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
    });
    const set = res.headers.getSetCookie().find((c) => c.startsWith("ss_session="));
    if (set) cookie = set.split(";")[0];
    return { status: res.status, ...(await res.json()) };
  };
  return {
    get: (p: string) => call("GET", p),
    post: (p: string, b?: unknown, h?: Record<string, string>) => call("POST", p, b, h),
    login: (email: string) => call("POST", "/api/auth/login", { email, password: DEMO_PASSWORD }),
  };
}

const asha = client();
const rohan = client();
const manager = client();
const ashaCars: string[] = [];
const rohanCars: string[] = [];
let plate = 1000;

const book = (c: ReturnType<typeof client>, vehicleId: string, startAt: string, serviceId = "general") =>
  c.post("/api/appointments", { vehicleId, serviceId, startAt });

beforeAll(async () => {
  await db.$executeRaw`TRUNCATE "AppointmentEvent", "Appointment", "Session" CASCADE`;
  await db.vehicle.deleteMany({ where: { registrationNumber: { startsWith: "TS" } } });
  await db.technician.updateMany({ data: { isActive: true } });
  for (const [c, email] of [[asha, "asha"], [rohan, "rohan"], [manager, "manager"]] as const) {
    expect((await c.login(`${email}@slotsync.test`)).status).toBe(200);
  }
  for (const [c, list] of [[asha, ashaCars], [rohan, rohanCars]] as const) {
    for (let i = 0; i < 5; i++) {
      const r = await c.post("/api/vehicles", {
        manufacturer: "Maruti", model: "Swift", registrationNumber: `ts 09 ab ${plate++}`, year: 2022, fuelType: "PETROL",
      });
      expect(r.status).toBe(201);
      list.push(r.data.id);
    }
  }
});
afterAll(() => db.$disconnect());

describe("authentication and authorization", () => {
  it("rejects anonymous and wrong-password requests", async () => {
    expect((await client().get("/api/appointments")).status).toBe(401);
    const bad = await client().post("/api/auth/login", { email: "asha@slotsync.test", password: "wrong" });
    expect(bad.status).toBe(401);
  });

  it("logout invalidates the session on the server", async () => {
    const c = client();
    await c.login("asha@slotsync.test");
    expect((await c.get("/api/auth/me")).data.role).toBe("CUSTOMER");
    await c.post("/api/auth/logout");
    expect((await c.get("/api/auth/me")).status).toBe(401);
  });

  it("rejects cross-origin mutations", async () => {
    const r = await asha.post("/api/vehicles", {}, { origin: "https://evil.example" });
    expect(r.status).toBe(403);
  });

  it("keeps customers out of manager APIs", async () => {
    expect((await asha.get("/api/manager/schedule")).status).toBe(403);
    expect((await manager.get("/api/manager/schedule")).status).toBe(200);
  });
});

describe("vehicles and catalogue", () => {
  it("validates input, normalises plates and refuses duplicates", async () => {
    const bad = await asha.post("/api/vehicles", { manufacturer: "", model: "x", registrationNumber: "!!", year: 1900, fuelType: "STEAM" });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.error.fields).sort()).toEqual(["fuelType", "manufacturer", "registrationNumber", "year"]);
    const dup = await rohan.post("/api/vehicles", { manufacturer: "Maruti", model: "Swift", registrationNumber: "TS09AB1000", year: 2022, fuelType: "PETROL" });
    expect(dup.error.code).toBe("DUPLICATE_REGISTRATION");
  });

  it("lists only own vehicles and all six services", async () => {
    const mine = (await rohan.get("/api/vehicles")).data.map((v: any) => v.id);
    expect(mine).not.toContain(ashaCars[0]);
    const services = (await asha.get("/api/services")).data;
    expect(services).toHaveLength(6);
  });
});

describe("booking rules", () => {
  it("creates an allocated appointment with server price, reference and history", async () => {
    const r = await book(asha, ashaCars[0], at(2, "10:00"));
    expect(r.status).toBe(201);
    expect(r.data.reference).toMatch(/^SS-[2-9A-Z]{6}$/);
    expect(r.data).toMatchObject({ status: "CONFIRMED", priceInr: 1499, endAt: at(2, "11:30") });
    expect(r.data.bay.id).toBeTruthy();
    expect(r.data.technician.id).toBeTruthy();
    expect(r.data.events).toHaveLength(1);

    const schedule = (await manager.get(`/api/manager/schedule?date=${day(2)}`)).data;
    expect(schedule.appointments.map((a: any) => a.id)).toContain(r.data.id);
    const found = (await manager.get(`/api/appointments?q=${r.data.reference}`)).data;
    expect(found).toHaveLength(1);

    expect((await rohan.get(`/api/appointments/${r.data.id}`)).status).toBe(404);
    expect((await rohan.get("/api/appointments")).data.map((a: any) => a.id)).not.toContain(r.data.id);
  });

  it("refuses another customer's vehicle and client-supplied price", async () => {
    expect((await book(rohan, ashaCars[1], at(3, "10:00"))).status).toBe(404);
    const r = await asha.post("/api/appointments", { vehicleId: ashaCars[1], serviceId: "general", startAt: at(3, "10:00"), priceInr: 1 });
    expect(r.status).toBe(400);
  });

  it("rejects past, off-grid and out-of-hours starts", async () => {
    for (const startAt of [at(-1, "10:00"), at(3, "10:10"), at(3, "08:45"), at(3, "16:45"), at(90, "10:00")]) {
      const r = await book(asha, ashaCars[1], startAt);
      expect([r.status, r.error?.code], startAt).toEqual([400, "INVALID_SLOT"]);
    }
    expect((await book(asha, ashaCars[1], at(3, "16:30"))).status).toBe(201); // ends exactly at 18:00
  });

  it("stops one vehicle being booked twice at once", async () => {
    expect((await book(asha, ashaCars[2], at(4, "10:00"))).status).toBe(201);
    const r = await book(asha, ashaCars[2], at(4, "10:45"), "brake");
    expect([r.status, r.error.code]).toEqual([409, "VEHICLE_CONFLICT"]);
  });

  it("allows back-to-back jobs but not overlap once all bays are taken", async () => {
    const first = [
      await book(asha, ashaCars[0], at(5, "10:00")),
      await book(asha, ashaCars[1], at(5, "10:00")),
      await book(rohan, rohanCars[0], at(5, "10:00")),
    ];
    expect(first.map((r) => r.status)).toEqual([201, 201, 201]);
    expect(new Set(first.map((r) => r.data.bay.id)).size).toBe(3);
    expect(new Set(first.map((r) => r.data.technician.id)).size).toBe(3);

    const overlap = await book(rohan, rohanCars[1], at(5, "11:15"));
    expect([overlap.status, overlap.error.code]).toEqual([409, "SLOT_UNAVAILABLE"]);

    const slots = (await rohan.get(`/api/availability?vehicleId=${rohanCars[1]}&serviceId=general&date=${day(5)}`)).data.slots;
    const slot = (t: string) => slots.find((s: any) => s.startAt === at(5, t));
    expect(slot("09:00")).toMatchObject({ available: false, reason: "FULL" }); // 09:00-10:30 overlaps
    expect(slot("11:15").available).toBe(false);
    expect(slot("11:30").available).toBe(true);
    expect(slots.at(-1).startAt).toBe(at(5, "16:30"));

    expect((await book(rohan, rohanCars[1], at(5, "11:30"))).status).toBe(201);
  });

  it("never allocates unavailable technicians", async () => {
    await db.technician.updateMany({ where: { id: { not: "tech-4" } }, data: { isActive: false } });
    try {
      const a = await book(asha, ashaCars[3], at(6, "10:00"));
      expect(a.data.technician.id).toBe("tech-4");
      expect((await book(rohan, rohanCars[3], at(6, "10:00"))).error.code).toBe("SLOT_UNAVAILABLE");
    } finally {
      await db.technician.updateMany({ data: { isActive: true } });
    }
  });
});

describe("concurrency", () => {
  it("gives the last bay to exactly one of two simultaneous requests, repeatedly", async () => {
    const outcomes: string[] = [];
    for (const d of [10, 11, 12, 13, 14]) {
      expect((await book(asha, ashaCars[0], at(d, "10:00"))).status).toBe(201);
      expect((await book(asha, ashaCars[1], at(d, "10:00"))).status).toBe(201);

      const race = await Promise.all([book(asha, ashaCars[2], at(d, "10:00")), book(rohan, rohanCars[2], at(d, "10:00"))]);
      expect(race.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(race.find((r) => r.status === 409)!.error.code).toBe("SLOT_UNAVAILABLE");
      expect(await db.appointment.count({ where: { startAt: new Date(at(d, "10:00")) } })).toBe(3);
      outcomes.push(race.map((r) => r.status).join("/"));
    }
    console.log("race outcomes (asha/rohan):", outcomes.join(" "));
  });

  it("holds capacity under a ten-request burst", async () => {
    const burst = await Promise.all([
      ...ashaCars.map((v) => book(asha, v, at(20, "14:00"))),
      ...rohanCars.map((v) => book(rohan, v, at(20, "14:00"))),
    ]);
    const statuses = burst.map((r) => r.status);
    console.log("burst statuses:", statuses.join(" "));
    expect(statuses.filter((s) => s === 201)).toHaveLength(3);
    expect(statuses.filter((s) => s === 409)).toHaveLength(7);
    expect(await db.appointment.count({ where: { startAt: new Date(at(20, "14:00")) } })).toBe(3);
  });

  it("database constraints reject an overlap even without the application lock", async () => {
    const existing = await db.appointment.findFirstOrThrow({ where: { startAt: new Date(at(20, "14:00")) } });
    const { id: _id, reference: _ref, createdAt: _c, ...copy } = existing;
    await expect(db.appointment.create({ data: { ...copy, reference: "SS-DUPTEST" } })).rejects.toThrow(/appointment_no_overlap/);
  });
});
