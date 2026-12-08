/** Moves a confirmed booking to a new time in one transaction. Server only. */
import { rescheduleBlockedReason } from "./appointments";
import { loadWindow, slotTaken, toBookingError, vehicleBusy, withScheduleLock } from "./booking";
import type { User } from "./contract";
import { HttpError, notFound } from "./http";
import { overlaps, pickResource, slotProblem } from "./scheduling";
import { formatDate, formatTime, istDate } from "./time";

const when = (d: Date) => `${formatDate(d)}, ${formatTime(d)}`;

/**
 * Same lock and rules as booking, ignoring this appointment's own reservation. Reference, vehicle,
 * service, duration and price are kept. Any failure rolls the transaction back, leaving it unchanged.
 */
export async function rescheduleAppointment(user: User, id: string, input: { fromStartAt: string; startAt: string }) {
  const start = new Date(input.startAt);
  try {
    await withScheduleLock(async (tx) => {
      const a = await tx.appointment.findFirst({ where: { id, customerId: user.id } });
      if (!a) throw notFound("Appointment");
      const blocked = rescheduleBlockedReason(user, a.status, a.startAt);
      if (blocked) throw new HttpError(409, "RESCHEDULE_NOT_ALLOWED", blocked);
      if (+a.startAt !== Date.parse(input.fromStartAt)) {
        throw new HttpError(409, "STALE_STATUS", "This appointment has already moved. Refresh and try again.");
      }
      const problem = slotProblem(start, a.durationMin);
      if (problem) throw new HttpError(400, "INVALID_SLOT", problem);
      if (+start === +a.startAt) throw new HttpError(400, "INVALID_SLOT", "The appointment is already at that time.");

      const end = new Date(start.getTime() + a.durationMin * 60_000);
      const day = await loadWindow(tx, istDate(start), istDate(start), a.id);
      if (day.busy.some((b) => b.vehicleId === a.vehicleId && overlaps(b, start, end))) throw vehicleBusy();

      // Technician: same workload rule as booking (this appointment's own minutes are already excluded).
      // Bay: stay put when it can still take the job, so the vehicle does not move needlessly.
      const bayId =
        pickResource(day.bayIds.includes(a.bayId) ? [a.bayId] : [], "bayId", day.busy, start, end) ??
        pickResource(day.bayIds, "bayId", day.busy, start, end);
      const technicianId = pickResource(day.techIds, "technicianId", day.busy, start, end);
      if (!bayId || !technicianId) throw slotTaken();

      const { count } = await tx.appointment.updateMany({
        where: { id, status: "CONFIRMED", startAt: a.startAt },
        data: { startAt: start, endAt: end, bayId, technicianId },
      });
      if (!count) throw new HttpError(409, "STALE_STATUS", "This appointment was updated. Refresh and try again.");
      await tx.appointmentEvent.create({
        data: {
          appointmentId: id,
          actorId: user.id,
          remark: `Rescheduled from ${when(a.startAt)} to ${when(start)}.`,
          reschedule: {
            fromStartAt: a.startAt.toISOString(),
            toStartAt: start.toISOString(),
            fromBayId: a.bayId,
            toBayId: bayId,
            fromTechnicianId: a.technicianId,
            toTechnicianId: technicianId,
          },
        },
      });
    });
  } catch (e) {
    throw toBookingError(e);
  }
}
