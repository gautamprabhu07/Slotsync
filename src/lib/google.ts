/**
 * "Sign in with Google" (OpenID Connect authorization code flow with PKCE). Server only.
 * Google proves who someone is. A first-time address gets a CUSTOMER account; existing roles never change.
 */
import type { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";

export const OAUTH_COOKIE = "ss_oauth";
export const OAUTH_PATH = "/api/auth/google";

export function googleConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** Must match a redirect URI registered in Google Cloud, so a forged Host header gains nothing. */
export function redirectUri(req: Request) {
  const url = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host;
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0] ?? url.protocol.replace(":", "");
  return `${proto}://${host}${OAUTH_PATH}/callback`;
}

export function startFlow(clientId: string, redirect: string) {
  const [state, nonce, verifier] = [0, 1, 2].map(() => randomBytes(32).toString("base64url"));
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return { url: url.toString(), cookie: `${state}.${nonce}.${verifier}` };
}

/**
 * The identity to sign in or register, or null.
 * Google is authoritative only for Gmail and Workspace (`hd`) addresses; other verified addresses may have
 * changed owner since Google checked them, so they are refused.
 */
export function trustedProfile(claims: Record<string, unknown>, clientId: string, nonce: string, now = Date.now()) {
  const { iss, aud, exp, email, email_verified, hd } = claims;
  if (iss !== "https://accounts.google.com" && iss !== "accounts.google.com") return null;
  if (aud !== clientId || claims.nonce !== nonce) return null;
  if (typeof exp !== "number" || exp * 1000 <= now) return null;
  if (typeof email !== "string" || email_verified !== true) return null;
  const address = email.toLowerCase();
  if (!address.endsWith("@gmail.com") && typeof hd !== "string") return null;
  const name = typeof claims.name === "string" ? claims.name.trim().slice(0, 80) : "";
  return { email: address, name: name || address.split("@")[0] };
}

/**
 * The account for a trusted identity, creating a customer the first time. An existing account is returned
 * untouched. The new password hash is of a discarded random value, so the account has no usable password.
 */
export async function findOrCreateCustomer(db: PrismaClient, profile: { email: string; name: string }) {
  const where = { email: profile.email };
  const existing = await db.user.findUnique({ where });
  if (existing) return existing;
  const passwordHash = await bcrypt.hash(randomBytes(32).toString("base64url"), 10);
  // skipDuplicates: two simultaneous first sign-ins create one account.
  await db.user.createMany({ data: [{ ...profile, passwordHash, role: "CUSTOMER" }], skipDuplicates: true });
  return db.user.findUniqueOrThrow({ where });
}

/**
 * Exchanges the one-time code. The ID token comes straight from Google over TLS in answer to our client
 * secret, so its claims are checked without a separate signature check (OpenID Connect Core 3.1.3.7).
 */
export async function exchangeCode(
  config: { clientId: string; clientSecret: string },
  input: { code: string; verifier: string; nonce: string; redirect: string },
) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: input.code,
      code_verifier: input.verifier,
      redirect_uri: input.redirect,
      client_id: config.clientId,
      client_secret: config.clientSecret,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return null;
  const { id_token } = (await res.json()) as { id_token?: string };
  const payload = id_token?.split(".")[1];
  if (!payload) return null;
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  return trustedProfile(claims, config.clientId, input.nonce);
}
