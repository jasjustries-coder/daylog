import type { Metadata } from "next";
import { Suspense } from "react";
import { MonthCalendar } from "@/components/history/month-calendar";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { todayFor } from "@/lib/day";
import { isIsoMonth, monthOf } from "@/lib/history";
import { getUserContext } from "@/lib/services/context";
import { getMonthSummaries } from "@/lib/services/history";
import { getProfile } from "@/lib/services/profile";

export const metadata: Metadata = { title: "History" };

export default function HistoryPage({ searchParams }: PageProps<"/history">) {
  return (
    <>
      <PageHeader title="History" description="Every day, coloured by its score. Tap a date to see it." />
      <Suspense fallback={<CalendarSkeleton />}>
        <Calendar searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Calendar({ searchParams }: { searchParams: PageProps<"/history">["searchParams"] }) {
  const { month: raw } = await searchParams;
  const ctx = await getUserContext();
  const profile = await getProfile(ctx);
  const today = todayFor(profile);
  const current = monthOf(today);
  // Unknown or future months fall back to the current month.
  const requested = typeof raw === "string" && isIsoMonth(raw) ? raw : current;
  const month = requested > current ? current : requested;
  const days = await getMonthSummaries(ctx, month);
  return <MonthCalendar month={month} today={today} days={days} />;
}

function CalendarSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading calendar">
      <Skeleton className="mx-auto h-7 w-40" />
      <Skeleton className="aspect-[7/6] w-full rounded-xl sm:aspect-[7/4]" />
    </div>
  );
}
