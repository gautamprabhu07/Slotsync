import { waitlistSchema } from "@/lib/contract";
import { body, ok, requireUser, route } from "@/lib/http";
import { joinWaitlist, listWaitlist } from "@/lib/waitlist";

export const GET = route(async () => ok(await listWaitlist(await requireUser("CUSTOMER"))));

export const POST = route(async (req) => {
  const user = await requireUser("CUSTOMER");
  return ok(await joinWaitlist(user, await body(req, waitlistSchema)), 201);
});
