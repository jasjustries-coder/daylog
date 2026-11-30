import { CalendarDays, CalendarPlus, ChartLine, Ellipsis, SunMedium, type LucideIcon } from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon };

/** The five tabs (PRD §6 Navigation). "More" opens Settings. */
export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/", label: "Today", icon: SunMedium },
  { href: "/plan", label: "Plan", icon: CalendarPlus },
  { href: "/history", label: "History", icon: CalendarDays },
  { href: "/insights", label: "Insights", icon: ChartLine },
  { href: "/settings", label: "More", icon: Ellipsis },
];

export function isActive(pathname: string | null, href: string): boolean {
  if (!pathname) return false;
  if (href === "/") return pathname === "/";
  if (href === "/history") return pathname.startsWith("/history") || pathname.startsWith("/day/");
  if (href === "/plan") return pathname.startsWith("/plan");
  return pathname === href || pathname.startsWith(`${href}/`);
}
