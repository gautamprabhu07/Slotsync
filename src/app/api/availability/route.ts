import { getAvailability } from "@/lib/booking";
import { availabilityQuery } from "@/lib/contract";
import { ok, query, requireUser, route } from "@/lib/http";

export const GET = route(async (req) => {
  const user = await requireUser("CUSTOMER");
  return ok(await getAvailability(user.id, query(req, availabilityQuery)));
});
