import { getAppointment } from "@/lib/appointments";
import { etaSchema } from "@/lib/contract";
import { updateEta } from "@/lib/delays";
import { body, ok, requireUser, route } from "@/lib/http";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const manager = await requireUser("MANAGER");
  const input = await body(req, etaSchema);
  const { id } = await params;
  await updateEta(manager, id, input);
  return ok(await getAppointment(manager, id));
});
