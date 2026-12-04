import { Suspense } from "react";
import { QuickAddSheet } from "@/components/quick-add/quick-add-sheet";
import { SpentTodayCard } from "@/components/spend/spent-today-card";
import { CloseDay } from "@/components/today/close-day";
import { DayHeader } from "@/components/today/day-header";
import { DayPhotosCard } from "@/components/today/day-photos-card";
import { GymCard } from "@/components/today/gym-card";
import { HabitsRow } from "@/components/today/habits-row";
import { MealsStrip } from "@/components/today/meals-strip";
import { MetricsCard } from "@/components/today/metrics-card";
import { MoodEnergy } from "@/components/today/mood-energy";
import { TaskList } from "@/components/today/task-list";
import { TrackersCard } from "@/components/today/trackers-card";
import type { TodaySectionProps } from "@/components/today/types";
import { Skeleton } from "@/components/ui/skeleton";
import { getUserContext } from "@/lib/services/context";
import { getDailySummary, getOrCreateToday } from "@/lib/services/days";

export default function TodayPage() {
  return (
    <>
      <Suspense fallback={<TodaySkeleton />}>
        <Today />
      </Suspense>
      <QuickAddSheet />
    </>
  );
}

async function Today() {
  const ctx = await getUserContext();
  const { day, today, profile } = await getOrCreateToday(ctx);
  const summary = await getDailySummary(ctx, day.id);
  const props: TodaySectionProps = { day, today, summary, profile };
  return (
    <>
      <DayHeader day={day} today={today} />
      {/* Phone: one column. Tablet: tasks beside gym + food. Desktop: three columns. */}
      <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="flex flex-col gap-4">
          <TaskList {...props} />
        </div>
        <div className="flex flex-col gap-4">
          <GymCard {...props} />
          <MealsStrip {...props} />
          <DayPhotosCard {...props} />
          <SpentTodayCard {...props} />
        </div>
        <div className="flex flex-col gap-4 sm:col-span-2 lg:col-span-1">
          <HabitsRow {...props} />
          <TrackersCard {...props} />
          <MetricsCard {...props} />
          <MoodEnergy {...props} />
          <CloseDay {...props} />
        </div>
      </div>
    </>
  );
}

function TodaySkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading today">
      <div className="flex items-center justify-between">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-7 w-56" />
        </div>
        <Skeleton className="size-14 rounded-full" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Skeleton className="h-48 rounded-xl" />
        <Skeleton className="h-48 rounded-xl" />
        <Skeleton className="h-48 rounded-xl" />
      </div>
    </div>
  );
}
