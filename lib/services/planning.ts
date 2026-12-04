import "server-only";

import type { WorkoutType } from "@/lib/calories";
import type { MealType } from "@/lib/meals";
import { dominantWorkoutType } from "@/lib/planning";
import { planMealItemSchema, planWorkoutSchema, rescheduleSchema } from "@/lib/schemas/planning";
import { idSchema } from "@/lib/schemas/settings";
import type { ServiceContext } from "./context";
import { getOrCreateToday, setDayStatusInProgress } from "./days";
import { dbFail, fail, fromZodError, ok, ServiceError, type Result } from "./result";

/**
 * Planning a day (FR-PLAN-3/4/5). Planned workouts and meals are ordinary rows with `is_planned = true`, so the
 * score, `daily_summary` and Today's totals (which all skip planned rows) never count them as done or eaten.
 */

export type TemplateOption = { id: string; name: string };
export type PlannedWorkout = { id: string; templateId: string | null; name: string; type: WorkoutType };
export type PlannedMealItem = { id: string; name: string; kcal: number; protein_g: number };
export type PlannedMeal = { id: string; type: MealType; items: PlannedMealItem[] };

async function ownDay(ctx: ServiceContext, dayId: string): Promise<{ id: string; gym_status: string | null } | null> {
  const { data, error } = await ctx.db
    .from("days")
    .select("id, gym_status")
    .eq("id", dayId)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new ServiceError("Could not load the day", error.code);
  return data;
}

// ---------------------------------------------------------------- workouts (FR-PLAN-3)

/** Workout templates to plan from (template editing lives with the gym screens). */
export async function listWorkoutTemplates(ctx: ServiceContext): Promise<TemplateOption[]> {
  const { data, error } = await ctx.db
    .from("workout_templates")
    .select("id, name")
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .order("name");
  if (error) throw new ServiceError("Could not load workout templates", error.code);
  return data ?? [];
}

/** Planned (not yet started) workouts of a day, with their template's name. */
export async function listPlannedWorkouts(ctx: ServiceContext, dayId: string): Promise<PlannedWorkout[]> {
  const { data, error } = await ctx.db
    .from("workouts")
    .select("id, type, template_id, workout_templates(name)")
    .eq("user_id", ctx.userId)
    .eq("day_id", dayId)
    .eq("is_planned", true)
    .is("deleted_at", null)
    .order("created_at");
  if (error) throw new ServiceError("Could not load the planned workout", error.code);
  return (data ?? []).map((w) => ({
    id: w.id,
    templateId: w.template_id,
    name: w.workout_templates?.name ?? "Workout",
    type: w.type as WorkoutType,
  }));
}

async function clearPlannedWorkouts(ctx: ServiceContext, dayId: string): Promise<Result<null>> {
  const { error } = await ctx.db
    .from("workouts")
    .update({ deleted_at: new Date().toISOString() })
    .eq("user_id", ctx.userId)
    .eq("day_id", dayId)
    .eq("is_planned", true)
    .is("deleted_at", null);
  if (error) return dbFail(error, "Could not change the planned workout.");
  return ok(null);
}

/**
 * Plans the day's workout: a template (one planned workout per day; the previous plan is replaced), a rest day
 * (`gym_status = rest_day`), or nothing. Choosing a template or nothing clears a planned rest day.
 */
