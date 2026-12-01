"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";
import type { ChartData } from "./insights-charts";

/** Recharts is fetched only when Insights renders (PRD §7: charts loaded only on Insights). */
const InsightsCharts = dynamic(() => import("./insights-charts"), {
  ssr: false,
  loading: () => <ChartsSkeleton />,
});

export function LazyInsightsCharts({ data }: { data: ChartData }) {
  return <InsightsCharts data={data} />;
}

export function ChartsSkeleton() {
  return (
    <div className="grid gap-4 lg:grid-cols-2" aria-busy="true" aria-label="Loading charts">
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-72 w-full rounded-xl" />
      ))}
    </div>
  );
}
