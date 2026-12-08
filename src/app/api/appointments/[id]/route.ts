import { getAppointment } from "@/lib/appointments";
import { ok, requireUser, route } from "@/lib/http";

export const GET = route(async (_req, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  return ok(await getAppointment(user, (await ctx.params).id));
});
