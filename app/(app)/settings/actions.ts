"use server";

import { refresh } from "next/cache";
import { getUserContext } from "@/lib/services/context";
import { categories, exercises, foods, habits, spendCategories, trackers } from "@/lib/services/libraries";
import { updateProfile } from "@/lib/services/profile";
import type { Result } from "@/lib/services/result";
import * as templates from "@/lib/services/templates";

/** Thin server actions over lib/services: validate there, refresh the page data here. */
async function run<T>(fn: (ctx: Awaited<ReturnType<typeof getUserContext>>) => Promise<Result<T>>): Promise<Result<T>> {
  const ctx = await getUserContext();
  const result = await fn(ctx);
  if (result.ok) refresh();
  return result;
}

export async function saveProfile(input: unknown) {
  return run((ctx) => updateProfile(ctx, input));
}

export async function createCategory(input: unknown) {
  return run((ctx) => categories.create(ctx, input));
}
export async function updateCategory(id: string, input: unknown) {
  return run((ctx) => categories.update(ctx, id, input));
}
export async function deleteCategory(id: string) {
  return run((ctx) => categories.softDelete(ctx, id));
}
export async function restoreCategory(id: string) {
  return run((ctx) => categories.restore(ctx, id));
}

export async function createSpendCategory(input: unknown) {
  return run((ctx) => spendCategories.create(ctx, input));
}
export async function updateSpendCategory(id: string, input: unknown) {
  return run((ctx) => spendCategories.update(ctx, id, input));
}
export async function deleteSpendCategory(id: string) {
  return run((ctx) => spendCategories.softDelete(ctx, id));
}
export async function restoreSpendCategory(id: string) {
  return run((ctx) => spendCategories.restore(ctx, id));
}

export async function createExercise(input: unknown) {
  return run((ctx) => exercises.create(ctx, input));
}
export async function updateExercise(id: string, input: unknown) {
  return run((ctx) => exercises.update(ctx, id, input));
}
export async function deleteExercise(id: string) {
  return run((ctx) => exercises.softDelete(ctx, id));
}
export async function restoreExercise(id: string) {
  return run((ctx) => exercises.restore(ctx, id));
}

export async function createFood(input: unknown) {
  return run((ctx) => foods.create(ctx, input));
}
export async function updateFood(id: string, input: unknown) {
  return run((ctx) => foods.update(ctx, id, input));
}
export async function deleteFood(id: string) {
  return run((ctx) => foods.softDelete(ctx, id));
}
export async function restoreFood(id: string) {
  return run((ctx) => foods.restore(ctx, id));
}

export async function createHabit(input: unknown) {
  return run((ctx) => habits.create(ctx, input));
}
export async function updateHabit(id: string, input: unknown) {
  return run((ctx) => habits.update(ctx, id, input));
}
export async function deleteHabit(id: string) {
  return run((ctx) => habits.softDelete(ctx, id));
}
export async function restoreHabit(id: string) {
  return run((ctx) => habits.restore(ctx, id));
}

export async function createTracker(input: unknown) {
  return run((ctx) => trackers.create(ctx, input));
}
export async function updateTracker(id: string, input: unknown) {
  return run((ctx) => trackers.update(ctx, id, input));
}
export async function deleteTracker(id: string) {
  return run((ctx) => trackers.softDelete(ctx, id));
}
export async function restoreTracker(id: string) {
  return run((ctx) => trackers.restore(ctx, id));
}
export async function createTemplate(input: unknown) {
  return run((ctx) => templates.createTemplate(ctx, input));
}
export async function updateTemplate(id: string, input: unknown) {
  return run((ctx) => templates.updateTemplate(ctx, id, input));
}
export async function deleteTemplate(id: string) {
  return run((ctx) => templates.deleteTemplate(ctx, id));
}
export async function restoreTemplate(id: string) {
  return run((ctx) => templates.restoreTemplate(ctx, id));
}
