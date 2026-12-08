/**
 * Reserved bay occupancy per IST hour. This measures booked capacity, not market demand: it cannot see
 * customers who found no slot. Server only.
 */
import type { Heatmap } from "./contract";
import { db } from "./db";
import { HttpError } from "./http";
import { CLOSE_MIN, OPEN_MIN, addDays, istDate, istMinutes, istToUtc } from "./time";

const BUCKET_MIN = 60;
const MAX_DAYS = 7;

export async function getHeatmap(q: { from?: string; to?: string }): Promise<Heatmap> {
  const today = istDate();
  const to = q.to ?? (q.from ? addDays(q.from, 6) : today);
  const from = q.from ?? addDays(to, -6);
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  if (days < 1 || days > MAX_DAYS) {
    throw new HttpError(400, "VALIDATION", `Choose a period of 1 to ${MAX_DAYS} days.`, { to: "Invalid period" });
  }
  const [rows, bayCount] = await Promise.all([
    db.appointment.findMany({
      where: { status: { not: "CANCELLED" }, startAt: { gte: istToUtc(from, 0), lt: istToUtc(addDays(to, 1), 0) } },
      select: { startAt: true, durationMin: true },
    }),
    // All bays: availability is not tracked historically.
    db.bay.count(),
  ]);
  const jobs = rows.map((r) => ({ date: istDate(r.startAt), start: istMinutes(r.startAt), end: istMinutes(r.startAt) + r.durationMin }));
  const capacityMin = BUCKET_MIN * bayCount;

  return {
    from,
    to,
    bucketMin: BUCKET_MIN,
    bayCount,
    days: Array.from({ length: days }, (_, i) => {
      const date = addDays(from, i);
      const today = jobs.filter((j) => j.date === date);
      return {
        date,
        buckets: Array.from({ length: (CLOSE_MIN - OPEN_MIN) / BUCKET_MIN }, (_, h) => {
          const startMin = OPEN_MIN + h * BUCKET_MIN;
          const overlap = today.map((j) => Math.max(0, Math.min(j.end, startMin + BUCKET_MIN) - Math.max(j.start, startMin)));
          const reservedMin = overlap.reduce((a, b) => a + b, 0);
          return {
            startMin,
            reservedMin,
            capacityMin,
            pct: capacityMin ? Math.round((reservedMin / capacityMin) * 1000) / 10 : 0,
            appointments: overlap.filter(Boolean).length,
          };
        }),
      };
    }),
  };
}
