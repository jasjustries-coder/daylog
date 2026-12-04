import "server-only";

import { wallClock } from "@/lib/day";
import {
  dayTimeToInstant,
  formatTime24,
  mealTypeForHour,
  perServing,
  scaleNutrition,
  sumNutrition,
  type MealType,
  type Nutrition,
} from "@/lib/meals";
import { comboNameSchema, createMealSchema, mealItemSchema, scaleSchema, updateMealSchema } from "@/lib/schemas/meals";
import { idSchema } from "@/lib/schemas/settings";
import type { Tables } from "@/lib/supabase/database.types";
import type { ServiceContext } from "./context";
import { dayOfInstant, ensureLoggableDay, setDayStatusInProgress, type Day } from "./days";
import type { Food } from "./libraries";
import { listPhotos, purgeEntityPhotos, signPhotos, type SignedPhoto } from "./photos";
import { getProfile, type Profile } from "./profile";
import { dbFail, fail, fromZodError, ok, ServiceError, type Result } from "./result";

/** Meals and their items (FR-FOOD-1–3). Item values are copied, never referenced (food_id is kept for stats). */
export type Meal = Tables<"meals">;
export type MealItem = Tables<"meal_items">;

export type MealSummary = {
  id: string;
  type: MealType;
  time: string | null;
  kcal: number;
  protein_g: number;
  itemCount: number;
  thumbUrl: string | null;
};

export type MealDetail = {
  meal: Meal;
  date: string;
  time: string | null;
  items: MealItem[];
  photos: SignedPhoto[];
};

const ITEM_FIELDS =
  "id, user_id, meal_id, food_id, name, quantity, kcal, protein_g, carbs_g, fat_g, created_at, updated_at, deleted_at";

function parseId(id: unknown): string | null {
  const parsed = idSchema.safeParse(id);
  return parsed.success ? parsed.data : null;
}

async function liveMeal(ctx: ServiceContext, mealId: string): Promise<Meal | null> {
  const { data, error } = await ctx.db
    .from("meals")
    .select("*")
    .eq("id", mealId)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new ServiceError("Could not load the meal", error.code);
  return data;
}

/** The live item plus its (live) meal, or null. */
async function liveItem(ctx: ServiceContext, itemId: string): Promise<(MealItem & { day_id: string }) | null> {
  const { data, error } = await ctx.db
    .from("meal_items")
    .select(`${ITEM_FIELDS}, meals!inner(day_id, deleted_at)`)
    .eq("id", itemId)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .is("meals.deleted_at", null)
    .maybeSingle();
  if (error) throw new ServiceError("Could not load the item", error.code);
  if (!data) return null;
  const { meals, ...item } = data as MealItem & { meals: { day_id: string } };
  return { ...item, day_id: meals.day_id };
}

// ---------------------------------------------------------------------------------------------- reads

/** Today's (or any day's) meals with totals and the first photo's thumbnail, by time eaten. */
export async function listMealsForDay(ctx: ServiceContext, dayId: string, timeZone: string): Promise<MealSummary[]> {
  const { data, error } = await ctx.db
    .from("meals")
    .select("id, type, eaten_at, created_at, meal_items(kcal, protein_g, deleted_at)")
    .eq("user_id", ctx.userId)
    .eq("day_id", dayId)
    .eq("is_planned", false)
    .is("deleted_at", null)
    .order("eaten_at", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: true });
  if (error) throw new ServiceError("Could not load meals", error.code);
  const meals = data ?? [];
  const photos = await signPhotos(
    ctx,
    await listPhotos(
      ctx,
      "meal",
      meals.map((m) => m.id),
    ),
  );
  const firstThumb = new Map<string, string | null>();
  for (const p of photos) if (!firstThumb.has(p.entityId)) firstThumb.set(p.entityId, p.thumbUrl);
  return meals.map((m) => {
    const items = (m.meal_items ?? []).filter((i) => i.deleted_at === null);
    const totals = sumNutrition(items.map((i) => ({ ...i, carbs_g: null, fat_g: null })));
    return {
      id: m.id,
      type: m.type as MealType,
      time: m.eaten_at ? formatTime24(m.eaten_at, timeZone) : null,
      kcal: totals.kcal,
      protein_g: totals.protein_g,
      itemCount: items.length,
      thumbUrl: firstThumb.get(m.id) ?? null,
    };
  });
}

