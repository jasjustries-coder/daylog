import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { CarryOver } from "@/components/plan/carry-over";
import { MealPlan } from "@/components/plan/meal-plan";
import { PlanTimeline } from "@/components/plan/timeline";
import { TomorrowPlan } from "@/components/plan/tomorrow-plan";
import { WorkoutPlan } from "@/components/plan/workout-plan";
import { formatLongDate } from "@/components/today/day-header";
import { Section } from "@/components/today/section";
import { Skeleton } from "@/components/ui/skeleton";
import { addDays, todayFor } from "@/lib/day";
import { getUserContext } from "@/lib/services/context";
import { ensureDay, getDay } from "@/lib/services/days";
import { categories, foods } from "@/lib/services/libraries";
import { listPlannedMeals, listPlannedWorkouts, listWorkoutTemplates } from "@/lib/services/planning";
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

/**
 * Plan tomorrow: carry-over (FR-PLAN-2), tomorrow's list (FR-PLAN-1), time blocks (FR-PLAN-5), workout
 * (FR-PLAN-3) and meals (FR-PLAN-4). Phones stack the sections; desktop puts the timeline beside the lists.
 */
async function Plan() {
  const ctx = await getUserContext();
  const profile = await getProfile(ctx);
  const today = todayFor(profile);
  const tomorrow = addDays(today, 1);
  const [todayDay, tomorrowDay, cats, templates, foodList] = await Promise.all([
    getDay(ctx, today),
    ensureDay(ctx, tomorrow),
    categories.list(ctx),
    listWorkoutTemplates(ctx),
    foods.list(ctx),
  ]);
  const [todayTasks, tomorrowTasks, plannedWorkouts, plannedMeals] = await Promise.all([
    todayDay ? listTasks(ctx, todayDay.id) : Promise.resolve([]),
    listTasks(ctx, tomorrowDay.id),
    listPlannedWorkouts(ctx, tomorrowDay.id),
    listPlannedMeals(ctx, tomorrowDay.id),
  ]);
  const candidates = carryOverCandidates(todayTasks, tomorrowTasks);
  const categoryOptions = cats.map((c) => ({ id: c.id, name: c.name, color: c.color }));
  const planned = plannedWorkouts[0];
  const workoutChoice = planned?.templateId
    ? ({ kind: "template", templateId: planned.templateId } as const)
    : tomorrowDay.gym_status === "rest_day"
      ? ({ kind: "rest" } as const)
      : ({ kind: "none" } as const);

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      {/* Phones: carry-over, tomorrow, timeline, workout, meals. Desktop: lists left, timeline right. */}
      <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-4">
        <Section title="Carry over from today" id="carry-over" className="order-1">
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
        <Section title={`Tomorrow · ${formatLongDate(tomorrow)}`} id="tomorrow" className="order-2">
          <TomorrowPlan tasks={tomorrowTasks} categories={categoryOptions} />
        </Section>
        <Section title="Workout" id="plan-workout" className="order-4">
          <WorkoutPlan dayId={tomorrowDay.id} templates={templates} current={workoutChoice} />
        </Section>
        <Section title="Meals" id="plan-meals" className="order-5">
          <MealPlan
            dayId={tomorrowDay.id}
            meals={plannedMeals}
            foods={foodList.map((f) => ({
              id: f.id,
              name: f.name,
              kcal: Number(f.kcal),
              protein_g: Number(f.protein_g),
              serving_desc: f.serving_desc,
            }))}
            targets={{ kcal: profile.kcal_target, protein: profile.protein_target_g }}
          />
        </Section>
      </div>
      <Section title="Timeline" id="plan-timeline" className="order-3 min-w-0">
        <PlanTimeline tasks={tomorrowTasks} categories={categoryOptions} />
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
