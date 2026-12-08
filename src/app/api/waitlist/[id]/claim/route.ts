import { getAppointment } from "@/lib/appointments";
import { claimSchema } from "@/lib/contract";
import { body, ok, requireUser, route } from "@/lib/http";
import { claimWaitlist } from "@/lib/waitlist";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const user = await requireUser("CUSTOMER");
  const { startAt } = await body(req, claimSchema);
  const appointmentId = await claimWaitlist(user, (await params).id, startAt);
  return ok(await getAppointment(user, appointmentId), 201);
});
