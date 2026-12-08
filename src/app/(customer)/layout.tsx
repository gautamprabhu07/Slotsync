import { Shell } from "@/components/shell";
import { requirePageUser } from "@/lib/auth";

export default async function CustomerLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser("CUSTOMER");
  return (
    <Shell user={user} nav={[{ href: "/dashboard", label: "My garage" }, { href: "/book", label: "Book a service" }, { href: "/vehicles", label: "Vehicles" }]}>
      {children}
    </Shell>
  );
}
