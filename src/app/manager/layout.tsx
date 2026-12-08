import { Shell } from "@/components/shell";
import { requirePageUser } from "@/lib/auth";

export default async function ManagerLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser("MANAGER");
  return <Shell wide user={user} nav={[{ href: "/manager", label: "Schedule" }]}>{children}</Shell>;
}
