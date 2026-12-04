import "server-only";

import { estimateKcal, metForWorkout, type WorkoutType } from "@/lib/calories";
import type { PrKind } from "@/lib/prs";
import {
  gymStatusSchema,
  newSetSchema,
  setSchema,
  startWorkoutSchema,
  workoutDetailsSchema,
  type GymStatus,
} from "@/lib/schemas/workouts";
import { idSchema } from "@/lib/schemas/settings";
import type { Tables } from "@/lib/supabase/database.types";
import type { SetValues } from "@/lib/workouts";
import type { ServiceContext } from "./context";
import { ensureLoggableDay, getOrCreateToday, setDayStatusInProgress, type Day } from "./days";
import { ownsRow } from "./ownership";
import { getProfile } from "./profile";
import { prKindsForSet } from "./records";
import { dbFail, fail, fromZodError, ok, ServiceError, type Result } from "./result";

/**
 * Gym attendance and workout logging (FR-GYM-1/2/3/8). Day scores are recomputed by database triggers
 * on workouts and days.gym_status, so nothing here touches the score.
 */

export type Workout = Tables<"workouts">;
export type WorkoutSet = Tables<"workout_sets">;
export type SetExercise = Pick<Tables<"exercises">, "id" | "name" | "type" | "muscle_group" | "met">;
export type WorkoutSetWithExercise = WorkoutSet & { exercise: SetExercise };
export type WorkoutDetail = { workout: Workout; date: string; sets: WorkoutSetWithExercise[] };

const SET_VALUE_COLUMNS = "reps, weight_kg, rpe, duration_s, distance_km, avg_hr";

// ---------------------------------------------------------------- reads

/** Actual (not planned) workouts of a day, oldest first. */
export async function listWorkoutsForDay(ctx: ServiceContext, dayId: string): Promise<Workout[]> {
  const { data, error } = await ctx.db
    .from("workouts")
    .select("*")
    .eq("user_id", ctx.userId)
    .eq("day_id", dayId)
    .eq("is_planned", false)
    .is("deleted_at", null)
    .order("started_at", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: true });
  if (error) throw new ServiceError("Could not load workouts", error.code);
  return data ?? [];
}

/** A workout with its sets (and each set's exercise), or null when missing or deleted. */
export async function getWorkout(ctx: ServiceContext, id: string): Promise<WorkoutDetail | null> {
  if (!idSchema.safeParse(id).success) return null;
  const { data: workout, error } = await ctx.db
    .from("workouts")
    .select("*, days(date)")
    .eq("id", id)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new ServiceError("Could not load the workout", error.code);
  if (!workout) return null;
  const { data: sets, error: setsError } = await ctx.db
    .from("workout_sets")
    .select("*, exercises(id, name, type, muscle_group, met)")
    .eq("user_id", ctx.userId)
    .eq("workout_id", id)
    .is("deleted_at", null)
    .order("created_at", { ascending: true });
  if (setsError) throw new ServiceError("Could not load the sets", setsError.code);
  const { days, ...rest } = workout;
  return {
    workout: rest,
    date: days?.date ?? "",
    sets: (sets ?? []).flatMap(({ exercises, ...s }) => (exercises ? [{ ...s, exercise: exercises }] : [])),
  };
}

/** Values of the most recent set of an exercise in another (non-deleted) workout, for "+ set" prefill. */
export async function getLastSetValues(
  ctx: ServiceContext,
  exerciseId: string,
  excludeWorkoutId?: string,
): Promise<SetValues | null> {
  if (!idSchema.safeParse(exerciseId).success) return null;
  let q = ctx.db
    .from("workout_sets")
    .select(`${SET_VALUE_COLUMNS}, workouts!inner(id)`)
    .eq("user_id", ctx.userId)
    .eq("exercise_id", exerciseId)
    .is("deleted_at", null)
    .is("workouts.deleted_at", null);
  if (excludeWorkoutId && idSchema.safeParse(excludeWorkoutId).success) q = q.neq("workout_id", excludeWorkoutId);
  const { data, error } = await q.order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new ServiceError("Could not load the last set", error.code);
  if (!data) return null;
  return toSetValues(data);
}

