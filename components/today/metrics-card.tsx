import { getUserContext } from "@/lib/services/context";
import { getDayMetrics } from "@/lib/services/metrics";
import { LiveMetricsSummary } from "./metrics-live";
import { MetricsSheet } from "./metrics-sheet";
import { Section } from "./section";
import type { TodaySectionProps } from "./types";

/** Body metrics on Today (FR-HAB-1): compact row plus a bottom-sheet form (also opened by quick-add "Metric"). */
export async function MetricsCard({ day }: TodaySectionProps) {
  const ctx = await getUserContext();
  const metrics = await getDayMetrics(ctx, day.id);
  return (
    <Section title="Body" id="metrics" action={<MetricsSheet dayId={day.id} metrics={metrics} />}>
      <LiveMetricsSummary dayId={day.id} metrics={metrics} />
    </Section>
  );
}
