import { getAppointment } from "@/lib/appointments";
import { rescheduleSchema } from "@/lib/contract";
import { body, ok, requireUser, route } from "@/lib/http";
import { rescheduleAppointment } from "@/lib/reschedule";

export const POST = route(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser("CUSTOMER");
  const { id } = await ctx.params;
  await rescheduleAppointment(user, id, await body(req, rescheduleSchema));
  return ok(await getAppointment(user, id));
});
