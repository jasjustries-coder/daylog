import { ScoreRing } from "./score-ring";
import type { TodaySectionProps } from "./types";

const STATUS_LABEL = { planned: "Planned", in_progress: "In progress", closed: "Closed" } as const;

export function formatLongDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

/** Date header with the score ring (PRD §6 Today). */
export function DayHeader({ day, today }: Pick<TodaySectionProps, "day" | "today">) {
  const status = STATUS_LABEL[day.status as keyof typeof STATUS_LABEL] ?? day.status;
  return (
    <header className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="text-sm text-muted-foreground">Today · {status}</p>
        <h1 className="truncate text-2xl font-semibold tracking-tight">{formatLongDate(today)}</h1>
      </div>
      <ScoreRing score={day.score} />
    </header>
  );
}
