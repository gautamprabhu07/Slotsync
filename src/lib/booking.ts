/** Availability and appointment creation. Server only. */
import { randomInt } from "node:crypto";
import { Prisma } from "@prisma/client";
import { db } from "./db";
import { HttpError, notFound } from "./http";
import { type Busy, overlaps, pickResource, slotProblem } from "./scheduling";
import { BOOKING_HORIZON_DAYS, CLOSE_MIN, OPEN_MIN, SLOT_STEP_MIN, addDays, istDate, istToUtc } from "./time";
import type { Availability, Slot } from "./contract";

/** Single lock key shared by every mutation that changes scheduling capacity. */
export const SCHEDULE_LOCK = 7001;

/**
 * READ COMMITTED on purpose: each statement after the lock takes a fresh snapshot, so it sees the
 * booking committed by whoever held the lock before us.
 */
export function withScheduleLock<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) {
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SCHEDULE_LOCK}::bigint)`;
      return fn(tx);
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 10_000, timeout: 20_000 },
  );
}

async function loadDay(tx: Prisma.TransactionClient, date: string) {
  const [bays, technicians, busy] = await Promise.all([
    tx.bay.findMany({ where: { isActive: true }, select: { id: true } }),
    tx.technician.findMany({ where: { isActive: true }, select: { id: true } }),
    tx.appointment.findMany({
      where: { status: { not: "CANCELLED" }, startAt: { lt: istToUtc(date, 24 * 60) }, endAt: { gt: istToUtc(date, 0) } },
      select: { startAt: true, endAt: true, bayId: true, technicianId: true, vehicleId: true },
    }),
  ]);
  return { bayIds: bays.map((b) => b.id), techIds: technicians.map((t) => t.id), busy: busy as Busy[] };
}

function allocate(day: Awaited<ReturnType<typeof loadDay>>, vehicleId: string, start: Date, end: Date) {
  if (day.busy.some((a) => a.vehicleId === vehicleId && overlaps(a, start, end))) return "VEHICLE_BUSY" as const;
  const bayId = pickResource(day.bayIds, "bayId", day.busy, start, end);
  const technicianId = pickResource(day.techIds, "technicianId", day.busy, start, end);
  return bayId && technicianId ? { bayId, technicianId } : ("FULL" as const);
}

async function ownedInputs(userId: string, vehicleId: string, serviceId: string) {
  const [vehicle, service] = await Promise.all([
    db.vehicle.findFirst({ where: { id: vehicleId, ownerId: userId } }),
    db.service.findUnique({ where: { id: serviceId } }),
  ]);
  if (!vehicle) throw notFound("Vehicle");
  if (!service) throw notFound("Service");
  return { vehicle, service };
}

export async function getAvailability(userId: string, q: { vehicleId: string; serviceId: string; date: string }): Promise<Availability> {
  const { service } = await ownedInputs(userId, q.vehicleId, q.serviceId);
  const today = istDate();
  const slots: Slot[] = [];
  if (q.date >= today && q.date <= addDays(today, BOOKING_HORIZON_DAYS)) {
    const day = await loadDay(db, q.date);
    const now = new Date();
    for (let m = OPEN_MIN; m + service.durationMin <= CLOSE_MIN; m += SLOT_STEP_MIN) {
      const start = istToUtc(q.date, m);
      const end = istToUtc(q.date, m + service.durationMin);
      const r = start <= now ? ("PAST" as const) : allocate(day, q.vehicleId, start, end);
      slots.push({
        startAt: start.toISOString(),
        endAt: end.toISOString(),
        available: typeof r !== "string",
        ...(typeof r === "string" ? { reason: r } : {}),
      });
    }
  }
  return { date: q.date, service, slots };
}

const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const newReference = () => "SS-" + Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

const slotTaken = () => new HttpError(409, "SLOT_UNAVAILABLE", "That slot is no longer available. Pick another time.");
const vehicleBusy = () => new HttpError(409, "VEHICLE_CONFLICT", "This vehicle already has an appointment at that time.");

/** Maps the database exclusion constraints (the last line of defence) to contract errors. */
export function toBookingError(e: unknown): unknown {
  const text = e instanceof Error ? e.message : "";
  if (text.includes("appointment_no_overlap_vehicleId")) return vehicleBusy();
  if (text.includes("appointment_no_overlap")) return slotTaken();
  return e;
}

/** Returns the new appointment id. Duration, price and resources come only from the server. */
export async function createAppointment(userId: string, input: { vehicleId: string; serviceId: string; startAt: string }) {
  const { vehicle, service } = await ownedInputs(userId, input.vehicleId, input.serviceId);
  const start = new Date(input.startAt);
  const problem = slotProblem(start, service.durationMin);
  if (problem) throw new HttpError(400, "INVALID_SLOT", problem);
  const end = new Date(start.getTime() + service.durationMin * 60_000);

  for (let attempt = 1; ; attempt++) {
    try {
      return await withScheduleLock(async (tx) => {
        const day = await loadDay(tx, istDate(start));
        const r = allocate(day, vehicle.id, start, end);
        if (r === "VEHICLE_BUSY") throw vehicleBusy();
        if (r === "FULL") throw slotTaken();
        const created = await tx.appointment.create({
          data: {
            reference: newReference(),
            customerId: userId,
            vehicleId: vehicle.id,
            serviceId: service.id,
            ...r,
            startAt: start,
            endAt: end,
            durationMin: service.durationMin,
            priceInr: service.priceInr,
            events: { create: { status: "CONFIRMED", actorId: userId } },
          },
          select: { id: true },
        });
        return created.id;
      });
    } catch (e) {
      const duplicateReference = e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
      if (duplicateReference && attempt < 3) continue;
      throw toBookingError(e);
    }
  }
}
