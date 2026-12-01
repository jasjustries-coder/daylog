import "server-only";

import type { WorkoutType } from "@/lib/calories";
import { idSchema } from "@/lib/schemas/settings";
import { saveWorkoutAsTemplateSchema, startFromTemplateSchema, templateSchema } from "@/lib/schemas/templates";
import { planTemplateSets, templateItemsFromSets } from "@/lib/templates";
import { setKind, type SetValues } from "@/lib/workouts";
import type { ServiceContext } from "./context";
import { dbFail, fail, fromZodError, ok, ServiceError, type Result } from "./result";
import { startWorkout, toSetValues, type SetExercise, type Workout } from "./workouts";

/**
 * Workout templates (FR-GYM-5): a name and an ordered list of exercises with default sets and reps.
 * Editing replaces the item list (old items are soft deleted). Starting from a template creates a workout with
 * `template_id`; the workout screen then plans each exercise's sets from the last time it was logged.
 */

export type TemplateItem = {
  id: string;
  exercise_id: string;
  position: number;
  default_sets: number | null;
  default_reps: number | null;
  exercise: SetExercise;
};
export type WorkoutTemplate = { id: string; name: string; created_at: string; items: TemplateItem[] };

/** What the workout screen shows for a workout started from a template. */
export type TemplatePlan = {
  template: { id: string; name: string };
  items: { exercise: SetExercise; position: number; sets: SetValues[] }[];
};

const TEMPLATE_SELECT =
  "id, name, created_at, workout_template_items(id, exercise_id, position, default_sets, default_reps, deleted_at, exercises(id, name, type, muscle_group, met, deleted_at))";

type TemplateRow = {
  id: string;
  name: string;
  created_at: string;
  workout_template_items:
    | {
        id: string;
        exercise_id: string;
        position: number;
        default_sets: number | null;
        default_reps: number | null;
        deleted_at: string | null;
        exercises: (SetExercise & { deleted_at: string | null }) | null;
      }[]
    | null;
};

function toTemplate(row: TemplateRow): WorkoutTemplate {
  const items = (row.workout_template_items ?? [])
    .filter((i) => i.deleted_at === null && i.exercises && i.exercises.deleted_at === null)
    .sort((a, b) => a.position - b.position)
    .map((i) => {
      const { id, name, type, muscle_group, met } = i.exercises!;
      const exercise = { id, name, type, muscle_group, met };
      return {
        id: i.id,
        exercise_id: i.exercise_id,
        position: i.position,
        default_sets: i.default_sets,
        default_reps: i.default_reps,
        exercise: { ...exercise, met: Number(exercise.met) },
      };
    });
  return { id: row.id, name: row.name, created_at: row.created_at, items };
}

// ---------------------------------------------------------------- reads

export async function listTemplates(ctx: ServiceContext): Promise<WorkoutTemplate[]> {
  const { data, error } = await ctx.db
    .from("workout_templates")
    .select(TEMPLATE_SELECT)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .order("name", { ascending: true });
  if (error) throw new ServiceError("Could not load templates", error.code);
  return ((data ?? []) as unknown as TemplateRow[]).map(toTemplate);
}

/** A template by id (also a deleted one when `includeDeleted`, so old workouts keep their plan). */
export async function getTemplate(
  ctx: ServiceContext,
  id: string,
  { includeDeleted = false }: { includeDeleted?: boolean } = {},
): Promise<WorkoutTemplate | null> {
  if (!idSchema.safeParse(id).success) return null;
  let q = ctx.db.from("workout_templates").select(TEMPLATE_SELECT).eq("id", id).eq("user_id", ctx.userId);
  if (!includeDeleted) q = q.is("deleted_at", null);
  const { data, error } = await q.maybeSingle();
  if (error) throw new ServiceError("Could not load the template", error.code);
  return data ? toTemplate(data as unknown as TemplateRow) : null;
}

