import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { formatLongDate } from "@/components/today/day-header";
import { addMonths, buildMonthGrid, formatMonth, scoreBucket, WEEKDAY_LABELS, type ScoreBucket } from "@/lib/history";
import type { MonthDay } from "@/lib/services/history";
import { cn } from "@/lib/utils";

/** Five steps of the accent colour; step 0 (no day or no score) stays neutral. */
export const BUCKET_CLASS: Record<ScoreBucket, string> = {
  0: "bg-muted/50 text-muted-foreground",
  1: "bg-primary/15 text-foreground",
  2: "bg-primary/30 text-foreground",
  3: "bg-primary/50 text-foreground",
  4: "bg-primary/75 text-primary-foreground",
  5: "bg-primary text-primary-foreground",
};

/**
 * Month heat-map (FR-HIST-1): Monday-first weeks, today ringed, past dates open the Day view. With History
 * filters (FR-HIST-4), `matches` holds the dates that pass: they get a dot and the rest fade. `query` keeps the
 * filters in the month navigation links.
 */
export function MonthCalendar({
  month,
  today,
  days,
  matches = null,
  query = "",
}: {
  month: string;
  today: string;
  days: MonthDay[];
  matches?: Set<string> | null;
  query?: string;
}) {
  const navLink = (m: string) => `/history?${query ? `${query}&` : ""}month=${m}`;
  const byDate = new Map(days.map((d) => [d.date, d]));
  const weeks = buildMonthGrid(month);
  const currentMonth = today.slice(0, 7);
  const prev = addMonths(month, -1);
  const next = addMonths(month, 1);
  const canGoNext = next <= currentMonth;
  const scored = days.filter((d) => d.score !== null);
  const average = scored.length ? Math.round(scored.reduce((s, d) => s + (d.score ?? 0), 0) / scored.length) : null;

  return (
    <section aria-labelledby="month-title" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <Link
          href={navLink(prev)}
          aria-label="Previous month"
          className={cn(buttonVariants({ variant: "outline" }), "size-11")}
        >
          <ChevronLeft aria-hidden />
        </Link>
        <div className="min-w-0 text-center">
          <h2 id="month-title" className="truncate text-lg font-semibold" aria-live="polite">
            {formatMonth(month)}
          </h2>
          <p className="text-xs text-muted-foreground">
            {average === null
              ? "No scored days"
              : `Average score ${average} · ${scored.length} ${scored.length === 1 ? "day" : "days"}`}
          </p>
        </div>
        {canGoNext ? (
          <Link
            href={navLink(next)}
            aria-label="Next month"
            className={cn(buttonVariants({ variant: "outline" }), "size-11")}
          >
            <ChevronRight aria-hidden />
          </Link>
        ) : (
          <span
            aria-disabled="true"
            aria-label="Next month"
            role="link"
            className={cn(buttonVariants({ variant: "outline" }), "pointer-events-none size-11 opacity-40")}
          >
            <ChevronRight aria-hidden />
          </span>
        )}
      </div>

      <div role="table" aria-labelledby="month-title" className="flex flex-col gap-0.5 sm:gap-1.5">
        <div role="row" className="grid grid-cols-7 gap-0.5 sm:gap-1.5">
          {WEEKDAY_LABELS.map((d) => (
            <div key={d} role="columnheader" className="py-1 text-center text-xs font-medium text-muted-foreground">
              <abbr title={d} className="no-underline">
                {d.slice(0, 2)}
              </abbr>
            </div>
          ))}
        </div>
        {weeks.map((week) => (
          <div key={week[0]!.date} role="row" className="grid grid-cols-7 gap-0.5 sm:gap-1.5">
            {week.map((cell) => {
              const dayNo = Number(cell.date.slice(8));
              if (!cell.inMonth) {
                return <div key={cell.date} role="cell" aria-hidden className="min-h-11" />;
              }
              const info = byDate.get(cell.date);
              const bucket = scoreBucket(info?.score);
              const isToday = cell.date === today;
              const isFuture = cell.date > today;
              const matched = matches?.has(cell.date) ?? false;
              const label = `${formatLongDate(cell.date)}, ${
                info?.score === null || info?.score === undefined ? "no score" : `score ${info.score}`
              }${isToday ? ", today" : ""}${matches ? (matched ? ", matches filters" : "") : ""}`;
              const base = cn(
                "relative flex aspect-square min-h-11 w-full flex-col items-center justify-center rounded-lg text-sm font-medium tabular-nums sm:aspect-[4/3]",
                BUCKET_CLASS[bucket],
                isToday && "ring-2 ring-foreground ring-offset-1 ring-offset-background",
                matches && !matched && "opacity-30",
              );
              return (
                <div
                  key={cell.date}
                  role="cell"
                  data-date={cell.date}
                  data-bucket={bucket}
                  data-match={matches ? String(matched) : undefined}
                >
                  {isFuture ? (
                    <span className={cn(base, "bg-transparent font-normal text-muted-foreground")} aria-label={label}>
                      {dayNo}
                    </span>
                  ) : (
                    <Link
                      href={`/day/${cell.date}`}
                      aria-label={label}
                      aria-current={isToday ? "date" : undefined}
                      className={cn(
                        base,
                        "transition-opacity hover:opacity-85 focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:outline-none",
                      )}
                    >
                      {dayNo}
                      {matched && (
                        <span
                          className="absolute top-1 right-1 size-1.5 rounded-full bg-foreground ring-1 ring-background"
                          aria-hidden
                        />
                      )}
                      {info?.score !== null && info?.score !== undefined && (
                        <span className="hidden text-[11px] font-normal opacity-80 sm:block" aria-hidden>
                          {info.score}
                        </span>
                      )}
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <Legend />

      {matches && (
        <p className="text-center text-xs text-muted-foreground">
          {matches.size === 0
            ? "No day this month matches the filters."
            : `${matches.size} ${matches.size === 1 ? "day matches" : "days match"} the filters this month (dotted).`}
        </p>
      )}

      {month !== currentMonth && (
        <Link
          href={navLink(currentMonth)}
          className={cn(buttonVariants({ variant: "ghost" }), "h-11 self-center px-4")}
        >
          Back to this month
        </Link>
      )}
    </section>
  );
}

function Legend() {
  const steps: ScoreBucket[] = [1, 2, 3, 4, 5];
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
      <span className="flex items-center gap-1.5">
        <span className={cn("size-4 rounded", BUCKET_CLASS[0])} aria-hidden /> No data
      </span>
      <span className="flex items-center gap-1.5">
        0
        <span className="flex gap-0.5" aria-hidden>
          {steps.map((s) => (
            <span key={s} className={cn("size-4 rounded", BUCKET_CLASS[s])} />
          ))}
        </span>
        100
        <span className="sr-only">Darker means a higher day score.</span>
      </span>
    </div>
  );
}
