"use server";

import { refresh } from "next/cache";
import { getUserContext } from "@/lib/services/context";
import { getOrCreateToday } from "@/lib/services/days";
import * as photoAi from "@/lib/services/photo-ai";
import * as photos from "@/lib/services/photos";
import { ok } from "@/lib/services/result";

/** Photo of the day (FR-GYM-9) and meal photo suggestions (FR-FOOD-8). Thin wrappers over lib/services. */

/** Where a quick-add day photo goes: today's day (created if needed) and the owner's folder. */
export async function todayPhotoTargetAction() {
  const ctx = await getUserContext();
  const { day } = await getOrCreateToday(ctx);
  return ok({ dayId: day.id, userId: ctx.userId, date: day.date });
}

export async function setPhotoCaptionAction(id: string, caption: string | null) {
  const ctx = await getUserContext();
  const result = await photos.setPhotoCaption(ctx, id, caption);
  if (result.ok) refresh();
  return result;
}

/** A read: asks Gemini for a review list, optionally for a given total amount. Nothing is saved. */
export async function suggestMealItemsAction(photoId: string, hint?: { amount: number; unit: string } | null) {
  const ctx = await getUserContext();
  return photoAi.suggestMealItems(ctx, photoId, hint);
}

/** Adds the suggestions the owner kept. */
export async function addSuggestedItemsAction(mealId: string, items: unknown) {
  const ctx = await getUserContext();
  const result = await photoAi.addSuggestedItems(ctx, mealId, items);
  if (result.ok) refresh();
  return result;
}

export async function setPhotoAiEnabledAction(enabled: boolean) {
  const ctx = await getUserContext();
  const result = await photoAi.setPhotoAiEnabled(ctx, enabled);
  if (result.ok) refresh();
  return result;
}
