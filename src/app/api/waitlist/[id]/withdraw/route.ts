import { assertSameOrigin, ok, requireUser, route } from "@/lib/http";
import { withdrawWaitlist } from "@/lib/waitlist";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const user = await requireUser("CUSTOMER");
  assertSameOrigin(req);
  return ok(await withdrawWaitlist(user, (await params).id));
});
