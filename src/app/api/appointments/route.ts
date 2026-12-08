import { getAppointment, listAppointments } from "@/lib/appointments";
import { createAppointment } from "@/lib/booking";
import { appointmentQuery, bookingSchema } from "@/lib/contract";
import { body, ok, query, requireUser, route } from "@/lib/http";

export const GET = route(async (req) => {
  const user = await requireUser();
  return ok(await listAppointments(user, query(req, appointmentQuery)));
});

export const POST = route(async (req) => {
  const user = await requireUser("CUSTOMER");
  const id = await createAppointment(user.id, await body(req, bookingSchema));
  return ok(await getAppointment(user, id), 201);
});
