import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { CalendarClock, CalendarDays, CalendarX } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { DayEditForm } from "@/components/history/day-edit-form";
import { BackToHistory, DayViewSections } from "@/components/history/day-view";
import { TagInput } from "@/components/tags/tag-input";
import { DayHeader, formatShortDateWithYear } from "@/components/today/day-header";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getUserContext } from "@/lib/services/context";
import { getDayDetail } from "@/lib/services/history";
import { listTags } from "@/lib/services/tags";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Day" };

export default function DayPage({ params, searchParams }: PageProps<"/day/[date]">) {
  return (
    <Suspense fallback={<DaySkeleton />}>
      <DayView params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const editClass = cn(buttonVariants({ variant: "outline" }), "h-11 px-4");

async function DayView({
  params,
  searchParams,
}: {
  params: PageProps<"/day/[date]">["params"];
  searchParams: PageProps<"/day/[date]">["searchParams"];
}) {
  const [{ date }, query] = await Promise.all([params, searchParams]);
  const editing = query.edit === "1";
  const ctx = await getUserContext();
  const detail = await getDayDetail(ctx, date);

  if (detail.kind === "invalid") {
    return (
      <>
        <BackToHistory date={detail.today} />
        <Title eyebrow="Day view" title="Unknown date" />
        <EmptyState
          icon={CalendarX}
          title="That isn't a date"
          description="Pick a day from the History calendar."
          action={{ href: "/history", label: "Open History" }}
        />
      </>
    );
  }

  if (detail.kind === "future") {
    return (
      <>
        <BackToHistory date={detail.today} />
        <Title eyebrow="Day view" title={formatShortDateWithYear(date)} />
        <EmptyState
          icon={CalendarClock}
          title="This day hasn't happened yet"
          description="Plan tomorrow from the Plan tab; other future days open once they start."
          action={{ href: "/plan", label: "Plan tomorrow" }}
        />
      </>
    );
  }

  if (detail.kind === "empty") {
    if (editing && !detail.isToday) {
      return (
        <>
          <BackToHistory date={date} />
          <Title eyebrow="Edit day" title={formatShortDateWithYear(date)} />
          <DayEditForm date={date} initial={blankEdit} />
        </>
      );
    }
    return (
      <>
        <BackToHistory date={date} />
        <Title eyebrow="Day view" title={formatShortDateWithYear(date)} />
        <EmptyState
          icon={CalendarDays}
          title="Nothing logged on this day"
          description={
            detail.isToday
              ? "Start logging from Today."
              : "Add how you felt, slept and what you reflected on, if you remember."
          }
          action={
            detail.isToday ? { href: "/", label: "Open Today" } : { href: `/day/${date}?edit=1`, label: "Add details" }
          }
        />
      </>
    );
  }

  if (editing && !detail.isToday) {
    return (
      <>
        <BackToHistory date={date} />
        <Title eyebrow="Edit day" title={formatShortDateWithYear(date)} />
        <DayEditForm
          date={date}
          initial={{
            mood: detail.day.mood,
            energy: detail.day.energy,
            reflection_well: detail.day.reflection_well,
            reflection_bad: detail.day.reflection_bad,
            reflection_change: detail.day.reflection_change,
            verdict_worked: detail.day.verdict_worked,
            verdict_didnt: detail.day.verdict_didnt,
            metrics: detail.metrics
              ? {
                  weight_kg: detail.metrics.weight_kg === null ? null : Number(detail.metrics.weight_kg),
                  sleep_hours: detail.metrics.sleep_hours === null ? null : Number(detail.metrics.sleep_hours),
                  sleep_quality: detail.metrics.sleep_quality,
                  steps: detail.metrics.steps,
                }
              : null,
          }}
        />
        <section aria-label="Day tags" className="max-w-2xl">
          <TagInput entityType="day" entityId={detail.day.id} tags={detail.tags} allTags={await listTags(ctx)} />
        </section>
      </>
    );
  }

  return (
    <>
      <BackToHistory date={date} />
      <DayHeader
        day={detail.day}
        today={detail.today}
        date={date}
        title={detail.isToday ? undefined : formatShortDateWithYear(date)}
        label={detail.isToday ? "Today" : "Day view"}
        actions={
          <Link href={detail.isToday ? "/" : `/day/${date}?edit=1`} className={editClass}>
            Edit
          </Link>
        }
      />
      <DayViewSections detail={detail} />
    </>
  );
}

const blankEdit = {
  mood: null,
  energy: null,
  reflection_well: null,
  reflection_bad: null,
  reflection_change: null,
  metrics: null,
};

function Title({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <header>
      <p className="text-sm text-muted-foreground">{eyebrow}</p>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
    </header>
  );
}

function DaySkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading day">
      <div className="flex items-center justify-between">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-7 w-56" />
        </div>
        <Skeleton className="size-14 rounded-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Skeleton className="h-48 rounded-xl" />
        <Skeleton className="h-48 rounded-xl" />
        <Skeleton className="h-48 rounded-xl" />
      </div>
    </div>
  );
}
