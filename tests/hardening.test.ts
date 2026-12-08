/** Login throttling and workload-aware technician allocation over real HTTP. */
import { PrismaClient, type Status } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DEMO_PASSWORD } from "../prisma/demo";
import { addDays, istDate, istToUtc } from "../src/lib/time";
import { BASE_URL, TEST_DB_URL } from "./env";

const db = new PrismaClient({ datasourceUrl: TEST_DB_URL });
const day = (n: number) => addDays(istDate(), n);
const at = (n: number, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return istToUtc(day(n), h * 60 + m).toISOString();
};

const signIn = async (email: string, password: string, address: string) => {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": address },
    body: JSON.stringify({ email, password }),
  });
  return {
    status: res.status,
    retryAfter: Number(res.headers.get("retry-after")),
    cookie: res.headers.getSetCookie()[0]?.split(";")[0] ?? "",
    ...((await res.json()) as { data?: any; error?: any }),
  };
};
const clearThrottle = () => db.$executeRaw`DELETE FROM "LoginThrottle"`;

describe("login rate limiting", () => {
  beforeEach(clearThrottle);

  it("lets only five of twelve simultaneous wrong guesses reach the password check", async () => {
    const burst = await Promise.all(Array.from({ length: 12 }, () => signIn("asha@slotsync.test", "wrong", "10.0.0.1")));
    expect(burst.filter((r) => r.status === 401)).toHaveLength(5);
    const limited = burst.filter((r) => r.status === 429);
    expect(limited).toHaveLength(7);
    expect(limited[0].error.code).toBe("RATE_LIMITED");
    expect(limited[0].retryAfter).toBeGreaterThan(0);
    expect(limited[0].retryAfter).toBeLessThanOrEqual(900);
    // Even the right password waits from that address, while other addresses are unaffected.
    expect((await signIn("asha@slotsync.test", DEMO_PASSWORD, "10.0.0.1")).status).toBe(429);
    expect((await signIn("asha@slotsync.test", DEMO_PASSWORD, "10.0.0.2")).status).toBe(200);
  });

  it("treats unknown emails exactly like real ones", async () => {
    const run = async (email: string, address: string) => {
      const out: unknown[] = [];
      for (let i = 0; i < 6; i++) {
        const r = await signIn(email, "wrong", address);
        out.push([r.status, r.error.code, r.error.message]);
      }
      return out;
    };
    expect(await run("nobody@slotsync.test", "10.0.1.1")).toEqual(await run("rohan@slotsync.test", "10.0.1.2"));
  });

  it("recovers after the window expires and resets after a successful login", async () => {
    for (let i = 0; i < 6; i++) await signIn("asha@slotsync.test", "wrong", "10.0.2.1");
    await db.$executeRaw`UPDATE "LoginThrottle" SET "expiresAt" = now() - interval '1 second'`;
    expect((await signIn("asha@slotsync.test", DEMO_PASSWORD, "10.0.2.1")).status).toBe(200);
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 4; i++) expect((await signIn("asha@slotsync.test", "wrong", "10.0.2.1")).status).toBe(401);
      expect((await signIn("asha@slotsync.test", DEMO_PASSWORD, "10.0.2.1")).status).toBe(200);
    }
  });

  it("caps one address across many emails and stops adding rows once blocked", async () => {
    const results = await Promise.all(Array.from({ length: 40 }, (_, i) => signIn(`guess${i}@slotsync.test`, "wrong", "10.0.3.1")));
    expect(results.filter((r) => r.status === 401)).toHaveLength(30);
    expect(results.filter((r) => r.status === 429)).toHaveLength(10);
    const [{ rows }] = await db.$queryRaw<{ rows: number }[]>`SELECT count(*)::int AS rows FROM "LoginThrottle"`;
    expect(rows).toBeLessThanOrEqual(31);
  });

  it("keeps successful demo logins unlimited", async () => {
    for (let i = 0; i < 35; i++) expect((await signIn("manager@slotsync.test", DEMO_PASSWORD, "10.0.4.1")).status).toBe(200);
  });
});

