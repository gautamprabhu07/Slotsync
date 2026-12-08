import { appointmentCalendar, download } from "@/lib/exports";
import { requireUser, route } from "@/lib/http";

export const GET = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const user = await requireUser("CUSTOMER");
  const { id } = await params;
  return download(await appointmentCalendar(user, id), "text/calendar");
});
