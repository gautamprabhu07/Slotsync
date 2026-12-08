import { getAppointment } from "@/lib/appointments";
import { remarkSchema } from "@/lib/contract";
import { body, ok, requireUser, route } from "@/lib/http";
import { addRemark } from "@/lib/lifecycle";

export const POST = route(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser("MANAGER");
  const { id } = await ctx.params;
  const { remark } = await body(req, remarkSchema);
  await addRemark(user, id, remark);
  return ok(await getAppointment(user, id), 201);
});
