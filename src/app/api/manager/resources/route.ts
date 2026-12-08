import { dayQuery } from "@/lib/contract";
import { ok, query, requireUser, route } from "@/lib/http";
import { getResources } from "@/lib/resources";
import { istDate } from "@/lib/time";

export const GET = route(async (req) => {
  await requireUser("MANAGER");
  return ok(await getResources(query(req, dayQuery).date ?? istDate()));
});
