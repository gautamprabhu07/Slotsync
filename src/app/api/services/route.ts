import { db } from "@/lib/db";
import { ok, requireUser, route } from "@/lib/http";

export const GET = route(async () => {
  await requireUser();
  return ok(await db.service.findMany({ orderBy: { priceInr: "asc" } }));
});
