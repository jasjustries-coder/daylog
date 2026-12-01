/** Personal records (FR-GYM-7). Pure; shared by the workout screen, services, REST/MCP and Insights. */

export type PrKind = "weight" | "e1rm";

export const PR_KIND_LABEL: Record<PrKind, string> = {
  weight: "Heaviest weight",
  e1rm: "Best estimated 1RM",
};

/** A logged strength set, in the order it happened. */
export type PrSet = {
  id: string;
  exercise_id: string;
  workout_id: string;
  /** Daylog date (YYYY-MM-DD) of the workout's day. */
  date: string;
  reps: number | null;
  weight_kg: number | null;
};

export type PrEvent = {
  set_id: string;
  exercise_id: string;
  workout_id: string;
  date: string;
  kind: PrKind;
  /** kg: the weight for "weight", the estimated 1RM for "e1rm". */
  value: number;
  /** The previous best this set beat. */
  previous: number;
  weight_kg: number;
  reps: number;
};

export type ExerciseRecord = {
  exercise_id: string;
  weight: { value: number; reps: number; date: string; set_id: string } | null;
  e1rm: { value: number; weight_kg: number; reps: number; date: string; set_id: string } | null;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Epley: weight × (1 + reps / 30), rounded to 0.1 kg. Null for a set without load or reps. */
export function estimate1rm(weightKg: number | null | undefined, reps: number | null | undefined): number | null {
  if (weightKg == null || reps == null || !Number.isFinite(weightKg) || !Number.isFinite(reps)) return null;
  if (weightKg <= 0 || reps < 1) return null;
  return round1(weightKg * (1 + reps / 30));
}

function counts(s: PrSet): s is PrSet & { weight_kg: number; reps: number } {
  return s.weight_kg != null && s.reps != null && Number(s.weight_kg) > 0 && Number(s.reps) >= 1;
}

/**
 * Walks sets in chronological order and returns every PR event. A set is a PR when it beats the best of all
 * earlier sets of that exercise. The first workout of an exercise only sets the baseline (no PR events), so a
 * new exercise does not shower you with records.
 */
export function detectPrEvents(sets: readonly PrSet[]): PrEvent[] {
  const best = new Map<string, { weight: number; e1rm: number; firstWorkout: string }>();
  const events: PrEvent[] = [];
  for (const s of sets) {
    if (!counts(s)) continue;
    const weight = Number(s.weight_kg);
    const reps = Number(s.reps);
    const e1rm = estimate1rm(weight, reps)!;
    const b = best.get(s.exercise_id);
    if (!b) {
      best.set(s.exercise_id, { weight, e1rm, firstWorkout: s.workout_id });
      continue;
    }
    const baseline = b.firstWorkout === s.workout_id;
    const base = {
      set_id: s.id,
      exercise_id: s.exercise_id,
      workout_id: s.workout_id,
      date: s.date,
      weight_kg: weight,
      reps,
    };
    if (weight > b.weight) {
      if (!baseline) events.push({ ...base, kind: "weight", value: weight, previous: b.weight });
      b.weight = weight;
    }
    if (e1rm > b.e1rm) {
      if (!baseline) events.push({ ...base, kind: "e1rm", value: e1rm, previous: b.e1rm });
      b.e1rm = e1rm;
    }
  }
  return events;
}

/** PR kinds per set id, for badges. */
export function prKindsBySet(events: readonly PrEvent[]): Map<string, PrKind[]> {
  const out = new Map<string, PrKind[]>();
  for (const e of events) out.set(e.set_id, [...(out.get(e.set_id) ?? []), e.kind]);
  return out;
}

/** Current best weight and best estimated 1RM per exercise (the first set to reach the best wins ties). */
export function bestRecords(sets: readonly PrSet[]): Map<string, ExerciseRecord> {
  const out = new Map<string, ExerciseRecord>();
  for (const s of sets) {
    if (!counts(s)) continue;
    const weight = Number(s.weight_kg);
    const reps = Number(s.reps);
    const e1rm = estimate1rm(weight, reps)!;
    const r = out.get(s.exercise_id) ?? { exercise_id: s.exercise_id, weight: null, e1rm: null };
    if (!r.weight || weight > r.weight.value) r.weight = { value: weight, reps, date: s.date, set_id: s.id };
    if (!r.e1rm || e1rm > r.e1rm.value) r.e1rm = { value: e1rm, weight_kg: weight, reps, date: s.date, set_id: s.id };
    out.set(s.exercise_id, r);
  }
  return out;
}
