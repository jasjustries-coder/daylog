"use server";

import { refresh } from "next/cache";
import { getUserContext, type ServiceContext } from "@/lib/services/context";
import * as foodSearch from "@/lib/services/food-search";
import * as meals from "@/lib/services/meals";
import * as metrics from "@/lib/services/metrics";
import * as photos from "@/lib/services/photos";
import type { Result } from "@/lib/services/result";
import { runLogged } from "../_actions/logged";

/** Thin server actions over lib/services/meals and photos: validation lives there, page data refreshes here. */
async function run<T>(fn: (ctx: ServiceContext) => Promise<Result<T>>, refreshPage = true): Promise<Result<T>> {
  const ctx = await getUserContext();
  const result = await fn(ctx);
  if (result.ok && refreshPage) refresh();
  return result;
}

/** Returns only what the client needs to route and upload: the meal id and the owner folder. */
export async function createMealAction(input: unknown = {}, meta?: unknown) {
  return runLogged(
    "meal.create",
    meta,
    async (ctx, op) => {
      const r = await meals.createMeal(ctx, input, { id: op.id, at: op.at });
      return r.ok ? { ok: true as const, data: { id: r.data.id, userId: r.data.user_id } } : r;
    },
    { refresh: false },
  );
}
export async function updateMealAction(id: string, input: unknown) {
  return run((ctx) => meals.updateMeal(ctx, id, input));
}
export async function deleteMealAction(id: string) {
  return run((ctx) => meals.softDeleteMeal(ctx, id), false);
}
export async function restoreMealAction(id: string) {
  return run((ctx) => meals.restoreMeal(ctx, id));
}
export async function purgeMealAction(id: string) {
  return run((ctx) => meals.purgeDeletedMeal(ctx, id), false);
}

export async function addItemAction(mealId: string, input: unknown, meta?: unknown) {
  return runLogged("item.add", meta, (ctx, op) => meals.addItem(ctx, mealId, input, { id: op.id }));
}
export async function updateItemAction(itemId: string, input: unknown, meta?: unknown) {
  return runLogged("item.update", meta, (ctx) => meals.updateItem(ctx, itemId, input));
}
export async function scaleItemAction(itemId: string, scale: number, meta?: unknown) {
  return runLogged("item.scale", meta, (ctx) => meals.scaleItem(ctx, itemId, scale));
}
export async function deleteItemAction(itemId: string) {
  return run((ctx) => meals.softDeleteItem(ctx, itemId));
}
export async function restoreItemAction(itemId: string) {
  return run((ctx) => meals.restoreItem(ctx, itemId));
}
export async function addFoodAction(mealId: string, foodId: string, scale = 1) {
  return run((ctx) => meals.addFoodToMeal(ctx, mealId, foodId, scale));
}
export async function saveItemToFoodsAction(itemId: string) {
  return run(async (ctx) => {
    const r = await meals.saveItemToFoods(ctx, itemId);
    return r.ok ? { ok: true as const, data: { id: r.data.id, name: r.data.name } } : r;
  });
}
export async function saveComboAction(mealId: string, name: string) {
  return run(async (ctx) => {
    const r = await meals.saveMealAsCombo(ctx, mealId, name);
    return r.ok ? { ok: true as const, data: { id: r.data.id, name: r.data.name } } : r;
  });
}

export async function recordPhotoAction(input: unknown) {
  return run((ctx) => photos.recordPhoto(ctx, input), false);
}
export async function deletePhotoAction(id: string) {
  return run((ctx) => photos.softDeletePhoto(ctx, id));
}
export async function restorePhotoAction(id: string) {
  return run((ctx) => photos.restorePhoto(ctx, id));
}
export async function purgePhotoAction(id: string) {
  return run((ctx) => photos.purgePhoto(ctx, id), false);
}
export async function sweepDeletedPhotosAction() {
  return run((ctx) => photos.sweepDeletedPhotos(ctx), false);
}

// ---------------------------------------------------------------- food search (FR-FOOD-5)

/** My Foods then Open Food Facts. A read: no refresh. */
export async function searchFoodsAction(query: string) {
  const ctx = await getUserContext();
  return foodSearch.searchFoods(ctx, query);
}
export async function addOffFoodAction(mealId: string, input: unknown) {
  return run((ctx) => foodSearch.addOffFoodToMeal(ctx, mealId, input));
}
export async function saveOffFoodAction(input: unknown) {
  return run(async (ctx) => {
    const r = await foodSearch.saveOffFood(ctx, input);
    return r.ok
      ? { ok: true as const, data: { id: r.data.food.id, name: r.data.food.name, existed: r.data.existed } }
      : r;
  });
}

// ---------------------------------------------------------------- water (FR-FOOD-6)

export async function addWaterAction(dayId: string, deltaMl: number, meta?: unknown) {
  return runLogged("water.add", meta, (ctx) => metrics.addWater(ctx, dayId, deltaMl));
}
/** Quick add: today's day is resolved on the server (from the op time when replayed offline). */
export async function addWaterTodayAction(deltaMl: number, meta?: unknown) {
  return runLogged("water.today", meta, (ctx, op) => metrics.addWaterToday(ctx, deltaMl, { at: op.at }));
}