export async function getMealDetail(ctx: ServiceContext, id: unknown): Promise<MealDetail | null> {
  const mealId = parseId(id);
  if (!mealId) return null;
  const meal = await liveMeal(ctx, mealId);
  if (!meal) return null;
  const [profile, day, items, photos] = await Promise.all([
    getProfile(ctx),
    ctx.db.from("days").select("date").eq("id", meal.day_id).eq("user_id", ctx.userId).single(),
    ctx.db
      .from("meal_items")
      .select(ITEM_FIELDS)
      .eq("user_id", ctx.userId)
      .eq("meal_id", mealId)
      .is("deleted_at", null)
      .order("created_at", { ascending: true }),
    listPhotos(ctx, "meal", [mealId]),
  ]);
  if (day.error || !day.data) throw new ServiceError("Could not load the meal's day", day.error?.code);
  if (items.error) throw new ServiceError("Could not load meal items", items.error.code);
  return {
    meal,
    date: day.data.date,
    time: meal.eaten_at ? formatTime24(meal.eaten_at, profile.timezone) : null,
    items: items.data ?? [],
    photos: await signPhotos(ctx, photos, true),
  };
}

// ---------------------------------------------------------------------------------------------- meals

/**
 * New meal on today, eaten now; the type is guessed from the local hour unless given (FR-FOOD-1). The API can
 * pass an earlier `date` to back-fill; the caller then sets the time with `updateMeal`.
 */
export async function createMeal(
  ctx: ServiceContext,
  input: unknown,
  opts: { date?: string; id?: string; at?: Date } = {},
): Promise<Result<Meal>> {
  const parsed = createMealSchema.safeParse(input ?? {});
  if (!parsed.success) return fromZodError(parsed.error);
  let day: Day;
  let profile: Profile;
  if (opts.date) {
    const resolved = await ensureLoggableDay(ctx, opts.date);
    if (!resolved.ok) return resolved;
    day = resolved.data;
    profile = await getProfile(ctx);
  } else {
    ({ day, profile } = await dayOfInstant(ctx, opts.at));
  }
  const now = opts.at ?? new Date();
  const type = parsed.data.type ?? mealTypeForHour(wallClock(now, profile.timezone).hour, profile.day_start_hour);
  const { data, error } = await ctx.db
    .from("meals")
    .insert({
      ...(opts.id ? { id: opts.id } : {}),
      user_id: ctx.userId,
      day_id: day.id,
      type,
      eaten_at: now.toISOString(),
    })
    .select("*")
    .single();
  if (error || !data) return dbFail(error, "Could not create the meal.");
  await setDayStatusInProgress(ctx, day.id);
  return ok(data);
}

export async function updateMeal(ctx: ServiceContext, id: unknown, input: unknown): Promise<Result<Meal>> {
  const mealId = parseId(id);
  if (!mealId) return fail("Unknown meal");
  const parsed = updateMealSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const meal = await liveMeal(ctx, mealId);
  if (!meal) return fail("That meal no longer exists.");
  const [profile, day] = await Promise.all([
    getProfile(ctx),
    ctx.db.from("days").select("date").eq("id", meal.day_id).eq("user_id", ctx.userId).single(),
  ]);
  if (day.error || !day.data) return dbFail(day.error);
  const eatenAt = dayTimeToInstant(day.data.date, parsed.data.time, profile.timezone, profile.day_start_hour);
  const { data, error } = await ctx.db
    .from("meals")
    .update({ type: parsed.data.type, eaten_at: eatenAt.toISOString(), note: parsed.data.note })
    .eq("id", mealId)
    .eq("user_id", ctx.userId)
    .select("*")
    .single();
  if (error || !data) return dbFail(error, "Could not save the meal.");
  return ok(data);
}

