import { getAppointment } from "@/lib/appointments";
import { feedbackSchema } from "@/lib/contract";
import { addFeedback } from "@/lib/feedback";
import { body, ok, requireUser, route } from "@/lib/http";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const user = await requireUser("CUSTOMER");
  const input = await body(req, feedbackSchema);
  const { id } = await params;
  await addFeedback(user, id, input);
  return ok(await getAppointment(user, id), 201);
});
