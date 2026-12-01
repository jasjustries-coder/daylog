import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Images } from "lucide-react";
import { HistoryFilterForm } from "@/components/history/history-filters";
import { MonthCalendar } from "@/components/history/month-calendar";
import { FilteredDays, SearchResults } from "@/components/history/search-results";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { todayFor } from "@/lib/day";
import { isIsoMonth, monthOf, monthRange } from "@/lib/history";
import { filtersToParams, hasDayFilters, parseHistoryFilters } from "@/lib/history-filters";
import { getUserContext } from "@/lib/services/context";
import { getMonthSummaries } from "@/lib/services/history";
import { getProfile } from "@/lib/services/profile";
import { filterDays, search } from "@/lib/services/search";
import { listTags } from "@/lib/services/tags";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "History" };

export default function HistoryPage({ searchParams }: PageProps<"/history">) {
  return (
    <>
      <PageHeader
        title="History"
        description="Every day, coloured by its score. Tap a date to see it."
        actions={
          <Link href="/history/photos" className={cn(buttonVariants({ variant: "outline" }), "h-11 shrink-0 px-3")}>
            <Images aria-hidden /> Photos
          </Link>
        }
      />
      <Suspense fallback={<CalendarSkeleton />}>
        <HistoryContent searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function HistoryContent({ searchParams }: { searchParams: PageProps<"/history">["searchParams"] }) {
  const params = await searchParams;
  const ctx = await getUserContext();
  const profile = await getProfile(ctx);
  const today = todayFor(profile);
  const current = monthOf(today);
  const raw = Array.isArray(params.month) ? params.month[0] : params.month;
  // Unknown or future months fall back to the current month.
  const requested = typeof raw === "string" && isIsoMonth(raw) ? raw : current;
  const month = requested > current ? current : requested;

  const filters = parseHistoryFilters(params);
  const dayFilters = hasDayFilters(filters);
  const { from, to } = monthRange(month);
  // Calendar highlighting uses the filters inside the shown month.
  const monthFilter = {
    ...filters,
    from: filters.from && filters.from > from ? filters.from : from,
    to: filters.to && filters.to < to ? filters.to : to,
  };

  const [days, tags, monthMatches, searchResult, matchingDays] = await Promise.all([
    getMonthSummaries(ctx, month),
    listTags(ctx),
    dayFilters ? filterDays(ctx, monthFilter) : Promise.resolve(null),
    filters.q ? search(ctx, { q: filters.q, filters }) : Promise.resolve(null),
    dayFilters && !filters.q ? filterDays(ctx, filters) : Promise.resolve(null),
  ]);
  const query = filtersToParams(filters).toString();

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
        <HistoryFilterForm filters={filters} tags={tags} month={month} today={today} />
      </div>
      <div className={cn("min-w-0", !searchResult && !matchingDays && "lg:col-span-2")}>
        <MonthCalendar
          month={month}
          today={today}
          days={days}
          matches={monthMatches ? new Set(monthMatches.map((d) => d.date)) : null}
          query={query}
        />
      </div>
      {(searchResult || matchingDays) && (
        <div className="min-w-0">
          {searchResult && filters.q ? (
            searchResult.ok ? (
              <SearchResults q={filters.q} result={searchResult.data} />
            ) : (
              <p role="alert" className="text-sm text-destructive">
                {searchResult.error}
              </p>
            )
          ) : null}
          {matchingDays && <FilteredDays days={matchingDays} />}
        </div>
      )}
    </div>
  );
}

function CalendarSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading calendar">
      <Skeleton className="h-11 w-full rounded-lg" />
      <Skeleton className="mx-auto h-7 w-40" />
      <Skeleton className="aspect-[7/6] w-full rounded-xl sm:aspect-[7/4]" />
    </div>
  );
}
