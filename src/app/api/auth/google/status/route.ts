import { googleConfig } from "@/lib/google";
import { ok, route } from "@/lib/http";

export const dynamic = "force-dynamic";
export const GET = route(async () => ok({ enabled: googleConfig() !== null }));
