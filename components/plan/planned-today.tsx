import { CalendarCheck } from "lucide-react";
import { MEAL_TYPE_LABEL } from "@/lib/meals";
import { plannedMealTotals } from "@/lib/planning";
import { getUserContext } from "@/lib/services/context";
import { listPlannedMeals, listPlannedWorkouts } from "@/lib/services/planning";
import { WORKOUT_TYPE_LABEL } from "@/lib/workouts";
import { StartPlannedWorkout } from "./start-planned-workout";

/** Today's planned workout with a Start button (FR-PLAN-3). Renders nothing when none is planned. */
export async function PlannedWorkoutToday({ dayId }: { dayId: string }) {
  const ctx = await getUserContext();
  const planned = await listPlannedWorkouts(ctx, dayId);
  if (planned.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1" aria-label="Planned workout">
      {planned.map((w) => (
        <li
          key={w.id}
          className="flex min-h-11 min-w-0 items-center gap-2 rounded-lg bg-muted/50 py-1 pr-1 pl-3"
          data-planned-workout={w.id}
        >
          <CalendarCheck className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-medium">{w.name}</span>
            <span className="text-xs text-muted-foreground">Planned · {WORKOUT_TYPE_LABEL[w.type] ?? w.type}</span>
          </span>
          <StartPlannedWorkout id={w.id} name={w.name} />
        </li>
      ))}
    </ul>
  );
}

/** Today's planned meals, read-only (FR-PLAN-4). They are a plan, not counted as eaten. */
export async function PlannedMealsToday({ dayId }: { dayId: string }) {
  const ctx = await getUserContext();
  const meals = await listPlannedMeals(ctx, dayId);
  if (meals.length === 0) return null;
  const totals = plannedMealTotals(
    meals.flatMap((m) => m.items),
    { kcal: null, protein: null },
  );
  return (
    <div className="flex flex-col gap-1 rounded-lg bg-muted/50 p-3 text-sm" aria-label="Planned meals" role="group">
      <p className="flex flex-wrap justify-between gap-x-2 font-medium">
        <span>Planned (not counted)</span>
        <span className="text-muted-foreground tabular-nums">
          {Math.round(totals.kcal)} kcal · {Math.round(totals.protein_g)} g protein
        </span>
      </p>
      <ul className="flex flex-col gap-0.5 text-muted-foreground">
        {meals.map((m) => (
          <li key={m.id} className="truncate">
            <span className="text-foreground">{MEAL_TYPE_LABEL[m.type]}:</span> {m.items.map((i) => i.name).join(", ")}
          </li>
        ))}
      </ul>
    </div>
  );
}
