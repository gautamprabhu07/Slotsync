import { Shell } from "@/components/shell";
import { requirePageUser } from "@/lib/auth";

export default async function ManagerLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser("MANAGER");
  return <Shell wide user={user} nav={[
    { href: "/manager", label: "Schedule" }, { href: "/manager/appointments", label: "Appointments" },
    { href: "/manager/resources", label: "Resources" }, { href: "/manager/analytics", label: "Analytics" },
  ]}>{children}</Shell>;
}
