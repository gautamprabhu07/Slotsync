/**
 * Revised customer-facing ETA for work on the floor. Server only.
 * `startAt`/`endAt` stay the planned reservation (they drive availability and the exclusion constraints);
 * `etaAt` is an operational estimate, so changing it never moves or blocks any booking.
 */
import type { Status } from "@prisma/client";
import type { DelayRisk, User } from "./contract";
import { db } from "./db";
import { HttpError, notFound } from "./http";

export const ETA_STATUSES: Status[] = ["CHECKED_IN", "IN_PROGRESS"];
const MAX_PAST_PLANNED_MS = 72 * 3_600_000;

type Job = { id: string; status: Status; endAt: Date; etaAt: Date | null; bayId: string; technicianId: string };

/** Later, still-pending bookings on the same bay or technician that start before the revised ETA. */
export async function delayRisks(job: Job): Promise<DelayRisk[]> {
  const eta = job.etaAt;
  if (!eta || !ETA_STATUSES.includes(job.status) || eta <= job.endAt) return [];
  const later = await db.appointment.findMany({
    where: {
      id: { not: job.id },
      status: { in: ["CONFIRMED", "CHECKED_IN"] },
      startAt: { gte: job.endAt, lt: eta },
      OR: [{ bayId: job.bayId }, { technicianId: job.technicianId }],
    },
    orderBy: [{ startAt: "asc" }, { id: "asc" }],
  });
  return later.map((a) => ({
    appointmentId: a.id,
    reference: a.reference,
    startAt: a.startAt.toISOString(),
    resources: [
      ...(a.bayId === job.bayId ? (["bay"] as const) : []),
      ...(a.technicianId === job.technicianId ? (["technician"] as const) : []),
    ],
    overlapMin: Math.round((eta.getTime() - a.startAt.getTime()) / 60_000),
  }));
}

/** Compare-and-set on the ETA the manager was looking at; the change and its history row commit together. */
export async function updateEta(
  manager: User,
  id: string,
  input: { fromEstimatedCompletionAt: string | null; estimatedCompletionAt: string; reason: string },
) {
  const a = await db.appointment.findUnique({ where: { id }, select: { status: true, startAt: true, endAt: true, etaAt: true } });
  if (!a) throw notFound("Appointment");
  if (!ETA_STATUSES.includes(a.status)) {
    throw new HttpError(409, "ETA_NOT_ALLOWED", "The estimate can change only while the vehicle is checked in or in service.");
  }
  const eta = new Date(input.estimatedCompletionAt);
  if (eta <= new Date() || eta <= a.startAt || eta.getTime() - a.endAt.getTime() > MAX_PAST_PLANNED_MS) {
    throw new HttpError(400, "VALIDATION", "Choose a future time within 72 hours of the planned finish.", {
      estimatedCompletionAt: "Out of range",
    });
  }
  const from = input.fromEstimatedCompletionAt ? new Date(input.fromEstimatedCompletionAt) : null;
  await db.$transaction(async (tx) => {
    const { count } = await tx.appointment.updateMany({
      where: { id, status: { in: ETA_STATUSES }, etaAt: from },
      data: { etaAt: eta },
    });
    if (!count) throw new HttpError(409, "STALE_STATUS", "This appointment was updated by someone else. Refresh and try again.");
    await tx.appointmentEvent.create({
      data: {
        appointmentId: id,
        actorId: manager.id,
        remark: input.reason,
        eta: { fromAt: from?.toISOString() ?? null, toAt: eta.toISOString() },
      },
    });
  });
}
