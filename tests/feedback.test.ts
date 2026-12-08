/** Service feedback over real HTTP. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { at, db, reset, setup } from "./helpers";

let s: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => (s = await setup("FB", 2)));
beforeEach(reset);
afterAll(async () => {
  await reset();
  await db.$disconnect();
});

const rate = (id: string, body: unknown = { rating: 4, comment: "Quick work" }, who = s.asha) =>
  who.post(`/api/appointments/${id}/feedback`, body);

describe("service feedback", () => {
  it("accepts one rating from the owner and shows it to the manager", async () => {
    const a = await s.fixture(at(-1, "10:00"), { status: "COMPLETED" });
    expect((await s.asha.get(`/api/appointments/${a.id}`)).data.canGiveFeedback).toBe(true);
    const race = await Promise.all([rate(a.id), rate(a.id)]);
    expect(race.map((r) => r.status).sort()).toEqual([201, 409]);
    const seen = (await s.manager.get(`/api/appointments/${a.id}`)).data;
    expect(seen.feedback).toMatchObject({ rating: 4, comment: "Quick work" });
    expect(seen.canGiveFeedback).toBe(false);
    expect((await s.asha.get(`/api/appointments/${a.id}`)).data.canGiveFeedback).toBe(false);
  });

  it("rejects other users, unfinished work and bad ratings", async () => {
    const a = await s.fixture(at(-1, "10:00"), { status: "COMPLETED" });
    expect((await rate(a.id, { rating: 5 }, s.rohan)).status).toBe(404);
    expect((await rate(a.id, { rating: 5 }, s.manager)).status).toBe(403);
    for (const rating of [0, 6, 3.5, "5"]) expect((await rate(a.id, { rating })).status).toBe(400);
    const open = await s.fixture(at(2, "10:00"), { car: 1 });
    expect((await rate(open.id)).error.code).toBe("FEEDBACK_NOT_ALLOWED");
    expect(await db.serviceFeedback.count()).toBe(0);
  });
});
