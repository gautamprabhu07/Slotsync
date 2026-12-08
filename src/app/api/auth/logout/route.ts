import { destroySession } from "@/lib/auth";
import { assertSameOrigin, ok, route } from "@/lib/http";

export const POST = route(async (req) => {
  assertSameOrigin(req);
  await destroySession();
  return ok(null);
});
