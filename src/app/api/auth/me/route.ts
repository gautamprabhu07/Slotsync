import { ok, requireUser, route } from "@/lib/http";

export const GET = route(async () => ok(await requireUser()));
