import { getAnalytics } from "@/lib/analytics";
import { rangeQuery } from "@/lib/contract";
import { ok, query, requireUser, route } from "@/lib/http";

export const GET = route(async (req) => {
  await requireUser("MANAGER");
  return ok(await getAnalytics(query(req, rangeQuery)));
});
