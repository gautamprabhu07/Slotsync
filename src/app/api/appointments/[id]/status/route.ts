import { getAppointment } from "@/lib/appointments";
import { statusSchema } from "@/lib/contract";
import { body, ok, requireUser, route } from "@/lib/http";
import { advanceStatus } from "@/lib/lifecycle";

export const POST = route(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser("MANAGER");
  const { id } = await ctx.params;
  await advanceStatus(user, id, await body(req, statusSchema));
  return ok(await getAppointment(user, id));
});
