import type { DayMetrics } from "@/lib/services/metrics";

function stat(value: number | null, unit: string) {
  if (value === null) return "–";
  return `${Number(Number(value).toFixed(2))}${unit}`;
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
