/** Appointment reads and serialisation, scoped by the requesting user. Server only. */
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { ETA_STATUSES, delayRisks } from "./delays";
import { notFound } from "./http";
import { CLOSE_MIN, CUSTOMER_CANCEL_NOTICE_MIN, OPEN_MIN, istToUtc } from "./time";
import { NEXT_STATUS, type AppointmentDetail, type AppointmentSummary, type Schedule, type Status, type User } from "./contract";

export const summaryInclude = {
  customer: { select: { id: true, name: true } },
  vehicle: true,
  service: true,
  technician: { select: { id: true, name: true } },
  bay: { select: { id: true, name: true } },
} satisfies Prisma.AppointmentInclude;

type Row = Prisma.AppointmentGetPayload<{ include: typeof summaryInclude }>;

export const vehicleDto = ({ id, manufacturer, model, registrationNumber, year, fuelType }: Row["vehicle"]) => ({
  id, manufacturer, model, registrationNumber, year, fuelType,
});

export const toSummary = (a: Row): AppointmentSummary => ({
  id: a.id,
  reference: a.reference,
  status: a.status,
  startAt: a.startAt.toISOString(),
  endAt: a.endAt.toISOString(),
  priceInr: a.priceInr,
  estimatedCompletionAt: a.etaAt?.toISOString() ?? null,
  customer: a.customer,
  vehicle: vehicleDto(a.vehicle),
  service: a.service,
  technician: a.technician,
  bay: a.bay,
});

/** Customers see only their own rows; managers see all. */
const scope = (user: User): Prisma.AppointmentWhereInput => (user.role === "MANAGER" ? {} : { customerId: user.id });

export function cancelBlockedReason(user: User, status: Status, startAt: Date, now = new Date()) {
  if (status !== "CONFIRMED") return "Only confirmed appointments can be cancelled.";
  if (user.role === "CUSTOMER" && startAt.getTime() - now.getTime() < CUSTOMER_CANCEL_NOTICE_MIN * 60_000) {
    return "Cancellation closes two hours before the scheduled start.";
  }
  return null;
}

export function rescheduleBlockedReason(user: User, status: Status, startAt: Date, now = new Date()) {
  if (user.role !== "CUSTOMER") return "Only the customer can reschedule.";
  if (status !== "CONFIRMED") return "Only confirmed appointments can be rescheduled.";
  if (startAt.getTime() - now.getTime() < CUSTOMER_CANCEL_NOTICE_MIN * 60_000) {
    return "Rescheduling closes two hours before the scheduled start.";
  }
  return null;
}

const rescheduleDto = (value: Prisma.JsonValue) => {
  const v = value as { fromStartAt?: string; toStartAt?: string } | null;
  return v?.fromStartAt && v.toStartAt ? { fromStartAt: v.fromStartAt, toStartAt: v.toStartAt } : null;
};

const etaDto = (value: Prisma.JsonValue) => {
  const v = value as { fromAt: string | null; toAt?: string } | null;
  return v?.toAt ? { fromAt: v.fromAt, toAt: v.toAt } : null;
};

export const onDate = (date: string) => ({ gte: istToUtc(date, 0), lt: istToUtc(date, 24 * 60) });

export async function listAppointments(
  user: User,
  f: { q?: string; date?: string; serviceId?: string; status?: Status },
) {
  const filters: Prisma.AppointmentWhereInput = {};
  // Search and filters are manager features; customers always get their full own list.
  if (user.role === "MANAGER") {
    if (f.date) filters.startAt = onDate(f.date);
    if (f.serviceId) filters.serviceId = f.serviceId;
    if (f.status) filters.status = f.status;
    if (f.q) {
      const text = { contains: f.q, mode: "insensitive" as const };
      const plate = f.q.replace(/[\s-]/g, "");
      filters.OR = [
        { customer: { name: text } },
        { reference: text },
        ...(plate ? [{ vehicle: { registrationNumber: { contains: plate, mode: "insensitive" as const } } }] : []),
      ];
    }
  }
  const rows = await db.appointment.findMany({
    where: { ...filters, ...scope(user) },
    include: summaryInclude,
    orderBy: { startAt: "desc" },
    take: 300,
  });
  return rows.map(toSummary);
}

export async function getAppointment(user: User, id: string): Promise<AppointmentDetail> {
  const a = await db.appointment.findFirst({
    where: { id, ...scope(user) },
    include: {
      ...summaryInclude,
      feedback: true,
      events: { include: { actor: { select: { name: true, role: true } } }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!a) throw notFound("Appointment");
  const blocked = cancelBlockedReason(user, a.status, a.startAt);
  const unmovable = rescheduleBlockedReason(user, a.status, a.startAt);
  return {
    ...toSummary(a),
    events: a.events.map((e) => ({ id: e.id, status: e.status, remark: e.remark, at: e.createdAt.toISOString(), actor: e.actor, reschedule: rescheduleDto(e.reschedule), eta: etaDto(e.eta) })),
    canCancel: !blocked,
    cancelBlockedReason: blocked,
    nextStatus: user.role === "MANAGER" ? NEXT_STATUS[a.status] : null,
    canReschedule: !unmovable,
    rescheduleBlockedReason: unmovable,
    canGiveFeedback: user.role === "CUSTOMER" && a.status === "COMPLETED" && !a.feedback,
    feedback: a.feedback ? { rating: a.feedback.rating, comment: a.feedback.comment, at: a.feedback.createdAt.toISOString() } : null,
    canUpdateEta: user.role === "MANAGER" && ETA_STATUSES.includes(a.status),
    delayRisk: user.role === "MANAGER" ? await delayRisks(a) : null,
  };
}

export async function getSchedule(date: string): Promise<Schedule> {
  const select = { id: true, name: true, isActive: true } as const;
  const [bays, technicians, rows] = await Promise.all([
    db.bay.findMany({ select, orderBy: { id: "asc" } }),
    db.technician.findMany({ select, orderBy: { id: "asc" } }),
    db.appointment.findMany({
      where: { startAt: onDate(date), status: { not: "CANCELLED" } },
      include: summaryInclude,
      orderBy: { startAt: "asc" },
    }),
  ]);
  const risks = await Promise.all(
    rows.map(async (a) => ({ appointmentId: a.id, reference: a.reference, estimatedCompletionAt: a.etaAt?.toISOString() ?? "", affected: await delayRisks(a) })),
  );
  return {
    date, openMin: OPEN_MIN, closeMin: CLOSE_MIN, bays, technicians,
    appointments: rows.map(toSummary),
    delayRisks: risks.filter((r) => r.affected.length),
  };
}
