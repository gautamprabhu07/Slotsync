/** Availability and appointment creation. Server only. */
import { randomInt } from "node:crypto";
import { Prisma } from "@prisma/client";
import { db } from "./db";
import { HttpError, notFound } from "./http";
import { type Busy, overlaps, pickResource, slotProblem } from "./scheduling";
import { BOOKING_HORIZON_DAYS, CLOSE_MIN, OPEN_MIN, SLOT_STEP_MIN, addDays, formatTime, istDate, istMinutes, istToUtc } from "./time";
import type { Alternatives, Availability, Slot } from "./contract";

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

/** Active resources and live reservations for the IST dates from..to, optionally ignoring one appointment. */
export async function loadWindow(tx: Prisma.TransactionClient, from: string, to = from, excludeId?: string) {
  const [bays, technicians, busy] = await Promise.all([
    tx.bay.findMany({ where: { isActive: true }, select: { id: true } }),
    tx.technician.findMany({ where: { isActive: true }, select: { id: true } }),
    tx.appointment.findMany({
      where: {
        status: { not: "CANCELLED" },
        startAt: { lt: istToUtc(to, 24 * 60) },
        endAt: { gt: istToUtc(from, 0) },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { startAt: true, endAt: true, bayId: true, technicianId: true, vehicleId: true },
    }),
  ]);
  return { bayIds: bays.map((b) => b.id), techIds: technicians.map((t) => t.id), busy: busy as Busy[] };
}

export function allocate(day: Awaited<ReturnType<typeof loadWindow>>, vehicleId: string, start: Date, end: Date) {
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

type SlotQuery = { vehicleId: string; serviceId: string; appointmentId?: string };

/** Resolves what is being scheduled. For a reschedule, the booked duration is preserved. */
async function slotContext(userId: string, q: SlotQuery) {
  const { service } = await ownedInputs(userId, q.vehicleId, q.serviceId);
  if (!q.appointmentId) return { service, durationMin: service.durationMin, currentStart: null };
  const own = await db.appointment.findFirst({
    where: { id: q.appointmentId, customerId: userId, vehicleId: q.vehicleId, serviceId: q.serviceId, status: "CONFIRMED" },
    select: { durationMin: true, startAt: true },
  });
  if (!own) throw notFound("Appointment");
  return { service, durationMin: own.durationMin, currentStart: own.startAt };
}

export async function getAvailability(userId: string, q: SlotQuery & { date: string }): Promise<Availability> {
  const { service, durationMin } = await slotContext(userId, q);
  const today = istDate();
  const slots: Slot[] = [];
  if (q.date >= today && q.date <= addDays(today, BOOKING_HORIZON_DAYS)) {
    const day = await loadWindow(db, q.date, q.date, q.appointmentId);
    const now = new Date();
    for (let m = OPEN_MIN; m + durationMin <= CLOSE_MIN; m += SLOT_STEP_MIN) {
      const start = istToUtc(q.date, m);
      const end = istToUtc(q.date, m + durationMin);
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

const clamp = (date: string, min: string, max: string) => (date < min ? min : date > max ? max : date);

function describeOffset(requested: Date, start: Date) {
  const days = Math.round((Date.parse(istDate(start)) - Date.parse(istDate(requested))) / 86_400_000);
  if (days) {
    const when = `${Math.abs(days)} day${Math.abs(days) > 1 ? "s" : ""} ${days > 0 ? "later" : "earlier"}`;
    return istMinutes(start) === istMinutes(requested) ? `${when}, same time` : `${when} at ${formatTime(start)}`;
  }
  const min = Math.round((start.getTime() - requested.getTime()) / 60_000);
  const abs = Math.abs(min);
  const span = abs < 60 ? `${abs} min` : `${Math.floor(abs / 60)} h${abs % 60 ? ` ${abs % 60} min` : ""}`;
  return `${span} ${min > 0 ? "later" : "earlier"}, same day`;
}

/**
 * Up to three free starts closest to the requested one (ties: earlier), from 2 days before to 7 days after.
 * One read of the window, same allocation rule as booking. Advisory only: confirmation revalidates.
 */
export async function getAlternatives(userId: string, q: SlotQuery & { startAt: string }): Promise<Alternatives> {
  const { durationMin, currentStart } = await slotContext(userId, q);
  const requested = new Date(q.startAt);
  const today = istDate();
  const last = addDays(today, BOOKING_HORIZON_DAYS);
  const centre = clamp(istDate(requested), today, last);
  const from = clamp(addDays(centre, -2), today, last);
  const to = clamp(addDays(centre, 7), today, last);
  const window = await loadWindow(db, from, to, q.appointmentId);
  const now = new Date();

  const free: Date[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    for (let m = OPEN_MIN; m + durationMin <= CLOSE_MIN; m += SLOT_STEP_MIN) {
      const start = istToUtc(date, m);
      if (+start === +requested || (currentStart && +start === +currentStart) || slotProblem(start, durationMin, now)) continue;
      const end = istToUtc(date, m + durationMin);
      if (typeof allocate(window, q.vehicleId, start, end) !== "string") free.push(start);
    }
  }
  const distance = (d: Date) => Math.abs(d.getTime() - requested.getTime());
  return {
    requestedStartAt: requested.toISOString(),
    alternatives: free
      .sort((a, b) => distance(a) - distance(b) || a.getTime() - b.getTime())
      .slice(0, 3)
      .map((start) => ({
        startAt: start.toISOString(),
        endAt: new Date(start.getTime() + durationMin * 60_000).toISOString(),
        durationMin,
        reason: describeOffset(requested, start),
      })),
  };
}

const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const newReference = () => "SS-" + Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

export const slotTaken = () => new HttpError(409, "SLOT_UNAVAILABLE", "That slot is no longer available. Pick another time.");
export const vehicleBusy = () => new HttpError(409, "VEHICLE_CONFLICT", "This vehicle already has an appointment at that time.");

/** Maps the database exclusion constraints (the last line of defence) to contract errors. */
export function toBookingError(e: unknown): unknown {
  const text = e instanceof Error ? e.message : "";
  if (text.includes("appointment_no_overlap_vehicleId")) return vehicleBusy();
  if (text.includes("appointment_no_overlap")) return slotTaken();
  return e;
}

/** Allocates and inserts one appointment. The caller must hold the schedule lock. */
export async function reserve(
  tx: Prisma.TransactionClient,
  userId: string,
  vehicleId: string,
  service: { id: string; durationMin: number; priceInr: number },
  start: Date,
) {
  const end = new Date(start.getTime() + service.durationMin * 60_000);
  const day = await loadWindow(tx, istDate(start));
  const r = allocate(day, vehicleId, start, end);
  if (r === "VEHICLE_BUSY") throw vehicleBusy();
  if (r === "FULL") throw slotTaken();
  const created = await tx.appointment.create({
    data: {
      reference: newReference(),
      customerId: userId,
      vehicleId,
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
}

/** Runs under the schedule lock, retrying the whole transaction on a reference collision. */
export async function withReferenceRetry<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await withScheduleLock(fn);
    } catch (e) {
      const duplicateReference = e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
      if (duplicateReference && attempt < 3) continue;
      throw toBookingError(e);
    }
  }
}

/** Returns the new appointment id. Duration, price and resources come only from the server. */
export async function createAppointment(userId: string, input: { vehicleId: string; serviceId: string; startAt: string }) {
  const { vehicle, service } = await ownedInputs(userId, input.vehicleId, input.serviceId);
  const start = new Date(input.startAt);
  const problem = slotProblem(start, service.durationMin);
  if (problem) throw new HttpError(400, "INVALID_SLOT", problem);
  return withReferenceRetry((tx) => reserve(tx, userId, vehicle.id, service, start));
}
