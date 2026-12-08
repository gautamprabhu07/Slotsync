"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { api } from "@/lib/api-client";

export function Wordmark() {
  return (
    <span className="inline-flex items-center gap-2 font-display text-2xl font-bold uppercase tracking-wide">
      <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden>
        <rect x="0" y="2" width="13" height="4" fill="var(--color-lime)" />
        <rect x="6" y="9" width="16" height="4" fill="var(--color-lime)" />
        <rect x="2" y="16" width="9" height="4" fill="var(--color-lime)" />
      </svg>
      SlotSync
    </span>
  );
}

export function Shell({ user, nav, wide, children }: {
  user: { name: string }; nav: { href: string; label: string }[]; wide?: boolean; children: React.ReactNode;
}) {
  const path = usePathname();
  const width = wide ? "max-w-[90rem]" : "max-w-5xl";
  async function signOut() {
    await api.logout().catch(() => null);
    window.location.assign("/login");
  }
  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-lime focus:p-3">Skip to content</a>
      <header className="on-ink bg-ink text-panel">
        <div className={`mx-auto flex flex-wrap items-center gap-x-8 px-4 sm:px-6 ${width}`}>
          <Link href={nav[0].href} className="flex h-14 items-center"><Wordmark /></Link>
          <nav aria-label="Main" className="order-last flex w-full overflow-x-auto sm:order-none sm:w-auto">
            {nav.map((n) => (
              <Link key={n.href} href={n.href} aria-current={path === n.href ? "page" : undefined}
                className="flex h-11 items-center border-b-[3px] border-transparent px-2 text-sm sm:px-3 font-semibold text-panel/70 hover:text-panel aria-[current=page]:border-lime aria-[current=page]:text-panel sm:h-14">
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="hidden text-panel/70 sm:inline">{user.name}</span>
            <button onClick={signOut} className="flex min-h-11 cursor-pointer items-center gap-1.5 font-semibold">
              <LogOut size={16} aria-hidden /> Sign out
            </button>
          </div>
        </div>
      </header>
      <main id="main" className={`mx-auto px-4 py-6 sm:px-6 sm:py-8 ${width}`}>{children}</main>
    </div>
  );
}