/**
 * The template plan of a workout: each template exercise with its planned sets, pre-filled from the most recent
 * other workout where that exercise was logged. Null when the workout was not started from a template.
 */
export async function getTemplatePlan(
  ctx: ServiceContext,
  workout: Pick<Workout, "id" | "template_id">,
): Promise<TemplatePlan | null> {
  if (!workout.template_id) return null;
  const template = await getTemplate(ctx, workout.template_id, { includeDeleted: true });
  if (!template || template.items.length === 0) return null;
  const lastSets = await lastSessionSets(
    ctx,
    template.items.map((i) => i.exercise_id),
    workout.id,
  );
  return {
    template: { id: template.id, name: template.name },
    items: template.items.map((i) => ({
      exercise: i.exercise,
      position: i.position,
      sets: planTemplateSets(
        setKind(i.exercise.type),
        i.default_sets,
        i.default_reps,
        lastSets.get(i.exercise_id) ?? [],
      ),
    })),
  };
}

/** Per exercise: the sets (by set number) of the most recent other workout that logged it. */
async function lastSessionSets(
  ctx: ServiceContext,
  exerciseIds: string[],
  excludeWorkoutId: string,
): Promise<Map<string, SetValues[]>> {
  const { data, error } = await ctx.db
    .from("workout_sets")
    .select(
      "exercise_id, workout_id, set_no, reps, weight_kg, rpe, duration_s, distance_km, avg_hr, workouts!inner(id)",
    )
    .eq("user_id", ctx.userId)
    .in("exercise_id", exerciseIds)
    .neq("workout_id", excludeWorkoutId)
    .is("deleted_at", null)
    .is("workouts.deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) throw new ServiceError("Could not load your last sets", error.code);
  const lastWorkout = new Map<string, string>();
  const sets = new Map<string, { set_no: number; values: SetValues }[]>();
  for (const s of data ?? []) {
    if (!lastWorkout.has(s.exercise_id)) lastWorkout.set(s.exercise_id, s.workout_id);
    if (lastWorkout.get(s.exercise_id) !== s.workout_id) continue;
    sets.set(s.exercise_id, [...(sets.get(s.exercise_id) ?? []), { set_no: s.set_no, values: toSetValues(s) }]);
  }
  return new Map([...sets].map(([id, rows]) => [id, rows.sort((a, b) => a.set_no - b.set_no).map((r) => r.values)]));
}

// ---------------------------------------------------------------- writes

async function ownedExerciseIds(ctx: ServiceContext, ids: string[]): Promise<Set<string>> {
  const { data, error } = await ctx.db
    .from("exercises")
    .select("id")
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .in("id", ids);
  if (error) throw new ServiceError("Could not check exercises", error.code);
  return new Set((data ?? []).map((e) => e.id));
}

async function insertItems(
  ctx: ServiceContext,
  templateId: string,
  items: { exercise_id: string; default_sets: number | null; default_reps: number | null }[],
) {
  return ctx.db.from("workout_template_items").insert(
    items.map((item, position) => ({
      ...item,
      position,
      template_id: templateId,
      user_id: ctx.userId,
    })),
  );
}

export async function createTemplate(ctx: ServiceContext, input: unknown): Promise<Result<WorkoutTemplate>> {
  const parsed = templateSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { name, items } = parsed.data;
  const owned = await ownedExerciseIds(
    ctx,
    items.map((i) => i.exercise_id),
  );
  if (items.some((i) => !owned.has(i.exercise_id))) return fail("One of the exercises no longer exists.");

  const { data, error } = await ctx.db
    .from("workout_templates")
    .insert({ name, user_id: ctx.userId })
    .select("id")
    .single();
  if (error || !data) return dbFail(error, "Could not save the template.");
  const itemsResult = await insertItems(ctx, data.id, items);
  if (itemsResult.error) {
    await ctx.db.from("workout_templates").delete().eq("id", data.id).eq("user_id", ctx.userId);
    return dbFail(itemsResult.error, "Could not save the template.");
  }
  const template = await getTemplate(ctx, data.id);
  return template ? ok(template) : fail("Could not load the new template.");
}

/** Renames the template and replaces its exercises (old items are soft deleted). */
export async function updateTemplate(
  ctx: ServiceContext,
  id: unknown,
  input: unknown,
): Promise<Result<WorkoutTemplate>> {
  const idParsed = idSchema.safeParse(id);
  if (!idParsed.success) return fail("Unknown template");
  const parsed = templateSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { name, items } = parsed.data;
  const owned = await ownedExerciseIds(
    ctx,
    items.map((i) => i.exercise_id),
  );
  if (items.some((i) => !owned.has(i.exercise_id))) return fail("One of the exercises no longer exists.");

  const { data, error } = await ctx.db
    .from("workout_templates")
    .update({ name })
    .eq("id", idParsed.data)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();
  if (error) return dbFail(error, "Could not save the template.");
  if (!data) return fail("That template no longer exists.");

  const removed = await ctx.db
    .from("workout_template_items")
    .update({ deleted_at: new Date().toISOString() })
    .eq("template_id", data.id)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null);
  if (removed.error) return dbFail(removed.error, "Could not save the template.");
  const inserted = await insertItems(ctx, data.id, items);
  if (inserted.error) return dbFail(inserted.error, "Could not save the template.");
  const template = await getTemplate(ctx, data.id);
  return template ? ok(template) : fail("That template no longer exists.");
}

