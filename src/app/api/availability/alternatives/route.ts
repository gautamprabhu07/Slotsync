import { getAlternatives } from "@/lib/booking";
import { alternativesQuery } from "@/lib/contract";
import { ok, query, requireUser, route } from "@/lib/http";

export const GET = route(async (req) => {
  const user = await requireUser("CUSTOMER");
  return ok(await getAlternatives(user.id, query(req, alternativesQuery)));
});
