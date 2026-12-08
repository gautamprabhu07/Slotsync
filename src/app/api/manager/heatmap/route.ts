import { heatmapQuery } from "@/lib/contract";
import { getHeatmap } from "@/lib/heatmap";
import { ok, query, requireUser, route } from "@/lib/http";

export const GET = route(async (req) => {
  await requireUser("MANAGER");
  return ok(await getHeatmap(query(req, heatmapQuery)));
});
