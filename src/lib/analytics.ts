/**
 * Operational metrics, all derived from appointment rows. Server only.
 * Range metrics are by scheduled IST date, inclusive. Cancelled rows count only toward `cancelled`.
 */
import { onDate } from "./appointments";
import type { Analytics, Utilization } from "./contract";
import { db } from "./db";
import { HttpError } from "./http";
import { utilizationPct } from "./metrics";
import { OPERATING_MIN, addDays, istDate, istToUtc } from "./time";

const MAX_DAYS = 62;

export async function getAnalytics(q: { from?: string; to?: string }): Promise<Analytics> {
  const today = istDate();
  const to = q.to ?? (q.from && q.from > today ? addDays(q.from, 6) : today);
  const from = q.from ?? addDays(to, -6);
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  if (days < 1 || days > MAX_DAYS) {
    throw new HttpError(400, "VALIDATION", `Choose a period of 1 to ${MAX_DAYS} days.`, { to: "Invalid period" });
  }

  const [rows, bays, technicians, todayTotal, upcoming, inService, checkedIn] = await Promise.all([
    db.appointment.findMany({
      where: { startAt: { gte: istToUtc(from, 0), lt: istToUtc(addDays(to, 1), 0) } },
      select: { startAt: true, status: true, priceInr: true, durationMin: true, bayId: true, technicianId: true },
    }),
    db.bay.findMany({ orderBy: { id: "asc" } }),
    db.technician.findMany({ orderBy: { id: "asc" } }),
    db.appointment.count({ where: { startAt: onDate(today), status: { not: "CANCELLED" } } }),
    db.appointment.count({ where: { status: "CONFIRMED", startAt: { gt: new Date() } } }),
    db.appointment.count({ where: { status: "IN_PROGRESS" } }),
    db.appointment.count({ where: { status: "CHECKED_IN" } }),
  ]);

  const booked = rows.filter((r) => r.status !== "CANCELLED");
  const perDay = new Map<string, number>();
  for (const r of booked) perDay.set(istDate(r.startAt), (perDay.get(istDate(r.startAt)) ?? 0) + 1);

  const utilization = (list: { id: string; name: string; isActive: boolean }[], key: "bayId" | "technicianId") =>
    list.map(({ id, name, isActive }): Utilization => {
      const reservedMin = booked.filter((r) => r[key] === id).reduce((sum, r) => sum + r.durationMin, 0);
      return { id, name, isActive, reservedMin, capacityMin: OPERATING_MIN * days, pct: utilizationPct(reservedMin, days) };
    });

  return {
    from,
    to,
    today,
    todayTotal,
    upcoming,
    inService,
    checkedIn,
    completed: rows.filter((r) => r.status === "COMPLETED").length,
    cancelled: rows.length - booked.length,
    estimatedRevenueInr: booked.reduce((sum, r) => sum + r.priceInr, 0),
    volume: Array.from({ length: days }, (_, i) => {
      const date = addDays(from, i);
      return { date, count: perDay.get(date) ?? 0 };
    }),
    bayUtilization: utilization(bays, "bayId"),
    technicianUtilization: utilization(technicians, "technicianId"),
  };
}