/** Body weight for the kcal estimate: latest logged day_metrics weight, else the profile weight, else null. */
export async function getBodyWeightKg(ctx: ServiceContext): Promise<number | null> {
  const { data, error } = await ctx.db
    .from("day_metrics")
    .select("weight_kg, days!inner(date)")
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .not("weight_kg", "is", null)
    .order("days(date)", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new ServiceError("Could not load your weight", error.code);
  if (data?.weight_kg != null) return Number(data.weight_kg);
  const profile = await getProfile(ctx);
  return profile.weight_kg != null ? Number(profile.weight_kg) : null;
}

// ---------------------------------------------------------------- gym attendance

/** FR-GYM-1: went / skipped (with reason) / rest_day, or null to clear. */
export async function setGymStatus(
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ status: GymStatus | null; reason: string | null }>> {
  const parsed = gymStatusSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { day_id, status, reason } = parsed.data;
  const { data, error } = await ctx.db
    .from("days")
    .update({ gym_status: status, gym_skip_reason: status === "skipped" ? reason : null })
    .eq("id", day_id)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();
  if (error) return dbFail(error, "Could not save the gym status.");
  if (!data) return fail("That day no longer exists.");
  if (status) await setDayStatusInProgress(ctx, day_id);
  return ok({ status, reason: status === "skipped" ? reason : null });
}

// ---------------------------------------------------------------- workouts

/**
 * Starts a workout now on today's day (or on an earlier `date`, for back-filling from the API); marks the day
 * "went" when no gym status was set yet. With a `template_id` (FR-GYM-5) the workout screen pre-fills that
 * template's exercises; when that template's workout is already in progress on the day (e.g. a started plan,
 * or a second tap), it is returned instead of starting a duplicate.
 */
export async function startWorkout(
  ctx: ServiceContext,
  input: unknown,
  opts: { date?: string } = {},
): Promise<Result<{ id: string }>> {
  const parsed = startWorkoutSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { type, template_id } = parsed.data;
  if (template_id) {
    const { data: template, error: templateError } = await ctx.db
      .from("workout_templates")
      .select("id")
      .eq("id", template_id)
      .eq("user_id", ctx.userId)
      .is("deleted_at", null)
      .maybeSingle();
    if (templateError) return dbFail(templateError);
    if (!template) return fail("That template no longer exists.");
  }
  let day: Day;
  if (opts.date) {
    const resolved = await ensureLoggableDay(ctx, opts.date);
    if (!resolved.ok) return resolved;
    day = resolved.data;
  } else {
    day = (await getOrCreateToday(ctx)).day;
  }
  if (template_id) {
    const { data: running, error: runningError } = await ctx.db
      .from("workouts")
      .select("id")
      .eq("user_id", ctx.userId)
      .eq("day_id", day.id)
      .eq("template_id", template_id)
      .eq("is_planned", false)
      .is("ended_at", null)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (runningError) return dbFail(runningError, "Could not start the workout.");
    if (running) return ok({ id: running.id });
  }
  const { data, error } = await ctx.db
    .from("workouts")
    .insert({ user_id: ctx.userId, day_id: day.id, type, template_id, started_at: new Date().toISOString() })
    .select("id")
    .single();
  if (error || !data) return dbFail(error, "Could not start the workout.");
  if (!day.gym_status) {
    await ctx.db
      .from("days")
      .update({ gym_status: "went", gym_skip_reason: null })
      .eq("id", day.id)
      .eq("user_id", ctx.userId)
      .is("gym_status", null);
  }
  await setDayStatusInProgress(ctx, day.id);
  return ok({ id: data.id });
}

async function loadWorkout(ctx: ServiceContext, id: unknown): Promise<Workout | null> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return null;
  const { data } = await ctx.db
    .from("workouts")
    .select("*")
    .eq("id", parsed.data)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .maybeSingle();
  return data;
}

