import { getAppointment } from "@/lib/appointments";
import { cancelSchema } from "@/lib/contract";
import { body, ok, requireUser, route } from "@/lib/http";
import { cancelAppointment } from "@/lib/lifecycle";

export const POST = route(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const { reason } = await body(req, cancelSchema);
  await cancelAppointment(user, id, reason);
  return ok(await getAppointment(user, id));
});
