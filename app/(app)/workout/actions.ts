"use server";

import { refresh } from "next/cache";
import { getUserContext, type ServiceContext } from "@/lib/services/context";
import { exercises, type Exercise } from "@/lib/services/libraries";
import type { Result } from "@/lib/services/result";
import * as templates from "@/lib/services/templates";
import * as workouts from "@/lib/services/workouts";
import type { SetValues } from "@/lib/workouts";
import { runLogged } from "../_actions/logged";

/** Thin server actions over lib/services/workouts: validation lives there, page data refreshes here. */
async function run<T>(fn: (ctx: ServiceContext) => Promise<Result<T>>): Promise<Result<T>> {
  const ctx = await getUserContext();
  const result = await fn(ctx);
  if (result.ok) refresh();
  return result;
}

export async function setGymStatus(input: unknown) {
  return run((ctx) => workouts.setGymStatus(ctx, input));
}

export async function startWorkout(input: unknown) {
  // No refresh: the caller navigates to the new workout.
  const ctx = await getUserContext();
  return workouts.startWorkout(ctx, input);
}

export async function finishWorkout(id: string, input: unknown) {
  return run((ctx) => workouts.saveWorkoutDetails(ctx, id, input, { finish: true }));
}
export async function saveWorkoutDetails(id: string, input: unknown) {
  return run((ctx) => workouts.saveWorkoutDetails(ctx, id, input));
}
export async function deleteWorkout(id: string) {
  return run((ctx) => workouts.deleteWorkout(ctx, id));
}
export async function restoreWorkout(id: string) {
  return run((ctx) => workouts.restoreWorkout(ctx, id));
}

export async function addSet(ref: { workout_id: string; exercise_id: string }, input: unknown, meta?: unknown) {
  return runLogged("set.add", meta, (ctx, op) => workouts.addSet(ctx, ref, input, { id: op.id }));
}
export async function updateSet(id: string, input: unknown, meta?: unknown) {
  return runLogged("set.update", meta, (ctx) => workouts.updateSet(ctx, id, input));
}
export async function deleteSet(id: string) {
  return run((ctx) => workouts.deleteSet(ctx, id));
}
export async function restoreSet(id: string) {
  return run((ctx) => workouts.restoreSet(ctx, id));
}

/** Prefill source when an exercise is added to a workout: its most recent set elsewhere. */
export async function lastSetValues(exerciseId: string, workoutId: string): Promise<SetValues | null> {
  const ctx = await getUserContext();
  return workouts.getLastSetValues(ctx, exerciseId, workoutId);
}

/** FR-GYM-4: inline "new exercise" from the workout picker. No refresh; the picker adds it locally. */
export async function createExerciseInline(input: unknown): Promise<Result<Exercise>> {
  const ctx = await getUserContext();
  return exercises.create(ctx, input);
}

// ---------------------------------------------------------------- templates (FR-GYM-5)

export async function startWorkoutFromTemplate(templateId: string) {
  // No refresh: the caller navigates to the new workout.
  const ctx = await getUserContext();
  return templates.startWorkoutFromTemplate(ctx, { template_id: templateId });
}
export async function saveWorkoutAsTemplate(workoutId: string, name: string) {
  return run(async (ctx) => {
    const r = await templates.saveWorkoutAsTemplate(ctx, { workout_id: workoutId, name });
    return r.ok ? { ok: true as const, data: { id: r.data.id, name: r.data.name } } : r;
  });
}