async function setTemplateDeleted(ctx: ServiceContext, id: unknown, deleted: boolean): Promise<Result<{ id: string }>> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return fail("Unknown template");
  const { data, error } = await ctx.db
    .from("workout_templates")
    .update({ deleted_at: deleted ? new Date().toISOString() : null })
    .eq("id", parsed.data)
    .eq("user_id", ctx.userId)
    .select("id")
    .maybeSingle();
  if (error) return dbFail(error);
  if (!data) return fail("That template no longer exists.");
  return ok({ id: parsed.data });
}

export const deleteTemplate = (ctx: ServiceContext, id: unknown) => setTemplateDeleted(ctx, id, true);
export const restoreTemplate = (ctx: ServiceContext, id: unknown) => setTemplateDeleted(ctx, id, false);

/** "Save this workout as template": its exercises in order, with the number of sets and the last reps. */
export async function saveWorkoutAsTemplate(ctx: ServiceContext, input: unknown): Promise<Result<WorkoutTemplate>> {
  const parsed = saveWorkoutAsTemplateSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { workout_id, name } = parsed.data;
  const { data: sets, error } = await ctx.db
    .from("workout_sets")
    .select("exercise_id, reps, workouts!inner(id)")
    .eq("user_id", ctx.userId)
    .eq("workout_id", workout_id)
    .is("deleted_at", null)
    .is("workouts.deleted_at", null)
    .order("created_at", { ascending: true });
  if (error) return dbFail(error);
  if (!sets || sets.length === 0) return fail("Log at least one set before saving a template.");
  const items = templateItemsFromSets(sets).map((i) => ({
    ...i,
    default_sets: Math.min(i.default_sets, 20),
    default_reps: i.default_reps == null ? null : Math.min(i.default_reps, 100),
  }));
  return createTemplate(ctx, { name, items });
}

/** Starts a workout from a template; the type is strength when it has a strength exercise, else the first one's. */
export async function startWorkoutFromTemplate(ctx: ServiceContext, input: unknown): Promise<Result<{ id: string }>> {
  const parsed = startFromTemplateSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const template = await getTemplate(ctx, parsed.data.template_id);
  if (!template) return fail("That template no longer exists.");
  const types = template.items.map((i) => i.exercise.type as WorkoutType);
  const type: WorkoutType = types.includes("strength") ? "strength" : (types[0] ?? "strength");
  return startWorkout(ctx, { type, template_id: template.id });
}
