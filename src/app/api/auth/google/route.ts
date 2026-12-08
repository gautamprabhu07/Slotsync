import { cookies } from "next/headers";
import { OAUTH_COOKIE, OAUTH_PATH, googleConfig, redirectUri, startFlow } from "@/lib/google";
import { route } from "@/lib/http";

const go = (location: string) => new Response(null, { status: 302, headers: { location } });

export const GET = route(async (req) => {
  const config = googleConfig();
  if (!config) return go("/login?google=unavailable");
  const flow = startFlow(config.clientId, redirectUri(req));
  (await cookies()).set(OAUTH_COOKIE, flow.cookie, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: OAUTH_PATH,
    maxAge: 600,
  });
  return go(flow.url);
});
