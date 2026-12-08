import { cookies } from "next/headers";
import { createSession, destroySession } from "@/lib/auth";
import { db } from "@/lib/db";
import { OAUTH_COOKIE, OAUTH_PATH, exchangeCode, googleConfig, redirectUri } from "@/lib/google";

const go = (location: string) => new Response(null, { status: 302, headers: { location } });

// A browser navigation, so every outcome is a redirect rather than the JSON envelope.
export async function GET(req: Request) {
  try {
    const config = googleConfig();
    if (!config) return go("/login?google=unavailable");
    const jar = await cookies();
    const [state, nonce, verifier] = jar.get(OAUTH_COOKIE)?.value.split(".") ?? [];
    jar.set(OAUTH_COOKIE, "", { path: OAUTH_PATH, maxAge: 0 }); // single use
    const params = new URL(req.url).searchParams;
    const code = params.get("code");
    if (!state || !verifier || params.get("state") !== state || !code) return go("/login?google=failed");
    const email = await exchangeCode(config, { code, verifier, nonce, redirect: redirectUri(req) });
    if (!email) return go("/login?google=failed");
    const user = await db.user.findUnique({ where: { email } });
    if (!user) return go("/login?google=no_account");
    await destroySession();
    await createSession(user.id);
    return go(user.role === "MANAGER" ? "/manager" : "/dashboard");
  } catch (e) {
    console.error(e);
    return go("/login?google=failed");
  }
}
