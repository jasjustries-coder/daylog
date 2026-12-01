/** Workout template helpers (FR-GYM-5). Pure; shared by the workout screen and services. */
import { DEFAULT_STRENGTH_REPS, EMPTY_SET, type SetKind, type SetValues } from "./workouts";

/** Planned sets when an exercise has neither a template set count nor a previous workout. */
export const DEFAULT_TEMPLATE_SETS = 3;

/**
 * Planned set rows for one template exercise: `defaultSets` rows (else as many as last time, else 3), each
 * pre-filled with the matching set from the last time the exercise was logged (set 1 ← set 1 …; extra rows
 * repeat the last one). Without history, strength rows use the template reps and no weight.
 */
export function planTemplateSets(
  kind: SetKind,
  defaultSets: number | null | undefined,
  defaultReps: number | null | undefined,
  lastSets: readonly Partial<SetValues>[],
): SetValues[] {
  const count = defaultSets && defaultSets > 0 ? defaultSets : lastSets.length || DEFAULT_TEMPLATE_SETS;
  const rows: SetValues[] = [];
  for (let i = 0; i < count; i++) {
    const src = lastSets[i] ?? lastSets.at(-1);
    if (kind === "strength") {
      rows.push({
        ...EMPTY_SET,
        reps: src?.reps ?? defaultReps ?? DEFAULT_STRENGTH_REPS,
        weight_kg: src?.weight_kg ?? null,
      });
    } else {
      rows.push({
        ...EMPTY_SET,
        duration_s: src?.duration_s ?? null,
        distance_km: src?.distance_km ?? null,
        avg_hr: src?.avg_hr ?? null,
      });
    }
  }
  return rows;
}

/** What a "start from template" button needs. */
export type TemplateOption = { id: string; name: string; summary: string };

/** "Bench press, Squat +2 more" (at most two names), or "No exercises". */
export function templateOption(t: {
  id: string;
  name: string;
  items: { exercise: { name: string } }[];
}): TemplateOption {
  const names = t.items.map((i) => i.exercise.name);
  const head = names.slice(0, 2).join(", ");
  const more = names.length - 2;
  return {
    id: t.id,
    name: t.name,
    summary: names.length === 0 ? "No exercises" : more > 0 ? `${head} +${more} more` : head,
  };
}

/** Template items from a workout's sets: exercises in order of their first set, set count, last reps. */
export function templateItemsFromSets(
  sets: readonly { exercise_id: string; reps: number | null }[],
): { exercise_id: string; default_sets: number; default_reps: number | null }[] {
  const byExercise = new Map<string, { exercise_id: string; default_sets: number; default_reps: number | null }>();
  for (const s of sets) {
    const item = byExercise.get(s.exercise_id) ?? { exercise_id: s.exercise_id, default_sets: 0, default_reps: null };
    item.default_sets += 1;
    if (s.reps != null && s.reps > 0) item.default_reps = s.reps;
    byExercise.set(s.exercise_id, item);
  }
  return [...byExercise.values()];
}
