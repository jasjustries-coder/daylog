import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import {
  Apple,
  Bot,
  ChevronRight,
  CircleCheck,
  ClipboardList,
  Database,
  HardDrive,
  Dumbbell,
  Gauge,
  Hash,
  IndianRupee,
  KeyRound,
  LogOut,
  Repeat,
  Smartphone,
  Tag,
  User,
  type LucideIcon,
} from "lucide-react";
import { UsageDot } from "@/components/nav/usage-dot";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { signOut } from "../actions";

export const metadata: Metadata = { title: "More" };

const LINKS: { href: string; label: string; description: string; icon: LucideIcon }[] = [
  {
    href: "/settings/profile",
    label: "Profile and targets",
    description: "Name, time zone, day start, targets, score",
    icon: User,
  },
  { href: "/settings/categories", label: "Categories", description: "Task categories and colours", icon: Tag },
  {
    href: "/settings/spend-categories",
    label: "Spend categories",
    description: "Groups for what you spend, with colours",
    icon: IndianRupee,
  },
  {
    href: "/settings/exercises",
    label: "Exercises",
    description: "Your exercise library, MET values and records",
    icon: Dumbbell,
  },
  {
    href: "/settings/templates",
    label: "Templates",
    description: "Workouts you repeat, like Push day",
    icon: ClipboardList,
  },
  { href: "/settings/foods", label: "My Foods", description: "Foods and meals you log often", icon: Apple },
  { href: "/settings/habits", label: "Habits", description: "Daily habits to check off", icon: CircleCheck },
  {
    href: "/settings/recurring",
    label: "Recurring tasks",
    description: "Daily, weekday or weekly tasks added to your plan",
    icon: Repeat,
  },
  {
    href: "/settings/trackers",
    label: "Trackers",
    description: "Anything else to log per day: numbers, yes/no, 1–5",
    icon: Gauge,
  },
  { href: "/settings/tags", label: "Tags", description: "Rename or delete tags", icon: Hash },
  {
    href: "/settings/agents",
    label: "Agent access",
    description: "Tokens for Claude Code, scripts and the API",
    icon: KeyRound,
  },
  {
    href: "/settings/agent-activity",
    label: "Agent activity",
    description: "What agents changed, with undo",
    icon: Bot,
  },
  {
    href: "/settings/data",
    label: "Data",
    description: "Download JSON, CSV or photos; restore from an export",
    icon: Database,
  },
  {
    href: "/settings/usage",
    label: "Storage & usage",
    description: "Database and photo storage against the free tier",
    icon: HardDrive,
  },
  {
    href: "/settings/install",
    label: "Install the app",
    description: "Android and iPhone home-screen steps",
    icon: Smartphone,
  },
];

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="More" description="Settings, libraries and help." />
      <nav aria-label="Settings">
        <ul className="divide-y divide-border overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10 lg:max-w-2xl">
          {LINKS.map(({ href, label, description, icon: Icon }) => (
            <li key={href}>
              <Link
                href={href}
                className="flex min-h-16 items-center gap-4 px-4 py-3 hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
              >
                <span className="relative shrink-0">
                  <Icon className="size-5 text-primary" aria-hidden />
                  {href === "/settings/usage" && (
                    <Suspense fallback={null}>
                      <UsageDot />
                    </Suspense>
                  )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-medium">{label}</span>
                  <span className="truncate text-sm text-muted-foreground">{description}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <form action={signOut}>
        <Button type="submit" variant="outline" className="h-11 px-4">
          <LogOut aria-hidden /> Sign out
        </Button>
      </form>
    </>
  );
}
