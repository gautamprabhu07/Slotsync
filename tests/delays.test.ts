/** Service delay management over real HTTP. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { at, client, day, db, reset, setup } from "./helpers";

let s: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => (s = await setup("DL")));
beforeEach(reset);
afterAll(async () => {
  await reset();
  await db.$disconnect();
});

const job = () => s.fixture(at(1, "10:00"), { min: 60, status: "IN_PROGRESS" });
const revise = (id: string, to: string, from: string | null = null, who = s.manager) =>
  who.post(`/api/appointments/${id}/eta`, { fromEstimatedCompletionAt: from, estimatedCompletionAt: to, reason: "Part on its way" });

describe("service delays", () => {
  it("shows the owner the revised ETA and history without touching the reservation or price", async () => {
    const a = await job();
    const slots = async () => (await s.asha.get(`/api/availability?vehicleId=${s.cars[1]}&serviceId=brake&date=${day(1)}`)).data.slots;
    const before = await slots();
    expect((await revise(a.id, at(1, "13:00"))).status).toBe(200);
    const second = await revise(a.id, at(1, "14:00"), at(1, "13:00"));
    expect(second.data.estimatedCompletionAt).toBe(at(1, "14:00"));

    const seen = (await s.asha.get(`/api/appointments/${a.id}`)).data;
    expect(seen).toMatchObject({ startAt: at(1, "10:00"), endAt: at(1, "11:00"), priceInr: 499, canUpdateEta: false, delayRisk: null });
    expect(seen.events.map((e: any) => [e.remark, e.eta?.fromAt, e.eta?.toAt, e.actor.role])).toEqual([
      ["Part on its way", null, at(1, "13:00"), "MANAGER"],
      ["Part on its way", at(1, "13:00"), at(1, "14:00"), "MANAGER"],
    ]);
    expect(seen.events[0].at).toBeTruthy();
    expect(await slots()).toEqual(before);
    const row = await db.appointment.findUniqueOrThrow({ where: { id: a.id } });
    expect([row.bayId, row.technicianId, row.durationMin]).toEqual([a.bayId, a.technicianId, a.durationMin]);
  });

  it("warns about later work on the same bay or technician only", async () => {
    const a = await job(); // bay-1, tech-1, planned 10:00-11:00
    const sameBay = await s.fixture(at(1, "11:30"), { bay: 1, tech: 2, car: 1 });
    const sameTech = await s.fixture(at(1, "12:00"), { bay: 2, tech: 1, car: 2 });
    await s.fixture(at(1, "11:00"), { bay: 3, tech: 3, car: 3 }); // unrelated
    await s.fixture(at(1, "13:00"), { bay: 1, tech: 1, car: 4 }); // starts at the ETA, not before
    await s.fixture(at(1, "12:30"), { bay: 1, tech: 1, car: 3, status: "CANCELLED" });

    const risk = (await revise(a.id, at(1, "13:00"))).data.delayRisk;
    expect(risk.map((r: any) => [r.appointmentId, r.resources, r.overlapMin])).toEqual([
      [sameBay.id, ["bay"], 90],
      [sameTech.id, ["technician"], 60],
    ]);
    const schedule = (await s.manager.get(`/api/manager/schedule?date=${day(1)}`)).data;
    expect(schedule.delayRisks).toHaveLength(1);
    expect(schedule.delayRisks[0]).toMatchObject({ appointmentId: a.id, estimatedCompletionAt: at(1, "13:00") });
    // Planned reservations, not the estimate, still decide what can be booked.
    expect((await s.asha.post("/api/appointments", { vehicleId: s.cars[0], serviceId: "brake", startAt: at(1, "11:00") })).status).toBe(201);
  });

  it("is manager-only and private to the owner", async () => {
    const a = await job();
    expect((await revise(a.id, at(1, "13:00"), null, s.asha)).status).toBe(403);
    expect((await revise(a.id, at(1, "13:00"), null, client())).status).toBe(401);
    await revise(a.id, at(1, "13:00"));
    expect((await s.rohan.get(`/api/appointments/${a.id}`)).status).toBe(404);
  });

  it("rejects inactive states, missing reasons and impossible times", async () => {
    for (const [i, status] of (["CONFIRMED", "READY_FOR_PICKUP", "COMPLETED", "CANCELLED"] as const).entries()) {
      const a = await s.fixture(at(1, "10:00"), { status, bay: (i % 3) + 1, car: i, tech: i + 1 });
      if (status !== "CANCELLED") expect((await revise(a.id, at(1, "13:00"))).error.code).toBe("ETA_NOT_ALLOWED");
      else expect((await revise(a.id, at(1, "13:00"))).status).toBe(409);
      await reset();
    }
    const a = await job();
    const noReason = await s.manager.post(`/api/appointments/${a.id}/eta`, {
      fromEstimatedCompletionAt: null, estimatedCompletionAt: at(1, "13:00"), reason: "  ",
    });
    expect(noReason.status).toBe(400);
    for (const bad of [at(-1, "13:00"), at(1, "09:00"), at(6, "13:00")]) expect((await revise(a.id, bad)).status).toBe(400);
    expect(await db.appointmentEvent.count()).toBe(0);
  });

  it("applies only one of two concurrent revisions", async () => {
    const a = await job();
    const race = await Promise.all([revise(a.id, at(1, "13:00")), revise(a.id, at(1, "15:00"))]);
    expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(race.find((r) => r.status === 409)!.error.code).toBe("STALE_STATUS");
    expect(await db.appointmentEvent.count({ where: { appointmentId: a.id } })).toBe(1);
  });
});
