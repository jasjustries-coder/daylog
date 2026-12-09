/** Calorie helpers (FR-GYM-8, FR-ANL-1). Pure. Results are estimates and are labelled as such in the UI. */

export type WorkoutType = "strength" | "cardio" | "sport" | "mobility";
export const WORKOUT_TYPES = ["strength", "cardio", "sport", "mobility"] as const satisfies readonly WorkoutType[];

/** Default MET per workout type when no exercise MET was logged. */
export const MET_DEFAULTS: Record<WorkoutType, number> = {
  strength: 5.0,
  cardio: 7.0,
  sport: 7.0,
  mobility: 2.5,
};

/** kcal = MET × body weight (kg) × hours, rounded. Null when any input is missing or the span is not positive. */
export function estimateKcal(input: {
  met: number | null | undefined;
  weightKg: number | null | undefined;
  startedAt: Date | string | null | undefined;
  endedAt: Date | string | null | undefined;
}): number | null {
  const { met, weightKg, startedAt, endedAt } = input;
  if (!met || met <= 0 || !weightKg || weightKg <= 0 || !startedAt || !endedAt) return null;
  const ms = new Date(endedAt).getTime() - new Date(startedAt).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return Math.round(met * weightKg * (ms / 3_600_000));
}

/** Mean MET of the exercises logged in the session; falls back to the workout type default. */
export function metForWorkout(type: WorkoutType, exerciseMets: readonly number[]): number {
  const valid = exerciseMets.filter((m) => Number.isFinite(m) && m > 0);
  if (valid.length === 0) return MET_DEFAULTS[type];
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

/**
 * Calorie target adherence, 0–1, mirroring `recompute_day_score`: within ±10 % of target = 1,
 * linear down to 0 at ±50 %. Null when there is no target or nothing was eaten (component excluded).
 */
export function calorieAdherence(kcalIn: number | null | undefined, target: number | null | undefined): number | null {
  if (!target || target <= 0 || kcalIn == null) return null;
  const deviation = Math.abs(kcalIn - target) / target;
  if (deviation <= 0.1) return 1;
  if (deviation >= 0.5) return 0;
  return 1 - (deviation - 0.1) / 0.4;
}
