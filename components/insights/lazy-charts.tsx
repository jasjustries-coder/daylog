"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";
import type { SpendInsights } from "@/lib/services/spend-insights";
import type { ChartData } from "./insights-charts";

/** Recharts is fetched only when Insights renders (PRD §7: charts loaded only on Insights). */
const InsightsCharts = dynamic(() => import("./insights-charts"), {
  ssr: false,
  loading: () => <ChartsSkeleton />,
});

const SpendCharts = dynamic(() => import("./spend-charts"), {
  ssr: false,
  loading: () => <ChartsSkeleton count={2} />,
});

export function LazyInsightsCharts({ data }: { data: ChartData }) {
  return <InsightsCharts data={data} />;
}

/** Spending charts (FR-SPEND-4), same lazy loading. */
export function LazySpendCharts({ data }: { data: SpendInsights }) {
  return <SpendCharts data={data} />;
}

export function ChartsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2" aria-busy="true" aria-label="Loading charts">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="h-72 w-full rounded-xl" />
      ))}
    </div>
  );
}
