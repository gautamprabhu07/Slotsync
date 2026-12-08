/** Status changes, cancellation and remarks. Every change and its history row commit together. Server only. */
import type { Prisma } from "@prisma/client";
import { cancelBlockedReason } from "./appointments";
import { withScheduleLock } from "./booking";
import { NEXT_STATUS, STATUS_LABEL, type Status, type User } from "./contract";
import { db } from "./db";
import { HttpError, notFound } from "./http";
import { formatDate, istDate } from "./time";

const stale = () => new HttpError(409, "STALE_STATUS", "This appointment was updated by someone else. Refresh and try again.");

/** Compare-and-set: only one of two concurrent writers can match `status = from`. */
async function transition(
  tx: Prisma.TransactionClient, id: string, from: Status, to: Status, actorId: string, remark?: string, startAt?: Date,
) {
  // startAt guards the check-in date rule against a reschedule that commits after we read it.
  const { count } = await tx.appointment.updateMany({ where: { id, status: from, startAt }, data: { status: to } });
  if (!count) throw stale();
  await tx.appointmentEvent.create({ data: { appointmentId: id, status: to, actorId, remark: remark || null } });
}

export async function advanceStatus(
  manager: User,
  id: string,
  { fromStatus, toStatus, remark }: { fromStatus: Status; toStatus: Status; remark?: string },
) {
  const a = await db.appointment.findUnique({ where: { id }, select: { startAt: true } });
  if (!a) throw notFound("Appointment");
  if (NEXT_STATUS[fromStatus] !== toStatus) {
    throw new HttpError(409, "INVALID_TRANSITION", `${STATUS_LABEL[fromStatus]} cannot move to ${STATUS_LABEL[toStatus]}.`);
  }
  if (toStatus === "CHECKED_IN" && istDate(a.startAt) > istDate()) {
    throw new HttpError(409, "INVALID_TRANSITION", `Check-in opens on the service date, ${formatDate(a.startAt)}.`);
  }
  await db.$transaction((tx) => transition(tx, id, fromStatus, toStatus, manager.id, remark, a.startAt));
}

/** Takes the schedule lock because cancelling releases capacity. */
export async function cancelAppointment(user: User, id: string, reason?: string) {
  await withScheduleLock(async (tx) => {
    const a = await tx.appointment.findFirst({
      where: { id, ...(user.role === "CUSTOMER" ? { customerId: user.id } : {}) },
      select: { status: true, startAt: true },
    });
    if (!a) throw notFound("Appointment");
    const blocked = cancelBlockedReason(user, a.status, a.startAt);
    if (blocked) throw new HttpError(409, "CANCEL_NOT_ALLOWED", blocked);
    if (user.role === "MANAGER" && !reason) {
      throw new HttpError(400, "VALIDATION", "A cancellation reason is required.", { reason: "Required" });
    }
    await transition(tx, id, "CONFIRMED", "CANCELLED", user.id, reason);
  });
}

export async function addRemark(manager: User, id: string, remark: string) {
  const a = await db.appointment.findUnique({ where: { id }, select: { id: true } });
  if (!a) throw notFound("Appointment");
  await db.appointmentEvent.create({ data: { appointmentId: id, actorId: manager.id, remark } });
}
