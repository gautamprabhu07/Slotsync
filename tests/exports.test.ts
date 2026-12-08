/** Calendar and CSV exports over real HTTP. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { csvCell, icsFold, icsText } from "../src/lib/exports";
import { at, client, day, db, reset, setup } from "./helpers";

let s: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => (s = await setup("EX")));
beforeEach(reset);
afterAll(async () => {
  await reset();
  await db.$disconnect();
});

describe("calendar export", () => {
  it("returns a UTC event with a stable UID that survives rescheduling", async () => {
    const a = (await s.asha.post("/api/appointments", { vehicleId: s.cars[0], serviceId: "brake", startAt: at(3, "10:00") })).data;
    const read = async () => {
      const res = await s.asha.raw(`/api/appointments/${a.id}/calendar`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/calendar");
      expect(res.headers.get("content-disposition")).toContain(`slotsync-${a.reference}.ics`);
      return res.text();
    };
    const first = await read();
    const stamp = (iso: string) => iso.replace(/[-:]/g, "").replace(".000", "");
    expect(first).toContain(`UID:${a.id}@slotsync\r\n`);
    expect(first).toContain(`DTSTART:${stamp(a.startAt)}\r\n`);
    expect(first).toContain(`DTEND:${stamp(a.endAt)}\r\n`);
    expect(first).toContain("SEQUENCE:0\r\n");
    expect(first.split("\r\n").every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
    expect(first.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);

    await s.asha.post(`/api/appointments/${a.id}/reschedule`, { fromStartAt: a.startAt, startAt: at(3, "14:00") });
    const second = await read();
    expect(second).toContain(`UID:${a.id}@slotsync`);
    expect(second).toContain("SEQUENCE:1\r\n");
    expect(second).toContain(`DTSTART:${stamp(at(3, "14:00"))}`);
  });

  it("is limited to the owner and confirmed appointments", async () => {
    const a = await s.fixture(at(3, "10:00"));
    const path = `/api/appointments/${a.id}/calendar`;
    expect((await s.rohan.raw(path)).status).toBe(404);
    expect((await s.manager.raw(path)).status).toBe(403);
    expect((await client().raw(path)).status).toBe(401);
    await db.appointment.update({ where: { id: a.id }, data: { status: "CANCELLED" } });
    const res = await s.asha.raw(path);
    expect(res.status).toBe(409);
    expect(((await res.json()) as any).error.code).toBe("EXPORT_NOT_ALLOWED");
  });

  it("escapes and folds text", () => {
    expect(icsText("a\\b;c,d\ne")).toBe("a\\\\b\\;c\\,d\\ne");
    const long = "SUMMARY:" + "₹".repeat(80);
    const folded = icsFold(long);
    expect(folded.split("\r\n").every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
    expect(folded.replace(/\r\n /g, "")).toBe(long);
  });
});

describe("CSV export", () => {
  it("exports stored rows inside the range and neutralises formulas", async () => {
    const inside = await s.fixture(at(2, "10:00"));
    await s.fixture(at(9, "10:00"), { car: 1 });
    const vehicle = await db.vehicle.update({ where: { id: s.cars[0] }, data: { model: '=HYPERLINK("x"),"y"', manufacturer: "@Kia" } });
    expect(vehicle.manufacturer).toBe("@Kia");
    const res = await s.manager.raw(`/api/manager/export?from=${day(2)}&to=${day(3)}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    const text = await res.text();
    const lines = text.trimEnd().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain(`"${inside.reference}","${day(2)}","10:00","10:30","","Confirmed"`);
    expect(lines[1]).toContain(`"'@Kia =HYPERLINK(""x""),""y"""`);
  });

  it("neutralises every formula lead character", () => {
    for (const bad of ["=1+1", "+1", "-1", "@a", "  =1", "\t1"]) expect(csvCell(bad).startsWith("\"'")).toBe(true);
    expect(csvCell("Asha")).toBe('"Asha"');
    expect(csvCell(499)).toBe('"499"');
  });

  it("is manager-only with a bounded range", async () => {
    const path = `/api/manager/export?from=${day(0)}&to=${day(1)}`;
    expect((await s.asha.raw(path)).status).toBe(403);
    expect((await client().raw(path)).status).toBe(401);
    expect((await s.manager.raw(`/api/manager/export?from=${day(-70)}&to=${day(0)}`)).status).toBe(400);
    expect((await s.manager.raw(`/api/manager/export?from=${day(2)}&to=${day(1)}`)).status).toBe(400);
    expect((await s.manager.raw(`/api/manager/export?from=nope`)).status).toBe(400);
  });
});
