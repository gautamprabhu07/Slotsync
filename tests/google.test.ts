import { PrismaClient } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { exchangeCode, findOrCreateCustomer, trustedProfile } from "@/lib/google";
import { BASE_URL, TEST_DB_URL } from "./env";

const NOW = Date.UTC(2026, 11, 8);
const claims = {
  iss: "https://accounts.google.com",
  aud: "client",
  nonce: "n1",
  exp: NOW / 1000 + 600,
  email: "Fictional.Person@gmail.com",
  email_verified: true,
};
const get = (path: string, cookie?: string) =>
  fetch(BASE_URL + path, { redirect: "manual", headers: cookie ? { cookie } : undefined });

afterEach(() => vi.unstubAllGlobals());

describe("Google ID token claims", () => {
  it("accepts a verified Gmail or Workspace address, lower-cased", () => {
    expect(trustedProfile({ ...claims, name: " Fictional Person " }, "client", "n1", NOW))
      .toEqual({ email: "fictional.person@gmail.com", name: "Fictional Person" });
    expect(trustedProfile({ ...claims, email: "a@works.example", hd: "works.example" }, "client", "n1", NOW))
      .toEqual({ email: "a@works.example", name: "a" });
  });

  it.each([
    ["wrong issuer", { iss: "https://evil.example" }],
    ["wrong audience", { aud: "other" }],
    ["wrong nonce", { nonce: "n2" }],
    ["expired", { exp: NOW / 1000 - 1 }],
    ["unverified email", { email_verified: false }],
    ["address Google does not control", { email: "a@elsewhere.example" }],
  ])("refuses %s", (_name, change) => {
    expect(trustedProfile({ ...claims, ...change }, "client", "n1", NOW)).toBeNull();
  });

  it("reads the email from the token response and returns null when Google refuses the code", async () => {
    const token = `x.${Buffer.from(JSON.stringify({ ...claims, exp: Date.now() / 1000 + 600 })).toString("base64url")}.y`;
    const config = { clientId: "client", clientSecret: "secret" };
    const input = { code: "c", verifier: "v", nonce: "n1", redirect: "http://localhost/cb" };
    vi.stubGlobal("fetch", async () => Response.json({ id_token: token }));
    expect(await exchangeCode(config, input)).toMatchObject({ email: "fictional.person@gmail.com" });
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 400 }));
    expect(await exchangeCode(config, input)).toBeNull();
  });
});

describe("Google accounts", () => {
  it("creates one customer for simultaneous first sign-ins and never changes an existing account", async () => {
    const db = new PrismaClient({ datasourceUrl: TEST_DB_URL });
    const email = `signup.${Date.now()}@gmail.com`;
    try {
      const [a, b] = await Promise.all([1, 2].map(() => findOrCreateCustomer(db, { email, name: "New Person" })));
      expect(a.id).toBe(b.id);
      expect(a.role).toBe("CUSTOMER");
      const manager = await findOrCreateCustomer(db, { email: "manager@slotsync.test", name: "Someone Else" });
      expect(manager.role).toBe("MANAGER");
      expect(manager.name).not.toBe("Someone Else");
    } finally {
      await db.user.deleteMany({ where: { email } });
      await db.$disconnect();
    }
  });
});

describe("Google routes", () => {
  it("starts the flow with state, nonce and PKCE bound to an HttpOnly cookie", async () => {
    const res = await get("/api/auth/google");
    expect(res.status).toBe(302);
    const url = new URL(res.headers.get("location")!);
    const cookie = res.headers.get("set-cookie")!;
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("redirect_uri")).toMatch(/\/api\/auth\/google\/callback$/);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(cookie).toContain(`ss_oauth=${url.searchParams.get("state")}.${url.searchParams.get("nonce")}.`);
    expect(cookie).toMatch(/HttpOnly/i);
  });

  it("rejects a callback without the matching state, issuing no session", async () => {
    for (const cookie of [undefined, "ss_oauth=expected.n.v"]) {
      const res = await get("/api/auth/google/callback?code=abc&state=forged", cookie);
      expect(res.headers.get("location")).toBe("/login?google=failed");
      expect(res.headers.get("set-cookie") ?? "").not.toContain("ss_session=");
    }
  });
});