/** FR-GYM-8: MET (mean of logged exercise METs, else type default) × weight × hours. Null without a weight. */
async function computeEstimate(
  ctx: ServiceContext,
  w: Pick<Workout, "id" | "type" | "started_at" | "ended_at">,
): Promise<number | null> {
  if (!w.started_at || !w.ended_at) return null;
  const { data, error } = await ctx.db
    .from("workout_sets")
    .select("exercise_id, exercises(met)")
    .eq("user_id", ctx.userId)
    .eq("workout_id", w.id)
    .is("deleted_at", null);
  if (error) throw new ServiceError("Could not load the sets", error.code);
  const metByExercise = new Map<string, number>();
  for (const s of data ?? []) if (s.exercises) metByExercise.set(s.exercise_id, Number(s.exercises.met));
  const met = metForWorkout(w.type as WorkoutType, [...metByExercise.values()]);
  const weightKg = await getBodyWeightKg(ctx);
  return estimateKcal({ met, weightKg, startedAt: w.started_at, endedAt: w.ended_at });
}

/** Re-estimates a finished workout after its sets change (a new exercise can change the mean MET). */
async function refreshEstimate(ctx: ServiceContext, workoutId: string): Promise<void> {
  const w = await loadWorkout(ctx, workoutId);
  if (!w?.ended_at) return;
  const kcal = await computeEstimate(ctx, w);
  if (kcal !== w.kcal_estimate) {
    await ctx.db.from("workouts").update({ kcal_estimate: kcal }).eq("id", w.id).eq("user_id", ctx.userId);
  }
}

/**
 * Saves type, times, session RPE, notes and the watch override, and recomputes the estimate.
 * `finish` sets the end time to now when none was given.
 */
export async function saveWorkoutDetails(
  ctx: ServiceContext,
  id: unknown,
  input: unknown,
  opts: { finish?: boolean } = {},
): Promise<Result<Workout>> {
  const current = await loadWorkout(ctx, id);
  if (!current) return fail("That workout no longer exists.");
  const parsed = workoutDetailsSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;
  const started_at = v.started_at ?? current.started_at;
  let ended_at = v.ended_at ?? (opts.finish ? new Date().toISOString() : current.ended_at);
  if (opts.finish && started_at && ended_at && new Date(ended_at) < new Date(started_at)) ended_at = started_at;
  if (started_at && ended_at && new Date(ended_at) < new Date(started_at)) {
    return fail("End must be after the start", { ended_at: "End must be after the start" });
  }
  const kcal_estimate = await computeEstimate(ctx, { id: current.id, type: v.type, started_at, ended_at });
  const { data, error } = await ctx.db
    .from("workouts")
    .update({
      type: v.type,
      started_at,
      ended_at,
      rpe: v.rpe,
      notes: v.notes,
      kcal_override: v.kcal_override,
      kcal_estimate,
    })
    .eq("id", current.id)
    .eq("user_id", ctx.userId)
    .select("*")
    .single();
  if (error || !data) return dbFail(error, "Could not save the workout.");
  return ok(data);
}

async function setWorkoutDeleted(ctx: ServiceContext, id: unknown, deleted: boolean): Promise<Result<{ id: string }>> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return fail("Unknown workout");
  const { data, error } = await ctx.db
    .from("workouts")
    .update({ deleted_at: deleted ? new Date().toISOString() : null })
    .eq("id", parsed.data)
    .eq("user_id", ctx.userId)
    .select("id")
    .maybeSingle();
  if (error) return dbFail(error);
  if (!data) return fail("That workout no longer exists.");
  return ok({ id: parsed.data });
}

export const deleteWorkout = (ctx: ServiceContext, id: unknown) => setWorkoutDeleted(ctx, id, true);
export const restoreWorkout = (ctx: ServiceContext, id: unknown) => setWorkoutDeleted(ctx, id, false);

