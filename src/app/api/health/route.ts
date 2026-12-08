import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Liveness plus a real database round trip. Exposes no configuration or personal data. */
export async function GET() {
  try {
    const services = await db.service.count();
    return Response.json({ data: { ok: true, services } });
  } catch (e) {
    console.error("health check failed", e);
    return Response.json({ error: { code: "INTERNAL", message: "Database unavailable" } }, { status: 503 });
  }
}