export async function planWorkout(ctx: ServiceContext, input: unknown): Promise<Result<{ kind: string }>> {
  const parsed = planWorkoutSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { day_id, choice } = parsed.data;
  const day = await ownDay(ctx, day_id);
  if (!day) return fail("That day no longer exists.");

  let type: WorkoutType = "strength";
  if (choice.kind === "template") {
    const tpl = await ctx.db
      .from("workout_templates")
      .select("id, workout_template_items(deleted_at, exercises(type))")
      .eq("id", choice.template_id)
      .eq("user_id", ctx.userId)
      .is("deleted_at", null)
      .maybeSingle();
    if (tpl.error) return dbFail(tpl.error);
    if (!tpl.data) return fail("That workout template no longer exists.");
    type = dominantWorkoutType(
      (tpl.data.workout_template_items ?? []).flatMap((i) =>
        i.deleted_at === null && i.exercises ? [i.exercises.type] : [],
      ),
    );
  }

  const cleared = await clearPlannedWorkouts(ctx, day_id);
  if (!cleared.ok) return cleared;

  if (choice.kind === "template") {
    const { error } = await ctx.db.from("workouts").insert({
      user_id: ctx.userId,
      day_id,
      template_id: choice.template_id,
      is_planned: true,
      type,
    });
    if (error) return dbFail(error, "Could not plan the workout.");
  }

  const nextStatus = choice.kind === "rest" ? "rest_day" : day.gym_status === "rest_day" ? null : day.gym_status;
  if (nextStatus !== day.gym_status) {
    const { error } = await ctx.db
      .from("days")
      .update({ gym_status: nextStatus, gym_skip_reason: null })
      .eq("id", day_id)
      .eq("user_id", ctx.userId);
    if (error) return dbFail(error, "Could not save the rest day.");
  }
  return ok({ kind: choice.kind });
}

/**
 * Starts today's planned workout: it becomes the real workout (not planned, started now), keeps its template,
 * and marks the day "went" when no gym status was set. Idempotent: the conversion is one conditional update
 * (only while still planned), so a repeat or concurrent call never inserts a second workout; it returns the
 * same workout id.
 */
