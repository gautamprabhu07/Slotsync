import { getSchedule } from "@/lib/appointments";
import { dayQuery } from "@/lib/contract";
import { ok, query, requireUser, route } from "@/lib/http";
import { istDate } from "@/lib/time";

export const GET = route(async (req) => {
  await requireUser("MANAGER");
  return ok(await getSchedule(query(req, dayQuery).date ?? istDate()));
});
