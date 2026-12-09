import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDelta, MIN_FACTOR_DAYS, shortDate, type FactorStat } from "@/lib/insights";
import type { Insights } from "@/lib/services/insights";
import { cn } from "@/lib/utils";

/** Server-rendered Insights lists: What works (FR-ANL-4), PR timeline (FR-ANL-3), skips (FR-ANL-5). */

function Section({
  id,
  title,
  description,
  children,
  className,
}: {
  id: string;
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Card role="region" aria-labelledby={`${id}-title`} className={className}>
      <CardHeader>
        <CardTitle className="font-semibold">
          <h2 id={`${id}-title`}>{title}</h2>
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function Muted({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg bg-muted/50 px-4 py-6 text-center text-sm text-muted-foreground">{children}</p>;
}

function deltaTone(a: number | null, b: number | null) {
  if (a === null || b === null || a === b) return "text-muted-foreground";
  return a > b ? "text-primary" : "text-destructive";
}

function FactorRow({ f }: { f: FactorStat }) {
  return (
    <li className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0" data-factor={f.key}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 truncate font-medium">
          {f.kind === "tag" ? `#${f.label}` : f.label}
          {f.kind === "tracker" && <span className="ml-1 text-xs font-normal text-muted-foreground">tracker</span>}
        </p>
        <p className="shrink-0 text-xs text-muted-foreground">
          {f.withDays} days with · {f.withoutDays} without
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-lg bg-muted/50 px-3 py-2">
          <dt className="text-xs text-muted-foreground">Day score</dt>
          <dd className="tabular-nums">
            {f.scoreWith ?? "–"} vs {f.scoreWithout ?? "–"}{" "}
            <span className={cn("font-semibold", deltaTone(f.scoreWith, f.scoreWithout))}>
              {formatDelta(f.scoreWith, f.scoreWithout)}
            </span>
          </dd>
        </div>
        <div className="rounded-lg bg-muted/50 px-3 py-2">
          <dt className="text-xs text-muted-foreground">Mood</dt>
          <dd className="tabular-nums">
            {f.moodWith?.toFixed(1) ?? "–"} vs {f.moodWithout?.toFixed(1) ?? "–"}{" "}
            <span className={cn("font-semibold", deltaTone(f.moodWith, f.moodWithout))}>
              {formatDelta(f.moodWith, f.moodWithout, 1)}
            </span>
          </dd>
        </div>
      </dl>
    </li>
  );
}

export function WhatWorksPanel({ factors }: { factors: FactorStat[] }) {
  return (
    <Section
      id="what-works"
      title="What works"
      className="lg:col-span-2"
      description={
        <>
          Average day score and mood on days with each factor vs days without.{" "}
          <strong className="font-medium text-foreground">Correlation, not cause.</strong>
        </>
      }
    >
      {factors.length === 0 ? (
        <Muted>
          Not enough days yet. A factor shows up once it has at least {MIN_FACTOR_DAYS} days with it and{" "}
          {MIN_FACTOR_DAYS} without — try a longer range or keep logging mood and sleep.
        </Muted>
      ) : (
        <ul className="divide-y">
          {factors.map((f) => (
            <FactorRow key={f.key} f={f} />
          ))}
        </ul>
      )}
    </Section>
  );
}

export function PrTimeline({ prs }: { prs: Insights["prs"] }) {
  return (
    <Section id="prs" title="Personal records" description="Heaviest weight and estimated 1RM (Epley)">
      {prs.length === 0 ? (
        <Muted>No new records in this range. Beat a previous best weight or reps to set one.</Muted>
      ) : (
        <ol className="flex max-h-80 flex-col gap-2 overflow-y-auto">
          {prs.map((p) => (
            <li
              key={`${p.date}-${p.exercise}`}
              className="flex items-center justify-between gap-3 rounded-lg bg-muted/50 px-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate font-medium">{p.exercise}</p>
                <p className="text-xs text-muted-foreground">
                  <time dateTime={p.date}>{shortDate(p.date)}</time> · {p.weightKg} kg × {p.reps}
                </p>
              </div>
              <div className="shrink-0 text-right text-xs">
                <p className="font-semibold tabular-nums">1RM {p.e1rmKg} kg</p>
                <p className="text-muted-foreground">
                  {[p.weightPr && "Weight PR", p.e1rmPr && "1RM PR"].filter(Boolean).join(" · ")}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}

function CountList({ rows, empty }: { rows: { label: string; count: number }[]; empty: string }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ol className="flex flex-col gap-1.5">
      {rows.map((r) => (
        <li key={r.label} className="flex items-center justify-between gap-3 text-sm">
          <span className="min-w-0 truncate">{r.label}</span>
          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums">{r.count}×</span>
        </li>
      ))}
    </ol>
  );
}

export function SkipsPanel({
  skippedTasks,
  skipReasons,
}: {
  skippedTasks: Insights["skippedTasks"];
  skipReasons: Insights["skipReasons"];
}) {
  return (
    <Section id="skips" title="Most skipped" description="Tasks you skip most, and why">
      {skippedTasks.length === 0 ? (
        <Muted>Nothing skipped in this range.</Muted>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-medium text-muted-foreground uppercase">Tasks</h3>
            <CountList rows={skippedTasks.map((t) => ({ label: t.title, count: t.count }))} empty="" />
          </div>
          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-medium text-muted-foreground uppercase">Reasons</h3>
            <CountList
              rows={skipReasons.map((r) => ({ label: r.reason, count: r.count }))}
              empty="No reasons given yet."
            />
          </div>
        </div>
      )}
    </Section>
  );
}
