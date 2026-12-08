/** Pure scheduling rules. Intervals are half-open [start, end), so back-to-back jobs do not collide. */
import { BOOKING_HORIZON_DAYS, CLOSE_MIN, OPEN_MIN, SLOT_STEP_MIN, addDays, istDate, istMinutes } from "./time";

export interface Busy {
  startAt: Date;
  endAt: Date;
  bayId: string;
  technicianId: string;
  vehicleId: string;
}

export const overlaps = (a: { startAt: Date; endAt: Date }, start: Date, end: Date) => a.startAt < end && start < a.endAt;

/** Why a requested start is not bookable at all (independent of resources), or null. */
export function slotProblem(start: Date, durationMin: number, now = new Date()): string | null {
  const min = istMinutes(start);
  if (start <= now) return "That time is in the past.";
  if (start.getUTCSeconds() || start.getUTCMilliseconds() || min % SLOT_STEP_MIN) {
    return `Appointments start every ${SLOT_STEP_MIN} minutes.`;
  }
  if (min < OPEN_MIN || min + durationMin > CLOSE_MIN) return "The service must fit between 9:00 AM and 6:00 PM.";
  if (istDate(start) > addDays(istDate(now), BOOKING_HORIZON_DAYS)) {
    return `Bookings open up to ${BOOKING_HORIZON_DAYS} days ahead.`;
  }
  return null;
}

/**
 * Workload-aware allocation: among resources free for the whole interval, the one with the fewest
 * non-cancelled reserved minutes on that IST date; ties go to the lowest id. `ids` holds active resources
 * only and `day` that date's live reservations, both read under the schedule lock.
 */
export function pickResource(ids: string[], key: "bayId" | "technicianId", day: Busy[], start: Date, end: Date) {
  const load = (id: string) =>
    day.filter((a) => a[key] === id).reduce((m, a) => m + (a.endAt.getTime() - a.startAt.getTime()), 0);
  return (
    ids
      .filter((id) => !day.some((a) => a[key] === id && overlaps(a, start, end)))
      .sort((x, y) => load(x) - load(y) || x.localeCompare(y))[0] ?? null
  );
}
