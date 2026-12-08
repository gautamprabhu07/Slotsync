/** Availability-aware waitlist over real HTTP. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { at, client, day, db, reset, setup } from "./helpers";

let s: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => (s = await setup("WT", 8)));
const clean = async () => {
  await db.$executeRaw`DELETE FROM "WaitlistEntry"`;
  await reset();
};
beforeEach(clean);
afterAll(async () => {
  await clean();
  await db.$disconnect();
});

/** 10:00-11:00 window for a 30-minute brake inspection on day 3. */
const join = (car = 0, o: Record<string, unknown> = {}, who = s.asha) =>
  who.post("/api/waitlist", { vehicleId: s.cars[car], serviceId: "brake", date: day(3), fromMin: 600, toMin: 660, ...o });
const claim = (id: string, startAt: string, who = s.asha) => who.post(`/api/waitlist/${id}/claim`, { startAt });
const mine = async () => (await s.asha.get("/api/waitlist")).data;
/** Fills all three bays from 10:00 to 11:00, using cars 5-7. */
const fillWindow = () =>
  Promise.all([1, 2, 3].map((bay) => s.fixture(at(3, "10:00"), { min: 60, bay, car: bay + 4 })));
const appointments = () => db.appointment.count();

describe("waitlist", () => {
  it("lists earliest opportunities from the scheduling engine and reserves nothing", async () => {
    const full = await fillWindow();
    const entry = (await join()).data;
    expect(entry).toMatchObject({ status: "WAITING", opportunities: [] });
    await db.appointment.update({ where: { id: full[1].id }, data: { status: "CANCELLED" } });
    expect((await mine())[0].opportunities.map((o: any) => o.startAt)).toEqual([at(3, "10:00"), at(3, "10:15"), at(3, "10:30")]);
    // Anyone can still take the slot: waiting gives no priority.
    const other = await s.asha.post("/api/appointments", { vehicleId: s.cars[1], serviceId: "brake", startAt: at(3, "10:00") });
    expect(other.status).toBe(201);
    expect((await mine())[0].opportunities.map((o: any) => o.startAt)).toEqual([at(3, "10:30")]);
  });

  it("enforces ownership and rejects invalid or duplicate entries", async () => {
    expect((await join(0, {}, s.rohan)).status).toBe(404); // not Rohan's vehicle
    expect((await join(0, {}, s.manager)).status).toBe(403);
    expect((await join(0, {}, client())).status).toBe(401);
    for (const bad of [{ date: day(-1) }, { date: day(61) }, { fromMin: 600, toMin: 615 }, { fromMin: 605 }, { toMin: 1095 }]) {
      expect((await join(0, bad)).status).toBe(400);
    }
    const race = await Promise.all([join(), join(), join(0, { fromMin: 720, toMin: 780 })]);
    expect(race.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(race.find((r) => r.status === 409)!.error.code).toBe("WAITLIST_DUPLICATE");

    const id = race.find((r) => r.status === 201)!.data.id;
    expect((await s.rohan.get("/api/waitlist")).data).toEqual([]);
    expect((await claim(id, at(3, "10:00"), s.rohan)).status).toBe(404);
    expect((await s.rohan.post(`/api/waitlist/${id}/withdraw`)).status).toBe(404);
    expect((await s.asha.post(`/api/waitlist/${id}/withdraw`)).data.status).toBe("WITHDRAWN");
    expect((await claim(id, at(3, "10:00"))).error.code).toBe("WAITLIST_CLOSED");
    expect((await s.asha.post(`/api/waitlist/${id}/withdraw`)).error.code).toBe("WAITLIST_CLOSED");
    expect((await join()).status).toBe(201); // may join again after withdrawing
    expect(await appointments()).toBe(0);
  });

  it("limits a customer to ten waiting entries even when requested at once", async () => {
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => join(0, { date: day(3 + i) })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(10);
    expect(results.filter((r) => r.error?.code === "WAITLIST_LIMIT")).toHaveLength(2);
  });

  it("converts a claim into one booking and closes the entry", async () => {
    const id = (await join()).data.id;
    const booked = await claim(id, at(3, "10:15"));
    expect(booked.status).toBe(201);
    expect(booked.data).toMatchObject({ status: "CONFIRMED", startAt: at(3, "10:15"), priceInr: 499 });
    expect(booked.data.events).toHaveLength(1);
    expect((await mine())[0]).toMatchObject({ status: "CONVERTED", appointmentId: booked.data.id, opportunities: [] });
  });

  it("leaves the entry waiting when the opportunity is stale or outside the window", async () => {
    const id = (await join()).data.id;
    await fillWindow();
    expect((await claim(id, at(3, "10:00"))).error.code).toBe("SLOT_UNAVAILABLE");
    expect((await claim(id, at(3, "09:00"))).error.code).toBe("INVALID_SLOT");
    expect((await claim(id, at(3, "10:45"))).error.code).toBe("INVALID_SLOT");
    expect((await claim(id, at(4, "10:00"))).error.code).toBe("INVALID_SLOT");
    expect((await mine())[0].status).toBe("WAITING");
    expect(await appointments()).toBe(3);
  });

  it("creates no duplicate bookings from simultaneous claims", async () => {
    const id = (await join()).data.id;
    const same = await Promise.all([claim(id, at(3, "10:00")), claim(id, at(3, "10:30")), claim(id, at(3, "10:00"))]);
    expect(same.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(await appointments()).toBe(1);

    // Two entries competing for the one remaining bay.
    await clean();
    await Promise.all([1, 2].map((bay) => s.fixture(at(3, "10:00"), { min: 60, bay, car: bay + 4 })));
    const [a, b] = [(await join(0)).data.id, (await join(1)).data.id];
    const race = await Promise.all([claim(a, at(3, "10:00")), claim(b, at(3, "10:00"))]);
    expect(race.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await mine()).map((e: any) => e.status).sort()).toEqual(["CONVERTED", "WAITING"]);
    expect(await appointments()).toBe(3);
  });

  it("rolls the booking back if the entry cannot be completed", async () => {
    const id = (await join()).data.id;
    await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION fail_conversion() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'forced'; END $$ LANGUAGE plpgsql`);
    await db.$executeRawUnsafe(`CREATE TRIGGER fail_conversion BEFORE UPDATE ON "WaitlistEntry" FOR EACH ROW EXECUTE FUNCTION fail_conversion()`);
    try {
      expect((await claim(id, at(3, "10:00"))).status).toBe(500);
    } finally {
      await db.$executeRawUnsafe(`DROP TRIGGER fail_conversion ON "WaitlistEntry"`);
    }
    expect(await appointments()).toBe(0);
    expect(await db.appointmentEvent.count()).toBe(0);
    expect((await mine())[0].status).toBe("WAITING");
  });
});
