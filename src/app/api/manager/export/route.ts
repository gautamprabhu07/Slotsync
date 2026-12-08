import { rangeQuery } from "@/lib/contract";
import { appointmentsCsv, download } from "@/lib/exports";
import { query, requireUser, route } from "@/lib/http";

export const GET = route(async (req) => {
  await requireUser("MANAGER");
  return download(await appointmentsCsv(query(req, rangeQuery)), "text/csv");
});
