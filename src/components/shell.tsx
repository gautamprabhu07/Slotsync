"use client";
import Link from "next/link";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { CalendarPlus, CalendarRange, Car, ChartColumn, ClipboardList, LayoutDashboard, LogOut, Wrench } from "lucide-react";
import { INTRO_KEY } from "@/components/intro";
import { api } from "@/lib/api-client";

export function Wordmark() {
  return (
    <span className="inline-flex items-center gap-2 font-display text-2xl font-bold uppercase tracking-wide">
      <svg width="22" height="22" viewBox="0 0 22 22" overflow="visible" aria-hidden>
        <rect className="wm-stroke" x="0" y="2" width="13" height="4" fill="var(--color-lime)" />
        <rect className="wm-stroke" x="6" y="9" width="16" height="4" fill="var(--color-lime)" />
        <rect className="wm-stroke" x="2" y="16" width="9" height="4" fill="var(--color-lime)" />
      </svg>
      <span className="wm-text"><span className="block">SlotSync</span></span>
    </span>
  );
}

const ICONS = { garage: LayoutDashboard, book: CalendarPlus, car: Car, schedule: CalendarRange, jobs: ClipboardList, resources: Wrench, analytics: ChartColumn };
export type NavItem = { href: string; label: string; icon: keyof typeof ICONS };

export function Shell({ user, nav, wide, children }: {
  user: { name: string; role: string }; nav: NavItem[]; wide?: boolean; children: React.ReactNode;
}) {
  const path = usePathname();
  // A tab that has been signed in skips the login intro, including after sign out.
  useEffect(() => { try { sessionStorage.setItem(INTRO_KEY, "1"); } catch {} }, []);
  const portal = user.role === "MANAGER" ? "Service centre" : "Customer";
  async function signOut() {
    await api.logout().catch(() => null);
    window.location.assign("/login");
  }
  const signOutButton = (
    <button onClick={signOut} className="-mx-2 flex min-h-11 cursor-pointer items-center gap-2 rounded-[3px] px-2 text-sm font-semibold text-panel/80 hover:bg-cancelled hover:text-white focus-visible:bg-cancelled focus-visible:text-white lg:mt-2 lg:w-[calc(100%+1rem)]">
      <LogOut size={16} aria-hidden /> Sign out
    </button>
  );
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[14rem_minmax(0,1fr)]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-lime focus:p-3">Skip to content</a>
      <header className="on-ink bg-ink text-panel lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col">
        <div className="flex items-center justify-between px-4 lg:block lg:px-5 lg:pt-5">
          <Link href={nav[0].href} className="flex h-14 items-center lg:h-auto"><Wordmark /></Link>
          <p className="hidden text-xs text-panel/60 lg:mt-1 lg:block">{portal} portal</p>
          <div className="lg:hidden">{signOutButton}</div>
        </div>
        <nav aria-label="Main" className="grid auto-cols-fr grid-flow-col lg:mt-8 lg:block">
          {nav.map((n) => {
            const Icon = ICONS[n.icon];
            return (
              <Link key={n.href} href={n.href} aria-current={path === n.href ? "page" : undefined}
                className="flex min-h-14 flex-col items-center justify-center gap-1 border-b-[3px] border-transparent text-xs font-semibold text-panel/70 hover:text-panel aria-[current=page]:border-lime aria-[current=page]:text-panel lg:min-h-12 lg:flex-row lg:justify-start lg:gap-3 lg:border-b-0 lg:px-5 lg:text-sm lg:aria-[current=page]:bg-lime lg:aria-[current=page]:text-ink">
                <Icon size={18} aria-hidden /> {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto hidden border-t border-panel/15 px-5 py-4 lg:block">
          <p className="font-semibold">{user.name}</p>
          <p className="text-xs text-panel/60">{portal}</p>
          {signOutButton}
        </div>
      </header>
      <main id="main" className={`mx-auto w-full min-w-0 px-4 py-6 sm:px-6 lg:px-8 lg:py-8 ${wide ? "max-w-[112rem]" : "max-w-[82rem]"}`}>{children}</main>
    </div>
  );
}