async function setMealDeleted(ctx: ServiceContext, id: unknown, deleted: boolean): Promise<Result<{ id: string }>> {
  const mealId = parseId(id);
  if (!mealId) return fail("Unknown meal");
  const { data, error } = await ctx.db
    .from("meals")
    .update({ deleted_at: deleted ? new Date().toISOString() : null })
    .eq("id", mealId)
    .eq("user_id", ctx.userId)
    .select("id")
    .maybeSingle();
  if (error) return dbFail(error);
  if (!data) return fail("That meal no longer exists.");
  return ok({ id: mealId });
}

export const softDeleteMeal = (ctx: ServiceContext, id: unknown) => setMealDeleted(ctx, id, true);
export const restoreMeal = (ctx: ServiceContext, id: unknown) => setMealDeleted(ctx, id, false);

/** After the undo window: deletes the photo files of a meal that is still deleted (PRD §5 Storage). */
export async function purgeDeletedMeal(ctx: ServiceContext, id: unknown): Promise<Result<null>> {
  const mealId = parseId(id);
  if (!mealId) return fail("Unknown meal");
  const { data, error } = await ctx.db
    .from("meals")
    .select("id")
    .eq("id", mealId)
    .eq("user_id", ctx.userId)
    .not("deleted_at", "is", null)
    .maybeSingle();
  if (error) return dbFail(error);
  if (!data) return ok(null); // Restored by Undo.
  return purgeEntityPhotos(ctx, "meal", mealId);
}

// ---------------------------------------------------------------------------------------------- items

export async function addItem(
  ctx: ServiceContext,
  mealId: unknown,
  input: unknown,
  opts: { id?: string } = {},
): Promise<Result<MealItem>> {
  const id = parseId(mealId);
  if (!id) return fail("Unknown meal");
  const parsed = mealItemSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const meal = await liveMeal(ctx, id);
  if (!meal) return fail("That meal no longer exists.");
  return insertItem(ctx, meal, { ...parsed.data, food_id: null, ...(opts.id ? { id: opts.id } : {}) });
}

async function insertItem(
  ctx: ServiceContext,
  meal: Meal,
  values: Nutrition & { name: string; quantity: number; food_id: string | null; id?: string },
): Promise<Result<MealItem>> {
  const { data, error } = await ctx.db
    .from("meal_items")
    .insert({ ...values, user_id: ctx.userId, meal_id: meal.id })
    .select(ITEM_FIELDS)
    .single();
  if (error || !data) return dbFail(error, "Could not add the item.");
  await setDayStatusInProgress(ctx, meal.day_id);
  return ok(data);
}

export async function updateItem(ctx: ServiceContext, itemId: unknown, input: unknown): Promise<Result<MealItem>> {
  const id = parseId(itemId);
  if (!id) return fail("Unknown item");
  const parsed = mealItemSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const item = await liveItem(ctx, id);
  if (!item) return fail("That item no longer exists.");
  const { data, error } = await ctx.db
    .from("meal_items")
    .update(parsed.data)
    .eq("id", id)
    .eq("user_id", ctx.userId)
    .select(ITEM_FIELDS)
    .single();
  if (error || !data) return dbFail(error, "Could not save the item.");
  return ok(data);
}

/** Sets the item to `scale` servings: per-serving values (totals ÷ quantity) × scale (FR-FOOD-3). */
export async function scaleItem(ctx: ServiceContext, itemId: unknown, scale: unknown): Promise<Result<MealItem>> {
  const id = parseId(itemId);
  if (!id) return fail("Unknown item");
  const s = scaleSchema.safeParse(scale);
  if (!s.success) return fail("Pick ×0.5, ×1, ×1.5 or ×2");
  const item = await liveItem(ctx, id);
  if (!item) return fail("That item no longer exists.");
  const values = scaleNutrition(perServing(item), s.data);
  const { data, error } = await ctx.db
    .from("meal_items")
    .update({ ...values, quantity: s.data })
    .eq("id", id)
    .eq("user_id", ctx.userId)
    .select(ITEM_FIELDS)
    .single();
  if (error || !data) return dbFail(error, "Could not scale the item.");
  return ok(data);
}

