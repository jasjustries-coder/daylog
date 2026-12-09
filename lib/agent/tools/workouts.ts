import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import type { WorkoutType } from "@/lib/calories";
import { formatTime24 } from "@/lib/meals";
import { WORKOUT_TYPES } from "@/lib/schemas/settings";
import { setSchema } from "@/lib/schemas/workouts";
import { ensureLoggableDay } from "@/lib/services/days";
import { fail, ok, type Result } from "@/lib/services/result";
import { addSet, getWorkout, saveWorkoutDetails, startWorkout } from "@/lib/services/workouts";
import { defineTool, type AgentContext, type AuditTrail } from "../registry";
import { idField, instantOn, optionalDate, resolveExercise, setFields, setValues, timeField, today } from "./shared";

/** Workout tools (FR-GYM-2/3/8). kcal burned is estimated from MET × body weight (kg) × hours unless overridden. */

const detailFields = {
  rpe: z.number().int().min(1).max(10).optional().describe("Session effort 1–10."),
  notes: z.string().trim().max(4000).optional().describe("Free-text notes."),
  kcal_override: z
    .number()
    .int()
    .min(0)
    .max(20000)
    .optional()
    .describe("kcal burned from a watch; replaces the estimate."),
};

type ResolvedSet = { exercise_id: string; values: ReturnType<typeof setValues> };

/** Checks every set and resolves its exercise before anything is written, so a bad set leaves no half workout. */
async function resolveSets(
  ctx: AgentContext,
  type: WorkoutType,
  sets: z.output<typeof setFields>[],
  audit: AuditTrail,
): Promise<Result<ResolvedSet[]>> {
  const resolved: ResolvedSet[] = [];
  for (const [i, s] of sets.entries()) {
    const values = setValues(s);
    const valid = setSchema.safeParse(values);
    if (!valid.success) return fail(`Set ${i + 1}: ${valid.error.issues[0]?.message ?? "invalid set"}`);
    const exercise = await resolveExercise(ctx, s, type, audit);
    if (!exercise.ok) return { ...exercise, error: `Set ${i + 1}: ${exercise.error}` };
    resolved.push({ exercise_id: exercise.data, values });
  }
  return ok(resolved);
}

async function addSets(
  ctx: AgentContext,
  workoutId: string,
  sets: ResolvedSet[],
  audit: AuditTrail,
): Promise<Result<number>> {
  for (const [i, s] of sets.entries()) {
    const saved = await addSet(ctx, { workout_id: workoutId, exercise_id: s.exercise_id }, s.values);
    if (!saved.ok) return { ...saved, error: `Set ${i + 1}: ${saved.error}` };
    audit.created("workout_sets", saved.data.id);
  }
  return ok(sets.length);
}

