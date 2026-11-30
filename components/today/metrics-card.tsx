import { getUserContext } from "@/lib/services/context";
import { getDayMetrics, type DayMetrics } from "@/lib/services/metrics";
import { MetricsSheet } from "./metrics-sheet";
import { Section } from "./section";
import type { TodaySectionProps } from "./types";

function stat(value: number | null, unit: string, digits = 1) {
  if (value === null) return "–";
  const n = Number(value);
  return `${Number.isInteger(n) ? n : n.toFixed(digits)}${unit}`;
}

export function MetricsSummary({ metrics }: { metrics: DayMetrics | null }) {
  const items = [
    { label: "Weight", value: stat(metrics?.weight_kg ?? null, " kg") },
    { label: "Sleep", value: stat(metrics?.sleep_hours ?? null, " h") },
    { label: "Quality", value: metrics?.sleep_quality ? `${metrics.sleep_quality}/5` : "–" },
    { label: "Steps", value: metrics?.steps === null || !metrics ? "–" : metrics.steps.toLocaleString("en-IN") },
  ];
  return (
    <dl className="grid grid-cols-4 gap-2">
      {items.map((i) => (
        <div key={i.label} className="min-w-0">
          <dt className="truncate text-xs text-muted-foreground">{i.label}</dt>
          <dd className="truncate text-base font-semibold tabular-nums">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Body metrics on Today (FR-HAB-1): compact row plus a bottom-sheet form (also opened by quick-add "Metric"). */
export async function MetricsCard({ day }: TodaySectionProps) {
  const ctx = await getUserContext();
  const metrics = await getDayMetrics(ctx, day.id);
  return (
    <Section title="Body" id="metrics" action={<MetricsSheet dayId={day.id} metrics={metrics} />}>
      <MetricsSummary metrics={metrics} />
    </Section>
  );
}
