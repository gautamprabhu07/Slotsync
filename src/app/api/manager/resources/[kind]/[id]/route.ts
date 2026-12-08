import { resourcePatchSchema } from "@/lib/contract";
import { body, notFound, ok, requireUser, route } from "@/lib/http";
import { setResourceAvailability } from "@/lib/resources";

export const PATCH = route(async (req, ctx: { params: Promise<{ kind: string; id: string }> }) => {
  await requireUser("MANAGER");
  const { kind, id } = await ctx.params;
  if (kind !== "bay" && kind !== "technician") throw notFound("Resource");
  const { isActive } = await body(req, resourcePatchSchema);
  await setResourceAvailability(kind, id, isActive);
  return ok(null);
});
