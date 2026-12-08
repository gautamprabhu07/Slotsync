/**
 * Availability-aware waitlist. Server only.
 * Opportunities are computed on demand with the booking engine's own allocation; nothing is held for
 * anyone. Claiming books through the same lock and `reserve` as a normal booking, and closes the entry in
 * the same transaction.
 */
import type { Prisma, Service, WaitlistEntry as Row } from "@prisma/client";
import { vehicleDto } from "./appointments";
import { allocate, loadWindow, reserve, withReferenceRetry } from "./booking";
import type { User, WaitlistEntry } from "./contract";
import { db } from "./db";
import { HttpError, notFound } from "./http";
import { slotProblem } from "./scheduling";
import { BOOKING_HORIZON_DAYS, SLOT_STEP_MIN, addDays, istDate, istMinutes, istToUtc } from "./time";

export const MAX_WAITING = 10;
const include = { vehicle: true, service: true } satisfies Prisma.WaitlistEntryInclude;
type Full = Prisma.WaitlistEntryGetPayload<{ include: typeof include }>;

const closed = () => new HttpError(409, "WAITLIST_CLOSED", "This waitlist entry is no longer waiting. Refresh and try again.");

/** The last start in the window must still be in the future. */
const expired = (e: Row, service: Service, now = new Date()) => istToUtc(e.date, e.toMin - service.durationMin) <= now;

/** Up to three earliest starts that fit the window and are free right now. */
async function opportunities(e: Full) {
  const { durationMin } = e.service;
  const day = await loadWindow(db, e.date);
  const now = new Date();
  const found: { startAt: string; endAt: string }[] = [];
  for (let m = e.fromMin; m + durationMin <= e.toMin && found.length < 3; m += SLOT_STEP_MIN) {
    const start = istToUtc(e.date, m);
    const end = istToUtc(e.date, m + durationMin);
    if (slotProblem(start, durationMin, now)) continue;
    if (typeof allocate(day, e.vehicleId, start, end) !== "string") {
      found.push({ startAt: start.toISOString(), endAt: end.toISOString() });
    }
  }
  return found;
}

async function toDto(e: Full): Promise<WaitlistEntry> {
  const status = e.status === "WAITING" && expired(e, e.service) ? "EXPIRED" : e.status;
  return {
    id: e.id,
    vehicle: vehicleDto(e.vehicle),
    service: e.service,
    date: e.date,
    fromMin: e.fromMin,
    toMin: e.toMin,
    status,
    appointmentId: e.appointmentId,
    createdAt: e.createdAt.toISOString(),
    opportunities: status === "WAITING" ? await opportunities(e) : [],
  };
}

export async function listWaitlist(user: User) {
  const rows = await db.waitlistEntry.findMany({
    where: { customerId: user.id, date: { gte: addDays(istDate(), -7) } },
    include,
    orderBy: [{ date: "asc" }, { fromMin: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    take: 50,
  });
  return Promise.all(rows.map(toDto));
}

export async function joinWaitlist(
  user: User,
  input: { vehicleId: string; serviceId: string; date: string; fromMin: number; toMin: number },
) {
  const [vehicle, service] = await Promise.all([
    db.vehicle.findFirst({ where: { id: input.vehicleId, ownerId: user.id } }),
    db.service.findUnique({ where: { id: input.serviceId } }),
  ]);
  if (!vehicle) throw notFound("Vehicle");
  if (!service) throw notFound("Service");

  const today = istDate();
  const invalid = (message: string, field: string) => new HttpError(400, "VALIDATION", message, { [field]: "Invalid" });
  if (input.date < today || input.date > addDays(today, BOOKING_HORIZON_DAYS)) {
    throw invalid(`Choose a date within the next ${BOOKING_HORIZON_DAYS} days.`, "date");
  }
  if (input.toMin - input.fromMin < service.durationMin) throw invalid("The time window is shorter than the service.", "toMin");
  if (istToUtc(input.date, input.toMin - service.durationMin) <= new Date()) throw invalid("That time window has passed.", "toMin");

  // The per-customer lock makes the limit exact; the partial unique index forbids duplicates.
  try {
    const created = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(7002, hashtext(${user.id}))`;
      const waiting = await tx.waitlistEntry.count({ where: { customerId: user.id, status: "WAITING", date: { gte: today } } });
      if (waiting >= MAX_WAITING) {
        throw new HttpError(409, "WAITLIST_LIMIT", `You can wait for at most ${MAX_WAITING} slots at a time.`);
      }
      return tx.waitlistEntry.create({ data: { customerId: user.id, ...input }, include });
    });
    return toDto(created);
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") {
      throw new HttpError(409, "WAITLIST_DUPLICATE", "This vehicle is already waiting for that service on that date.");
    }
    throw e;
  }
}

export async function withdrawWaitlist(user: User, id: string) {
  const own = await db.waitlistEntry.findFirst({ where: { id, customerId: user.id }, select: { id: true } });
  if (!own) throw notFound("Waitlist entry");
  const { count } = await db.waitlistEntry.updateMany({
    where: { id, status: "WAITING" },
    data: { status: "WITHDRAWN", closedAt: new Date() },
  });
  if (!count) throw closed();
  return toDto(await db.waitlistEntry.findUniqueOrThrow({ where: { id }, include }));
}

/** Returns the new appointment id. Any failure leaves the entry waiting and books nothing. */
export async function claimWaitlist(user: User, id: string, startAt: string) {
  const start = new Date(startAt);
  return withReferenceRetry(async (tx) => {
    const e = await tx.waitlistEntry.findFirst({ where: { id, customerId: user.id }, include });
    if (!e) throw notFound("Waitlist entry");
    if (e.status !== "WAITING") throw closed();
    const problem = slotProblem(start, e.service.durationMin);
    if (problem) throw new HttpError(400, "INVALID_SLOT", problem);
    const from = istMinutes(start);
    if (istDate(start) !== e.date || from < e.fromMin || from + e.service.durationMin > e.toMin) {
      throw new HttpError(400, "INVALID_SLOT", "That time is outside your waitlist window.");
    }
    const appointmentId = await reserve(tx, user.id, e.vehicleId, e.service, start);
    const { count } = await tx.waitlistEntry.updateMany({
      where: { id, status: "WAITING" }, // a withdrawal that committed meanwhile rolls the booking back
      data: { status: "CONVERTED", closedAt: new Date(), appointmentId },
    });
    if (!count) throw closed();
    return appointmentId;
  });
}
