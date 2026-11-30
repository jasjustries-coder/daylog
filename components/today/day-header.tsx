import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { ScoreRing } from "./score-ring";
import type { TodaySectionProps } from "./types";

const STATUS_LABEL = { planned: "Planned", in_progress: "In progress", closed: "Closed" } as const;
const STATUS_VARIANT = { planned: "outline", in_progress: "default", closed: "secondary" } as const;

export function formatLongDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

export function DayStatusBadge({ status }: { status: string }) {
  const key = status as keyof typeof STATUS_LABEL;
  return (
    <Badge variant={STATUS_VARIANT[key] ?? "outline"} data-day-status={status}>
      {STATUS_LABEL[key] ?? status}
    </Badge>
  );
}

/**
 * Date header with status badge and score ring (PRD §6 Today, FR-DAY-3, FR-ANL-1).
 * Also used by the Day view with a different eyebrow label.
 */
export function DayHeader({
  day,
  today,
  label = "Today",
  date,
  actions,
}: Pick<TodaySectionProps, "day" | "today"> & { label?: string; date?: string; actions?: ReactNode }) {
  return (
    <header className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          {label} ·
          <DayStatusBadge status={day.status} />
        </p>
        <h1 className="truncate text-2xl font-semibold tracking-tight">{formatLongDate(date ?? today)}</h1>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {actions}
        <ScoreRing score={day.score} />
      </div>
    </header>
  );
}
