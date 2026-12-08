/**
 * Fictional appointments for demonstration, relative to today (IST).
 * Safe to re-run: never updates or deletes anything, skips references that already exist,
 * and allocates under the schedule lock with the same rules as real bookings.
 * tech-4 gets no work from today onward, so availability can be demonstrated on them.
 */
import { randomBytes } from "node:crypto";
import type { Status } from "@prisma/client";
import bcrypt from "bcryptjs";
import { withScheduleLock } from "../src/lib/booking";
import { db } from "../src/lib/db";
import { overlaps, pickResource } from "../src/lib/scheduling";
import { LIFECYCLE } from "../src/lib/contract";
import { addDays, istDate, istToUtc } from "../src/lib/time";

const people = [
  ["demo.priya@slotsync.test", "Priya Shah", [["Maruti", "Baleno", "KA04PS2210", 2021, "PETROL"], ["Toyota", "Hyryder", "KA04PS7781", 2023, "HYBRID"]]],
  ["demo.vikram@slotsync.test", "Vikram Iyer", [["Mahindra", "XUV700", "KA02VI5532", 2022, "DIESEL"], ["MG", "ZS EV", "KA02VI9014", 2023, "ELECTRIC"]]],
  ["demo.farah@slotsync.test", "Farah Ali", [["Kia", "Seltos", "KA51FA3345", 2020, "DIESEL"], ["Skoda", "Slavia", "KA51FA6620", 2024, "PETROL"]]],
  ["demo.joseph@slotsync.test", "Joseph Mathew", [["Hyundai", "i20", "KA53JM1188", 2018, "PETROL"], ["Honda", "Elevate", "KA53JM4402", 2024, "PETROL"]]],
] as const;

/** [day offset, start "HH:MM", service, final status] */
type Job = [number, string, string, Status];
const jobs: Job[] = [];
const past: [number, string, string][][] = [
  [[-6, "09:00", "general"], [-6, "09:30", "ac"], [-6, "11:00", "oil"], [-6, "14:00", "inspection"]],
  [[-5, "09:15", "alignment"], [-5, "10:00", "general"], [-5, "13:00", "oil"]],
  [[-4, "09:00", "inspection"], [-4, "09:00", "general"], [-4, "11:30", "ac"], [-4, "13:00", "general"], [-4, "15:00", "brake"]],
  [[-3, "10:00", "oil"], [-3, "14:30", "general"]],
  [[-2, "09:00", "general"], [-2, "09:00", "inspection"], [-2, "11:00", "alignment"], [-2, "12:00", "ac"]],
  [[-1, "09:30", "brake"], [-1, "10:30", "general"], [-1, "10:30", "oil"], [-1, "14:00", "inspection"], [-1, "16:00", "ac"]],
];
for (const [i, list] of past.entries()) {
  for (const [j, [d, t, s]] of list.entries()) jobs.push([d, t, s, i % 2 === 0 && j === 1 ? "CANCELLED" : "COMPLETED"]);
}
jobs.push(
  [0, "09:00", "oil", "COMPLETED"],
  [0, "09:00", "general", "READY_FOR_PICKUP"],
  [0, "11:15", "inspection", "IN_PROGRESS"],
  [0, "11:30", "general", "IN_PROGRESS"],
  [0, "14:00", "ac", "CHECKED_IN"],
  [0, "15:00", "alignment", "CONFIRMED"],
  [0, "16:00", "general", "CONFIRMED"],
  [1, "10:00", "general", "CONFIRMED"], [1, "11:00", "ac", "CONFIRMED"], [1, "14:00", "oil", "CONFIRMED"],
  [2, "09:30", "inspection", "CONFIRMED"], [2, "13:00", "brake", "CANCELLED"],
  [3, "10:00", "alignment", "CONFIRMED"], [3, "15:00", "general", "CONFIRMED"],
  [4, "11:00", "oil", "CONFIRMED"],
);