// ---------------------------------------------------------------- sets

/**
 * FR-GYM-3: logs a set; set_no continues from the last set of that exercise in the workout.
 * `prs` lists the personal records the set broke (FR-GYM-7).
 */
export async function addSet(
  ctx: ServiceContext,
  ref: unknown,
  input: unknown,
  opts: { id?: string } = {},
): Promise<Result<WorkoutSet & { prs: PrKind[] }>> {
  const refParsed = newSetSchema.safeParse(ref);
  if (!refParsed.success) return fail("Unknown workout or exercise");
  const parsed = setSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { workout_id, exercise_id } = refParsed.data;
  const workout = await loadWorkout(ctx, workout_id);
  if (!workout) return fail("That workout no longer exists.");
  if (!(await ownsRow(ctx, "exercises", exercise_id))) return fail("Unknown exercise");

  const { data: last, error: lastError } = await ctx.db
    .from("workout_sets")
    .select("set_no")
    .eq("user_id", ctx.userId)
    .eq("workout_id", workout_id)
    .eq("exercise_id", exercise_id)
    .is("deleted_at", null)
    .order("set_no", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (lastError) return dbFail(lastError);

  const { data, error } = await ctx.db
    .from("workout_sets")
    .insert({
      ...parsed.data,
      ...(opts.id ? { id: opts.id } : {}),
      user_id: ctx.userId,
      workout_id,
      exercise_id,
      set_no: (last?.set_no ?? 0) + 1,
    })
    .select("*")
    .single();
  if (error || !data) return dbFail(error, "Could not save the set.");
  const loaded = data.weight_kg != null && data.weight_kg > 0 && data.reps != null && data.reps > 0;
  const [, , prs] = await Promise.all([
    setDayStatusInProgress(ctx, workout.day_id),
    refreshEstimate(ctx, workout_id),
    loaded && !workout.is_planned ? prKindsForSet(ctx, data.id, exercise_id) : Promise.resolve([]),
  ]);
  return ok({ ...data, prs });
}

export async function updateSet(ctx: ServiceContext, id: unknown, input: unknown): Promise<Result<WorkoutSet>> {
  const idParsed = idSchema.safeParse(id);
  if (!idParsed.success) return fail("Unknown set");
  const parsed = setSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { data, error } = await ctx.db
    .from("workout_sets")
    .update(parsed.data)
    .eq("id", idParsed.data)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .select("*")
    .maybeSingle();
  if (error) return dbFail(error, "Could not save the set.");
  if (!data) return fail("That set no longer exists.");
  return ok(data);
}

async function setSetDeleted(ctx: ServiceContext, id: unknown, deleted: boolean): Promise<Result<{ id: string }>> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return fail("Unknown set");
  const { data, error } = await ctx.db
    .from("workout_sets")
    .update({ deleted_at: deleted ? new Date().toISOString() : null })
    .eq("id", parsed.data)
    .eq("user_id", ctx.userId)
    .select("id, workout_id")
    .maybeSingle();
  if (error) return dbFail(error);
  if (!data) return fail("That set no longer exists.");
  await refreshEstimate(ctx, data.workout_id);
  return ok({ id: parsed.data });
}

export const deleteSet = (ctx: ServiceContext, id: unknown) => setSetDeleted(ctx, id, true);
export const restoreSet = (ctx: ServiceContext, id: unknown) => setSetDeleted(ctx, id, false);

function toSetValues(row: {
  reps: number | null;
  weight_kg: number | null;
  rpe: number | null;
  duration_s: number | null;
  distance_km: number | null;
  avg_hr: number | null;
}): SetValues {
  const num = (v: number | null) => (v == null ? null : Number(v));
  return {
    reps: num(row.reps),
    weight_kg: num(row.weight_kg),
    rpe: num(row.rpe),
    duration_s: num(row.duration_s),
    distance_km: num(row.distance_km),
    avg_hr: num(row.avg_hr),
  };
}

export { toSetValues };
