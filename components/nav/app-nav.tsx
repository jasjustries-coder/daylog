"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { isActive, NAV_ITEMS } from "./nav-items";

/**
 * One nav, three layouts (PRD §6): bottom tab bar under 640px, a navigation rail from 640px,
 * and a labelled left sidebar from 1024px.
 */
export function AppNav() {
  return <NavShell pathname={usePathname()} />;
}

export function NavShell({ pathname }: { pathname: string | null }) {
  return (
    <nav
      aria-label="Main"
      className={cn(
        "fixed z-40 border-border bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80",
        // phone: bottom bar
        "inset-x-0 bottom-0 border-t pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]",
        // tablet: rail
        "sm:inset-y-0 sm:right-auto sm:left-0 sm:w-20 sm:border-t-0 sm:border-r sm:pt-[max(1rem,env(safe-area-inset-top))] sm:pr-0 sm:pb-[env(safe-area-inset-bottom)]",
        // desktop: sidebar
        "lg:w-60",
      )}
    >
      <div className="hidden px-6 pb-6 text-lg font-semibold tracking-tight lg:block">Daylog</div>
      <ul className="grid grid-cols-5 sm:flex sm:flex-col sm:gap-1 sm:px-2 lg:px-3">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-medium text-muted-foreground transition-colors",
                  "hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
                  "sm:min-h-16 lg:min-h-11 lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:text-sm",
                  active && "text-primary hover:text-primary sm:bg-primary/10",
                )}
              >
                <Icon className="size-6 lg:size-5" aria-hidden />
                <span>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
