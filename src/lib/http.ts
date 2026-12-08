/** Route handler plumbing: envelope, errors, auth guard, input parsing, CSRF checks. Server only. */
import type { z } from "zod";
import { getUser } from "./auth";
import type { ErrorCode, Role, User } from "./contract";

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: ErrorCode,
    message: string,
    public fields?: Record<string, string>,
    public headers?: Record<string, string>,
  ) {
    super(message);
  }
}
export const notFound = (what = "Record") => new HttpError(404, "NOT_FOUND", `${what} not found.`);

export const ok = (data: unknown, status = 200) => Response.json({ data }, { status });

/** Wraps a handler so every failure uses the contract's error envelope. */
export function route<C = unknown>(handler: (req: Request, ctx: C) => Promise<Response>) {
  return async (req: Request, ctx: C) => {
    try {
      return await handler(req, ctx);
    } catch (e) {
      if (e instanceof HttpError) {
        const error = { code: e.code, message: e.message, fields: e.fields };
        return Response.json({ error }, { status: e.status, headers: e.headers });
      }
      console.error(e);
      return Response.json({ error: { code: "INTERNAL", message: "Something went wrong. Please try again." } }, { status: 500 });
    }
  };
}

export async function requireUser(role?: Role): Promise<User> {
  const user = await getUser();
  if (!user) throw new HttpError(401, "UNAUTHENTICATED", "Please sign in.");
  if (role && user.role !== role) throw new HttpError(403, "FORBIDDEN", "Your account cannot perform this action.");
  return user;
}

export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  const fields: Record<string, string> = {};
  for (const i of r.error.issues) fields[i.path.join(".") || "body"] ??= i.message;
  throw new HttpError(400, "VALIDATION", "Please check the highlighted fields.", fields);
}

export const query = <S extends z.ZodType>(req: Request, schema: S) =>
  parse(schema, Object.fromEntries(new URL(req.url).searchParams));

/** CSRF defence for mutations: JSON content type (forces a preflight cross-site) and matching Origin. */
export function assertSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const json = req.headers.get("content-type")?.startsWith("application/json");
  if (!json || (origin && URL.parse(origin)?.host !== host)) {
    throw new HttpError(403, "FORBIDDEN", "Request rejected.");
  }
}

export async function body<S extends z.ZodType>(req: Request, schema: S): Promise<z.output<S>> {
  assertSameOrigin(req);
  const json = await req.json().catch(() => {
    throw new HttpError(400, "VALIDATION", "Request body must be valid JSON.");
  });
  return parse(schema, json);
}
