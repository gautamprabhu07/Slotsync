/** One rating per completed appointment, from its owner. Server only. */
import type { User } from "./contract";
import { db } from "./db";
import { HttpError, notFound } from "./http";

const notAllowed = (message: string) => new HttpError(409, "FEEDBACK_NOT_ALLOWED", message);

export async function addFeedback(user: User, id: string, input: { rating: number; comment?: string }) {
  const a = await db.appointment.findFirst({ where: { id, customerId: user.id }, select: { status: true } });
  if (!a) throw notFound("Appointment");
  if (a.status !== "COMPLETED") throw notAllowed("Feedback opens once the service is completed.");
  try {
    await db.serviceFeedback.create({ data: { appointmentId: id, rating: input.rating, comment: input.comment || null } });
  } catch (e) {
    // The unique appointment id settles simultaneous submissions.
    if ((e as { code?: string }).code === "P2002") throw notAllowed("Feedback has already been given for this appointment.");
    throw e;
  }
}
