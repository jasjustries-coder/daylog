import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { CarryOver } from "@/components/plan/carry-over";
import { TomorrowPlan } from "@/components/plan/tomorrow-plan";
import { formatLongDate } from "@/components/today/day-header";
import { Section } from "@/components/today/section";
import { Skeleton } from "@/components/ui/skeleton";
import { addDays, todayFor } from "@/lib/day";
import { getUserContext } from "@/lib/services/context";
import { ensureDay, getDay } from "@/lib/services/days";
import { categories } from "@/lib/services/libraries";
import { getProfile } from "@/lib/services/profile";
import { listTasks } from "@/lib/services/tasks";
import { carryOverCandidates } from "@/lib/tasks";

export const metadata: Metadata = { title: "Plan tomorrow" };

export default function PlanPage() {
  return (
    <>
      <PageHeader title="Plan tomorrow" description="Carry over what is left and add tomorrow’s tasks." />
      <Suspense fallback={<PlanSkeleton />}>
        <Plan />
      </Suspense>
    </>
  );
}

/** Plan tomorrow (FR-PLAN-1/2): carry-over from today, then tomorrow's list. */
async function Plan() {
  const ctx = await getUserContext();
  const profile = await getProfile(ctx);
  const today = todayFor(profile);
  const tomorrow = addDays(today, 1);
  const [todayDay, tomorrowDay, cats] = await Promise.all([
    getDay(ctx, today),
    ensureDay(ctx, tomorrow),
    categories.list(ctx),
  ]);
  const [todayTasks, tomorrowTasks] = await Promise.all([
    todayDay ? listTasks(ctx, todayDay.id) : Promise.resolve([]),
    listTasks(ctx, tomorrowDay.id),
  ]);
  const candidates = carryOverCandidates(todayTasks, tomorrowTasks);
  const categoryOptions = cats.map((c) => ({ id: c.id, name: c.name, color: c.color }));

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      <Section title="Carry over from today" id="carry-over">
        <CarryOver
          candidates={candidates.map((t) => ({
            id: t.id,
            title: t.title,
            status: t.status,
            planned_start: t.planned_start,
            carry_count: t.carry_count,
          }))}
        />
      </Section>
      <Section title={`Tomorrow · ${formatLongDate(tomorrow)}`} id="tomorrow">
        <TomorrowPlan tasks={tomorrowTasks} categories={categoryOptions} />
      </Section>
    </div>
  );
}

function PlanSkeleton() {
  return (
    <div className="grid gap-4 lg:grid-cols-2" aria-busy="true" aria-label="Loading plan">
      <Skeleton className="h-40 rounded-xl" />
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}