async function main() {
  const manager = await db.user.findUniqueOrThrow({ where: { email: "manager@slotsync.test" } });
  // These accounts only own demo records; their password is random and never stored in clear.
  const passwordHash = await bcrypt.hash(randomBytes(24).toString("base64url"), 10);
  for (const [email, name, cars] of people) {
    const owner = await db.user.upsert({ where: { email }, update: {}, create: { email, name, role: "CUSTOMER", passwordHash } });
    for (const [manufacturer, model, registrationNumber, year, fuelType] of cars) {
      await db.vehicle.upsert({
        where: { registrationNumber },
        update: {},
        create: { ownerId: owner.id, manufacturer, model, registrationNumber, year, fuelType },
      });
    }
  }
  const vehicles = await db.vehicle.findMany({
    where: { owner: { email: { in: [...people.map((p) => p[0] as string), "asha@slotsync.test", "rohan@slotsync.test"] } } },
    orderBy: { registrationNumber: "asc" },
  });
  const services = new Map((await db.service.findMany()).map((s) => [s.id, s]));
  const today = istDate();
  let created = 0;
  let skipped = 0;

  for (const [index, [offset, time, serviceId, status]] of jobs.entries()) {
    const date = addDays(today, offset);
    const sequence = jobs.slice(0, index).filter((j) => j[0] === offset).length;
    const reference = `SS-D${date.slice(5, 7)}${date.slice(8)}${"ABCDEFGHJ"[sequence]}`;
    const service = services.get(serviceId)!;
    const [h, m] = time.split(":").map(Number);
    const startAt = istToUtc(date, h * 60 + m);
    const endAt = new Date(startAt.getTime() + service.durationMin * 60_000);

    const done = await withScheduleLock(async (tx) => {
      if (await tx.appointment.findUnique({ where: { reference }, select: { id: true } })) return false;
      const day = await tx.appointment.findMany({
        where: { status: { not: "CANCELLED" }, startAt: { lt: istToUtc(date, 24 * 60) }, endAt: { gt: istToUtc(date, 0) } },
        select: { startAt: true, endAt: true, bayId: true, technicianId: true, vehicleId: true },
      });
      const bays = await tx.bay.findMany({ where: { isActive: true }, select: { id: true } });
      const techs = await tx.technician.findMany({
        where: { isActive: true, ...(offset >= 0 ? { id: { not: "tech-4" } } : {}) },
        select: { id: true },
      });
      const bayId = pickResource(bays.map((b) => b.id), "bayId", day, startAt, endAt);
      const technicianId = pickResource(techs.map((t) => t.id), "technicianId", day, startAt, endAt);
      const free = vehicles.filter((v) => !day.some((a) => a.vehicleId === v.id && overlaps(a, startAt, endAt)));
      const vehicle = free[index % free.length];
      if (!bayId || !technicianId || !vehicle) return false;

      // History up to the final status, never stamped in the future.
      const now = Date.now();
      const stamp = (ms: number) => new Date(Math.min(ms, now - 60_000));
      const booked = stamp(startAt.getTime() - 2 * 86_400_000);
      const events =
        status === "CANCELLED"
          ? [
              { status: "CONFIRMED" as Status, actorId: vehicle.ownerId, createdAt: booked, remark: null as string | null },
              { status, actorId: manager.id, createdAt: stamp(booked.getTime() + 3_600_000), remark: "Customer asked to move the visit." },
            ]
          : LIFECYCLE.slice(0, LIFECYCLE.indexOf(status as (typeof LIFECYCLE)[number]) + 1).map((s, i) => ({
              status: s as Status,
              actorId: i === 0 ? vehicle.ownerId : manager.id,
              createdAt: i === 0 ? booked : stamp(startAt.getTime() + (i - 1) * (service.durationMin / 3) * 60_000),
              remark: s === "READY_FOR_PICKUP" ? "Work finished and road tested." : null,
            }));

      await tx.appointment.create({
        data: {
          reference, customerId: vehicle.ownerId, vehicleId: vehicle.id, serviceId, bayId, technicianId,
          startAt, endAt, durationMin: service.durationMin, priceInr: service.priceInr, status,
          createdAt: booked, events: { create: events },
        },
      });
      return true;
    });
    if (done) created++;
    else skipped++;
  }
  console.log(`Demo data: ${created} created, ${skipped} skipped (already present or no free resource).`);
}

main().finally(() => db.$disconnect());