export const logWorkout = defineTool({
  name: "log_workout",
  title: "Log a workout",
  description:
    'Logs a workout on a date (default: today) with optional sets, and marks the day\'s gym status "went" if unset. ' +
    "Start/end are 24-hour HH:MM local times; on today the start defaults to now and a workout without an end " +
    "stays open (finish it later with update_workout). Past dates need start and end. Sets: weight in kg, duration " +
    "in minutes, distance in km; name exercises freely (new names are added to the library). kcal burned is " +
    "estimated from MET × body weight × hours unless kcal_override is given.",
  scope: "write",
  input: z.object({
    date: optionalDate,
    type: z.enum(WORKOUT_TYPES).describe("strength, cardio, sport or mobility."),
    start: timeField.optional().describe("Start, 24-hour HH:MM local time."),
    end: timeField.optional().describe("End, 24-hour HH:MM local time."),
    ...detailFields,
    sets: z.array(setFields).max(100).optional().describe("Sets in the order they were done."),
  }),
  example: {
    type: "strength",
    start: "07:00",
    end: "08:05",
    rpe: 8,
    sets: [
      { exercise: "Bench press", reps: 8, weight_kg: 60 },
      { exercise: "Bench press", reps: 8, weight_kg: 62.5 },
    ],
  },
  handler: async (ctx, input, audit) => {
    const { today: todayDate, profile } = await today(ctx);
    const date = input.date ?? todayDate;
    if (date !== todayDate && (!input.start || !input.end)) {
      return fail("For a past date give both start and end (HH:MM).", { start: "Required for past dates" });
    }
    const day = await ensureLoggableDay(ctx, date);
    if (!day.ok) return day;
    const resolved = await resolveSets(ctx, input.type, input.sets ?? [], audit);
    if (!resolved.ok) return resolved;
    await audit.snapshot("days", day.data.id);

    const started = await startWorkout(ctx, { type: input.type }, { date });
    if (!started.ok) return started;
    audit.created("workouts", started.data.id);

    const sets = await addSets(ctx, started.data.id, resolved.data, audit);
    if (!sets.ok) return sets;

    const saved = await saveWorkoutDetails(ctx, started.data.id, {
      type: input.type,
      started_at: input.start ? instantOn(date, input.start, profile) : null,
      ended_at: input.end ? instantOn(date, input.end, profile) : null,
      rpe: input.rpe ?? null,
      notes: input.notes ?? null,
      kcal_override: input.kcal_override ?? null,
    });
    if (!saved.ok) return saved;
    return ok({ date, workout: (await getWorkout(ctx, started.data.id)) ?? saved.data });
  },
});

export const updateWorkout = defineTool({
  name: "update_workout",
  title: "Update a workout",
  description:
    "Changes a workout's type, start/end (24-hour HH:MM local time on the workout's date), session RPE 1–10, notes " +
    "or kcal_override, and/or appends sets (weight in kg, duration in minutes, distance in km). Fields left out " +
    "keep their value. Give `end` to finish an open workout; the kcal estimate is recalculated.",
  scope: "write",
  input: z.object({
    workout_id: idField("workout"),
    type: z.enum(WORKOUT_TYPES).optional().describe("strength, cardio, sport or mobility."),
    start: timeField.optional().describe("Start, 24-hour HH:MM local time."),
    end: timeField.optional().describe("End, 24-hour HH:MM local time."),
    ...detailFields,
    add_sets: z.array(setFields).max(100).optional().describe("Sets to append."),
  }),
  example: {
    workout_id: "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b",
    end: "08:10",
    add_sets: [{ exercise: "Plank", duration_minutes: 2 }],
  },
  handler: async (ctx, input, audit) => {
    const current = await getWorkout(ctx, input.workout_id);
    if (!current) return fail("That workout no longer exists.");
    const { profile } = await today(ctx);
    await audit.snapshot("workouts", current.workout.id);
    const type = (input.type ?? current.workout.type) as WorkoutType;

    const resolved = await resolveSets(ctx, type, input.add_sets ?? [], audit);
    if (!resolved.ok) return resolved;
    const sets = await addSets(ctx, current.workout.id, resolved.data, audit);
    if (!sets.ok) return sets;

    const w = current.workout;
    const saved = await saveWorkoutDetails(ctx, w.id, {
      type,
      started_at: input.start ? instantOn(current.date, input.start, profile) : w.started_at,
      ended_at: input.end ? instantOn(current.date, input.end, profile) : w.ended_at,
      rpe: input.rpe ?? w.rpe,
      notes: input.notes ?? w.notes,
      kcal_override: input.kcal_override ?? w.kcal_override,
    });
    if (!saved.ok) return saved;
    const detail = await getWorkout(ctx, w.id);
    return ok({
      workout: detail ?? saved.data,
      start: saved.data.started_at ? formatTime24(saved.data.started_at, profile.timezone) : null,
      end: saved.data.ended_at ? formatTime24(saved.data.ended_at, profile.timezone) : null,
    });
  },
});
