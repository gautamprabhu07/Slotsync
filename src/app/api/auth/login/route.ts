import bcrypt from "bcryptjs";
import { createSession, destroySession } from "@/lib/auth";
import { loginSchema } from "@/lib/contract";
import { db } from "@/lib/db";
import { HttpError, body, ok, route } from "@/lib/http";
import { reserveLoginAttempt } from "@/lib/rate-limit";

// Compared against when the email is unknown, so timing does not reveal which accounts exist.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);

export const POST = route(async (req) => {
  const { email, password } = await body(req, loginSchema);
  const attempt = await reserveLoginAttempt(req, email);
  const user = await db.user.findUnique({ where: { email: email.toLowerCase() } });
  const valid = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !valid) throw new HttpError(401, "UNAUTHENTICATED", "Incorrect email or password.");
  await attempt.succeeded();
  await destroySession();
  await createSession(user.id);
  return ok({ id: user.id, name: user.name, email: user.email, role: user.role });
});