describe("workload-aware technician allocation", () => {
  let cookie = "";
  let userId = "";
  const cars: string[] = [];
  let n = 0;

  const post = async (path: string, body: unknown) => {
    const res = await fetch(BASE_URL + path, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    });
    return { status: res.status, ...((await res.json()) as { data?: any; error?: any }) };
  };
  const book = (car: number, startAt: string) => post("/api/appointments", { vehicleId: cars[car], serviceId: "brake", startAt });
  /** Existing work for a technician on day 3, in the morning unless stated. */
  const load = (tech: number, min: number, o: { hhmm?: string; status?: Status } = {}) => {
    const startAt = new Date(at(3, o.hhmm ?? "09:00"));
    return db.appointment.create({
      data: {
        reference: `SS-W${String(++n).padStart(5, "0")}`, customerId: userId, vehicleId: cars[(n % 3) + 2], serviceId: "brake",
        bayId: `bay-${((n - 1) % 3) + 1}`, technicianId: `tech-${tech}`, startAt, endAt: new Date(startAt.getTime() + min * 60_000),
        durationMin: min, priceInr: 499, status: o.status ?? "CONFIRMED",
      },
    });
  };
  const reset = async () => {
    await db.$executeRaw`TRUNCATE "AppointmentEvent", "Appointment" CASCADE`;
    await db.technician.updateMany({ data: { isActive: true } });
  };

  beforeAll(async () => {
    await clearThrottle();
    cookie = (await signIn("asha@slotsync.test", DEMO_PASSWORD, "10.0.9.1")).cookie;
    userId = (await db.user.findUniqueOrThrow({ where: { email: "asha@slotsync.test" } })).id;
    await reset();
    await db.vehicle.deleteMany({ where: { registrationNumber: { startsWith: "WL" } } });
    for (let i = 0; i < 6; i++) {
      const v = await db.vehicle.create({
        data: { ownerId: userId, manufacturer: "Kia", model: "Sonet", registrationNumber: `WL01AA000${i}`, year: 2022, fuelType: "PETROL" },
      });
      cars.push(v.id);
    }
  });
  beforeEach(reset);
  afterAll(async () => {
    await reset();
    await db.$disconnect();
  });

  it("chooses the least reserved technician and ignores cancelled work", async () => {
    await load(1, 90);
    await load(2, 60, { hhmm: "11:00" });
    await load(3, 30, { hhmm: "11:00" });
    await load(4, 120, { hhmm: "13:00" });
    await load(3, 240, { hhmm: "09:00", status: "CANCELLED" });
    expect((await book(0, at(3, "16:00"))).data.technician.id).toBe("tech-3");
  });

  it("breaks ties by lowest id", async () => {
    expect((await book(0, at(3, "16:00"))).data.technician.id).toBe("tech-1");
    await reset();
    await load(1, 60);
    expect((await book(0, at(3, "16:00"))).data.technician.id).toBe("tech-2");
  });

  it("skips unavailable technicians and those busy during the interval", async () => {
    await load(1, 60);
    await load(3, 30, { hhmm: "16:00" }); // lowest after tech-2 and tech-4, but busy at 16:00
    await load(4, 90, { hhmm: "11:00" });
    await db.technician.update({ where: { id: "tech-2" }, data: { isActive: false } });
    expect((await book(0, at(3, "16:00"))).data.technician.id).toBe("tech-1");
  });

  it("gives simultaneous bookings the two least-loaded technicians", async () => {
    await load(1, 120);
    await load(2, 90, { hhmm: "11:30" });
    const race = await Promise.all([book(0, at(3, "16:00")), book(1, at(3, "16:00"))]);
    expect(race.map((r) => r.status)).toEqual([201, 201]);
    expect(race.map((r) => r.data.technician.id).sort()).toEqual(["tech-3", "tech-4"]);
  });

  it("applies the same rule when rescheduling, not counting the moved job", async () => {
    const a = (await book(0, at(3, "14:00"))).data;
    expect(a.technician.id).toBe("tech-1");
    await load(2, 15);
    await load(3, 15);
    await load(4, 15);
    const same = await post(`/api/appointments/${a.id}/reschedule`, { fromStartAt: a.startAt, startAt: at(3, "15:00") });
    expect(same.data.technician.id).toBe("tech-1"); // its own 30 minutes are excluded, so tech-1 has none
    await load(1, 60, { hhmm: "11:00" });
    const moved = await post(`/api/appointments/${a.id}/reschedule`, { fromStartAt: same.data.startAt, startAt: at(3, "16:00") });
    expect(moved.data.technician.id).toBe("tech-2");
    expect(moved.data.bay.id).toBe(a.bay.id);
  });
});
