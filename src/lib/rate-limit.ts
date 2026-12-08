/**
 * Login throttle shared by all server instances through PostgreSQL. Server only.
 *
 * Fixed 15-minute windows, two counters:
 *  - (email, client address): 5 attempts. Cleared by a successful login.
 *  - client address: 30 failed attempts across all emails.
 * Each attempt is counted by one atomic upsert BEFORE the password is checked, so parallel guesses cannot
 * all slip under the limit. Unknown and known emails behave identically. There is deliberately no
 * email-only lock: anyone could use it to lock a real (or demo) account.
 */
import { createHash } from "node:crypto";
import { db } from "./db";
import { HttpError } from "./http";

export const WINDOW_MIN = 15;
export const PAIR_LIMIT = 5;
export const ADDRESS_LIMIT = 30;

const hash = (value: string) => createHash("sha256").update(value).digest("hex");

/** Vercel overwrites these headers with the real client address; behind other proxies they must be trusted explicitly. */
const clientAddress = (req: Request) =>
  (req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0] ?? "unknown").trim().slice(0, 64);

async function hit(key: string, limit: number) {
  const [row] = await db.$queryRaw<{ attempts: number; retryAfter: number }[]>`
    INSERT INTO "LoginThrottle" AS t ("key", "attempts", "expiresAt")
    VALUES (${key}, 1, now() + make_interval(mins => ${WINDOW_MIN}::int))
    ON CONFLICT ("key") DO UPDATE SET
      "attempts"  = CASE WHEN t."expiresAt" <= now() THEN 1 ELSE LEAST(t."attempts" + 1, 1000) END,
      "expiresAt" = CASE WHEN t."expiresAt" <= now() THEN excluded."expiresAt" ELSE t."expiresAt" END
    RETURNING "attempts", GREATEST(1, CEIL(EXTRACT(EPOCH FROM ("expiresAt" - now()))))::int AS "retryAfter"`;
  if (row.attempts > limit) {
    const minutes = Math.ceil(row.retryAfter / 60);
    throw new HttpError(
      429,
      "RATE_LIMITED",
      `Too many sign-in attempts. Try again in ${minutes} minute${minutes > 1 ? "s" : ""}.`,
      undefined,
      { "retry-after": String(row.retryAfter) },
    );
  }
}

/** Counts this attempt or throws 429. Call `succeeded()` once the password has been verified. */
export async function reserveLoginAttempt(req: Request, email: string) {
  const address = clientAddress(req);
  const addressKey = hash(`address|${address}`);
  const pairKey = hash(`pair|${email.toLowerCase()}|${address}`);
  await db.$executeRaw`DELETE FROM "LoginThrottle" WHERE "expiresAt" <= now()`;
  // Address first: once it is blocked, no further per-email rows can be created from it.
  await hit(addressKey, ADDRESS_LIMIT);
  await hit(pairKey, PAIR_LIMIT);
  return {
    async succeeded() {
      await db.$executeRaw`DELETE FROM "LoginThrottle" WHERE "key" = ${pairKey}`;
      await db.$executeRaw`UPDATE "LoginThrottle" SET "attempts" = GREATEST("attempts" - 1, 0) WHERE "key" = ${addressKey}`;
    },
  };
}
