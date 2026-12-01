/**
 * Planned workouts and meals (FR-PLAN-3/4). Pure. Planned rows never count as eaten or burned; these helpers
 * only total the plan for display.
 */

import type { WorkoutType } from "@/lib/calories";

type Num = number | string | null;

export type PlannedTotals = {
  kcal: number;
  protein_g: number;
  /** Target minus planned, or null without a target. Negative means over the target. */
  kcalLeft: number | null;
  proteinLeft: number | null;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

export function plannedMealTotals(
  items: readonly { kcal: Num; protein_g: Num }[],
  targets: { kcal: number | null; protein: number | null },
): PlannedTotals {
  const kcal = round1(items.reduce((s, i) => s + (Number(i.kcal) || 0), 0));
  const protein = round1(items.reduce((s, i) => s + (Number(i.protein_g) || 0), 0));
  return {
    kcal,
    protein_g: protein,
    kcalLeft: targets.kcal ? round1(targets.kcal - kcal) : null,
    proteinLeft: targets.protein ? round1(targets.protein - protein) : null,
  };
}

const TYPES: readonly WorkoutType[] = ["strength", "cardio", "sport", "mobility"];

/** Workout type for a template: the most common exercise type in it (ties keep this order), else strength. */
export function dominantWorkoutType(exerciseTypes: readonly string[]): WorkoutType {
  let best: WorkoutType = "strength";
  let bestCount = 0;
  for (const t of TYPES) {
    const count = exerciseTypes.filter((x) => x === t).length;
    if (count > bestCount) {
      best = t;
      bestCount = count;
    }
  }
  return best;
}
