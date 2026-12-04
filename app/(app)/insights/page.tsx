import type { Metadata } from "next";
import { Suspense } from "react";
import { ChartLine } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { ChartsSkeleton, LazyInsightsCharts, LazySpendCharts } from "@/components/insights/lazy-charts";
import { PrTimeline, SkipsPanel, WhatWorksPanel } from "@/components/insights/panels";
import { RangePicker } from "@/components/insights/range-picker";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { todayFor } from "@/lib/day";
import { longDate, resolveRange } from "@/lib/insights";
import { getUserContext } from "@/lib/services/context";
import { getInsights } from "@/lib/services/insights";
import { getProfile } from "@/lib/services/profile";
import { getSpendInsights } from "@/lib/services/spend-insights";

export const metadata: Metadata = { title: "Insights" };

/** Days with any data before trends are worth drawing. */
const MIN_LOGGED_DAYS = 3;

export default function InsightsPage({ searchParams }: PageProps<"/insights">) {
  return (
    <>
      <PageHeader title="Insights" description="Trends and what tends to go with your better days." />
      <Suspense fallback={<InsightsSkeleton />}>
        <InsightsBody searchParams={searchParams} />
      </Suspense>
    </>
  );
}

// Three round trips: the profile (for today's date), then get_insights and get_spend_insights in parallel.
async function InsightsBody({ searchParams }: { searchParams: PageProps<"/insights">["searchParams"] }) {
  const params = await searchParams;
  const ctx = await getUserContext();
  const profile = await getProfile(ctx);
  const today = todayFor(profile);
  const range = resolveRange(params, today);
  const [insights, spending] = await Promise.all([
    getInsights(ctx, { from: range.from, to: range.to }),
    getSpendInsights(ctx, { from: range.from, to: range.to }),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <RangePicker key={`${range.kind}-${range.from}-${range.to}`} range={range} today={today} />
      <p className="text-sm text-muted-foreground" data-testid="range-label">
        {longDate(range.from)} – {longDate(range.to)} · {insights.loggedDays} logged{" "}
        {insights.loggedDays === 1 ? "day" : "days"}
      </p>

      {insights.loggedDays < MIN_LOGGED_DAYS ? (
        <EmptyState
          icon={ChartLine}
          title="Log a few days to see trends"
          description="Score, food, gym and body charts appear once this range has at least three logged days. Try a longer range, or start with Today."
          action={{ href: "/", label: "Go to Today" }}
        />
      ) : (
        <>
          <LazyInsightsCharts
            data={{
              days: insights.days,
              targets: insights.targets,
              averages: insights.averages,
              hoursByCategory: insights.hoursByCategory,
              gym: insights.gym,
              volumeByMuscleGroup: insights.volumeByMuscleGroup,
              sleepVsMood: insights.sleepVsMood,
            }}
          />
          <div className="grid gap-4 lg:grid-cols-2">
            <WhatWorksPanel factors={insights.whatWorks} />
            <PrTimeline prs={insights.prs} />
            <SkipsPanel skippedTasks={insights.skippedTasks} skipReasons={insights.skipReasons} />
          </div>
        </>
      )}

      <section aria-labelledby="spending-title" className="flex flex-col gap-3">
        <h2 id="spending-title" className="text-lg font-semibold">
          Spending
        </h2>
        <LazySpendCharts data={spending} />
      </section>
    </div>
  );
}

function InsightsSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading insights">
      <Skeleton className="h-11 w-full rounded-xl" />
      <Skeleton className="h-4 w-56" />
      <ChartsSkeleton />
    </div>
  );
}