export async function startPlannedWorkout(ctx: ServiceContext, id: unknown): Promise<Result<{ id: string }>> {
  const idParsed = idSchema.safeParse(id);
  if (!idParsed.success) return fail("Unknown workout");
  const { day } = await getOrCreateToday(ctx);
  const { data, error } = await ctx.db
    .from("workouts")
    .update({ is_planned: false, started_at: new Date().toISOString(), ended_at: null })
    .eq("id", idParsed.data)
    .eq("user_id", ctx.userId)
    .eq("day_id", day.id)
    .eq("is_planned", true)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();
  if (error) return dbFail(error, "Could not start the workout.");
  if (!data) {
    // Already started (double tap, retry): hand back the same workout.
    const { data: started, error: readError } = await ctx.db
      .from("workouts")
      .select("id")
      .eq("id", idParsed.data)
      .eq("user_id", ctx.userId)
      .eq("day_id", day.id)
      .eq("is_planned", false)
      .is("deleted_at", null)
      .maybeSingle();
    if (readError) return dbFail(readError, "Could not start the workout.");
    if (started) return ok({ id: started.id });
    return fail("That planned workout is not on today's plan any more.");
  }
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

// ---------------------------------------------------------------- meals (FR-PLAN-4)

/** Planned meals of a day that have at least one item, in meal-type order. */
export async function listPlannedMeals(ctx: ServiceContext, dayId: string): Promise<PlannedMeal[]> {
  const { data, error } = await ctx.db
    .from("meals")
    .select("id, type, created_at, meal_items(id, name, kcal, protein_g, deleted_at, created_at)")
    .eq("user_id", ctx.userId)
    .eq("day_id", dayId)
    .eq("is_planned", true)
    .is("deleted_at", null)
    .order("created_at");
  if (error) throw new ServiceError("Could not load planned meals", error.code);
  const order: MealType[] = ["breakfast", "lunch", "snack", "dinner", "drink"];
  return (data ?? [])
    .map((m) => ({
      id: m.id,
      type: m.type as MealType,
      items: (m.meal_items ?? [])
        .filter((i) => i.deleted_at === null)
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map((i) => ({ id: i.id, name: i.name, kcal: Number(i.kcal), protein_g: Number(i.protein_g) })),
    }))
    .filter((m) => m.items.length > 0)
    .sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
}

/** Adds one serving of a My Foods item to the day's planned meal of that type (created on first use). */
export async function addPlannedMealItem(ctx: ServiceContext, input: unknown): Promise<Result<PlannedMealItem>> {
  const parsed = planMealItemSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { day_id, type, food_id } = parsed.data;
  if (!(await ownDay(ctx, day_id))) return fail("That day no longer exists.");

  const food = await ctx.db
    .from("foods")
    .select("id, name, kcal, protein_g, carbs_g, fat_g")
    .eq("id", food_id)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (food.error) return dbFail(food.error);
  if (!food.data) return fail("That food is no longer in My Foods.");

  const existing = await ctx.db
    .from("meals")
    .select("id")
    .eq("user_id", ctx.userId)
    .eq("day_id", day_id)
    .eq("type", type)
    .eq("is_planned", true)
    .is("deleted_at", null)
    .order("created_at")
    .limit(1)
    .maybeSingle();
  if (existing.error) return dbFail(existing.error);
  let mealId = existing.data?.id;
  if (!mealId) {
    const created = await ctx.db
      .from("meals")
      .insert({ user_id: ctx.userId, day_id, type, is_planned: true })
      .select("id")
      .single();
    if (created.error || !created.data) return dbFail(created.error, "Could not plan the meal.");
    mealId = created.data.id;
  }

  const f = food.data;
  const { data, error } = await ctx.db
    .from("meal_items")
    .insert({
      user_id: ctx.userId,
      meal_id: mealId,
      food_id: f.id,
      name: f.name,
      quantity: 1,
      kcal: f.kcal,
      protein_g: f.protein_g,
      carbs_g: f.carbs_g,
      fat_g: f.fat_g,
    })
    .select("id, name, kcal, protein_g")
    .single();
  if (error || !data) return dbFail(error, "Could not plan the meal.");
  return ok({ id: data.id, name: data.name, kcal: Number(data.kcal), protein_g: Number(data.protein_g) });
}

/** Soft delete / restore of an item on a planned meal only (eaten meals are edited on the meal screen). */
async function setPlannedItemDeleted(
  ctx: ServiceContext,
  id: unknown,
  deleted: boolean,
): Promise<Result<{ id: string }>> {
  const idParsed = idSchema.safeParse(id);
  if (!idParsed.success) return fail("Unknown item");
  const item = await ctx.db
    .from("meal_items")
    .select("id, meals!inner(is_planned)")
    .eq("id", idParsed.data)
    .eq("user_id", ctx.userId)
    .eq("meals.is_planned", true)
    .maybeSingle();
  if (item.error) return dbFail(item.error);
  if (!item.data) return fail("That planned item no longer exists.");
  const { error } = await ctx.db
    .from("meal_items")
    .update({ deleted_at: deleted ? new Date().toISOString() : null })
    .eq("id", idParsed.data)
    .eq("user_id", ctx.userId);
  if (error) return dbFail(error);
  return ok({ id: idParsed.data });
}

export const removePlannedMealItem = (ctx: ServiceContext, id: unknown) => setPlannedItemDeleted(ctx, id, true);
export const restorePlannedMealItem = (ctx: ServiceContext, id: unknown) => setPlannedItemDeleted(ctx, id, false);

// ---------------------------------------------------------------- time blocks (FR-PLAN-5)

/** Moves or resizes a task's planned block. */
export async function rescheduleTask(
  ctx: ServiceContext,
  id: unknown,
  input: unknown,
): Promise<Result<{ id: string; planned_start: string; planned_end: string }>> {
  const idParsed = idSchema.safeParse(id);
  if (!idParsed.success) return fail("Unknown task");
  const parsed = rescheduleSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { data, error } = await ctx.db
    .from("tasks")
    .update(parsed.data)
    .eq("id", idParsed.data)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();
  if (error) return dbFail(error, "Could not move the task.");
  if (!data) return fail("That task no longer exists.");
  return ok({ id: data.id, ...parsed.data });
}
