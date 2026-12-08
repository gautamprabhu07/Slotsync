import { Shell } from "@/components/shell";
import { requirePageUser } from "@/lib/auth";

export default async function CustomerLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser("CUSTOMER");
  return (
    <Shell user={user} nav={[
      { href: "/dashboard", label: "My garage", icon: "garage" },
      { href: "/book", label: "Book a service", icon: "book" },
      { href: "/vehicles", label: "Vehicles", icon: "car" },
    ]}>
      {children}
    </Shell>
  );
}