async function setItemDeleted(ctx: ServiceContext, itemId: unknown, deleted: boolean): Promise<Result<{ id: string }>> {
  const id = parseId(itemId);
  if (!id) return fail("Unknown item");
  const { data, error } = await ctx.db
    .from("meal_items")
    .update({ deleted_at: deleted ? new Date().toISOString() : null })
    .eq("id", id)
    .eq("user_id", ctx.userId)
    .select("id")
    .maybeSingle();
  if (error) return dbFail(error);
  if (!data) return fail("That item no longer exists.");
  return ok({ id });
}

export const softDeleteItem = (ctx: ServiceContext, id: unknown) => setItemDeleted(ctx, id, true);
export const restoreItem = (ctx: ServiceContext, id: unknown) => setItemDeleted(ctx, id, false);

// ---------------------------------------------------------------------------------------------- My Foods

/** One tap from My Foods: copies the food's values × scale into a new item and bumps its use count. */
export async function addFoodToMeal(
  ctx: ServiceContext,
  mealId: unknown,
  foodId: unknown,
  scale: unknown = 1,
): Promise<Result<MealItem>> {
  const mId = parseId(mealId);
  const fId = parseId(foodId);
  if (!mId || !fId) return fail("Unknown meal or food");
  const s = scaleSchema.safeParse(scale);
  if (!s.success) return fail("Pick ×0.5, ×1, ×1.5 or ×2");
  const meal = await liveMeal(ctx, mId);
  if (!meal) return fail("That meal no longer exists.");
  const { data: food, error } = await ctx.db
    .from("foods")
    .select("*")
    .eq("id", fId)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) return dbFail(error);
  if (!food) return fail("That food no longer exists.");
  const result = await insertItem(ctx, meal, {
    ...scaleNutrition(food, s.data),
    name: food.name,
    quantity: s.data,
    food_id: food.id,
  });
  if (result.ok) {
    // Single owner, so read-then-write is fine; a lost increment would only nudge the sort order.
    await ctx.db
      .from("foods")
      .update({ use_count: food.use_count + 1 })
      .eq("id", food.id)
      .eq("user_id", ctx.userId);
  }
  return result;
}

/** Saves one serving of an item (totals ÷ quantity) as a new My Foods entry. */
export async function saveItemToFoods(ctx: ServiceContext, itemId: unknown): Promise<Result<Food>> {
  const id = parseId(itemId);
  if (!id) return fail("Unknown item");
  const item = await liveItem(ctx, id);
  if (!item) return fail("That item no longer exists.");
  const { data, error } = await ctx.db
    .from("foods")
    .insert({ ...perServing(item), name: item.name, user_id: ctx.userId, is_combo: false, use_count: 1 })
    .select("*")
    .single();
  if (error || !data) return dbFail(error, "Could not save to My Foods.");
  return ok(data);
}

/** Saves the whole meal as one combo food with the summed values. */
export async function saveMealAsCombo(ctx: ServiceContext, mealId: unknown, name: unknown): Promise<Result<Food>> {
  const id = parseId(mealId);
  if (!id) return fail("Unknown meal");
  const n = comboNameSchema.safeParse(name);
  if (!n.success) return fromZodError(n.error);
  const meal = await liveMeal(ctx, id);
  if (!meal) return fail("That meal no longer exists.");
  const { data: items, error: itemsError } = await ctx.db
    .from("meal_items")
    .select("kcal, protein_g, carbs_g, fat_g")
    .eq("user_id", ctx.userId)
    .eq("meal_id", id)
    .is("deleted_at", null);
  if (itemsError) return dbFail(itemsError);
  if (!items || items.length === 0) return fail("Add an item before saving the meal.");
  const { data, error } = await ctx.db
    .from("foods")
    .insert({ ...sumNutrition(items), name: n.data, user_id: ctx.userId, is_combo: true, use_count: 1 })
    .select("*")
    .single();
  if (error || !data) return dbFail(error, "Could not save the meal to My Foods.");
  return ok(data);
}
