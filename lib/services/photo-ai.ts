import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import {
  buildGeminiRequest,
  DEFAULT_GEMINI_BASE_URL,
  DEFAULT_GEMINI_MODEL,
  dailyLimit,
  GEMINI_TIMEOUT_MS,
  geminiUrl,
  isUnreadable,
  itemNameFor,
  messageForStatus,
  parseGeminiResponse,
  PHOTO_AI_MESSAGES,
  portionHintSchema,
  toReviewList,
  usageDay,
  type ReviewSuggestion,
} from "@/lib/photo-ai";
import { PHOTO_BUCKET } from "@/lib/photos/paths";
import { idSchema } from "@/lib/schemas/settings";
import type { ServiceContext } from "./context";
import { foods } from "./libraries";
import { addFoodToMeal, addItem } from "./meals";
import { dbFail, fail, fromZodError, ok, type Result } from "./result";

/**
 * Meal photo suggestions (FR-FOOD-8). The server sends the stored, already compressed photo to Google Gemini's
 * free tier and returns a review list; nothing is saved until the owner confirms. Any failure (no key, switched
 * off, daily budget used, quota, 10 s timeout, unreadable photo) returns a friendly message so logging by hand
 * carries on. `GEMINI_BASE_URL` points tests at a local fixture server.
 */

export type PhotoAiStatus = { configured: boolean; enabled: boolean };

export function isPhotoAiConfigured(): boolean {
  return !!process.env.GEMINI_API_KEY;
}

export async function getPhotoAiStatus(ctx: ServiceContext): Promise<PhotoAiStatus> {
  const configured = isPhotoAiConfigured();
  if (!configured) return { configured, enabled: false };
  const { data } = await ctx.db.from("profiles").select("photo_ai_enabled").eq("id", ctx.userId).maybeSingle();
  return { configured, enabled: data?.photo_ai_enabled ?? true };
}

export async function setPhotoAiEnabled(ctx: ServiceContext, enabled: unknown): Promise<Result<{ enabled: boolean }>> {
  const parsed = z.boolean().safeParse(enabled);
  if (!parsed.success) return fail("Pick on or off.");
  const { error } = await ctx.db.from("profiles").update({ photo_ai_enabled: parsed.data }).eq("id", ctx.userId);
  if (error) return dbFail(error, "Could not save the setting.");
  return ok({ enabled: parsed.data });
}

export type MealSuggestions = {
  photo_id: string;
  meal_id: string;
  items: ReviewSuggestion[];
  /** Set when nothing useful came back; the list is then empty. */
  message: string | null;
};

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

function toBase64(bytes: ArrayBuffer): string {
  return Buffer.from(bytes).toString("base64");
}

/**
 * Suggests meal items for one meal photo. A read: it never writes meal items. `hint` is the optional "How much?"
 * total for the plate ({ amount, unit }); every call, re-estimates included, counts toward the daily budget.
 */
export async function suggestMealItems(
  ctx: ServiceContext,
  photoId: unknown,
  hint?: unknown,
  { fetchImpl = fetch, now = new Date() }: { fetchImpl?: FetchLike; now?: Date } = {},
): Promise<Result<MealSuggestions>> {
  const id = idSchema.safeParse(photoId);
  if (!id.success) return fail("Unknown photo");
  const portion = portionHintSchema.nullish().safeParse(hint);
  if (!portion.success) return fail(PHOTO_AI_MESSAGES.badHint);

  const status = await getPhotoAiStatus(ctx);
  if (!status.configured) return fail(PHOTO_AI_MESSAGES.notConfigured);
  if (!status.enabled) return fail(PHOTO_AI_MESSAGES.disabled);

  const { data: photo, error } = await ctx.db
    .from("photos")
    .select("id, entity_type, entity_id, storage_path")
    .eq("id", id.data)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) return dbFail(error);
  if (!photo || photo.entity_type !== "meal") return fail("That meal photo no longer exists.");

  const file = await ctx.db.storage.from(PHOTO_BUCKET).download(photo.storage_path);
  if (file.error || !file.data) return fail(PHOTO_AI_MESSAGES.noPhoto);

  const limit = dailyLimit(process.env.GEMINI_DAILY_LIMIT);
  const hit = await ctx.db.rpc("photo_ai_hit", { p_user_id: ctx.userId, p_day: usageDay(now), p_limit: limit });
  if (hit.error) return dbFail(hit.error, PHOTO_AI_MESSAGES.failed);
  if (!hit.data?.[0]?.allowed) return fail(PHOTO_AI_MESSAGES.limit);

  const mimeType = photo.storage_path.endsWith(".jpg") ? "image/jpeg" : "image/webp";
  const base = process.env.GEMINI_BASE_URL || DEFAULT_GEMINI_BASE_URL;
  const model = process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
  let body: unknown;
  try {
    const res = await fetchImpl(geminiUrl(base, model), {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
      body: JSON.stringify(
        buildGeminiRequest({ base64: toBase64(await file.data.arrayBuffer()), mimeType }, portion.data),
      ),
      signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) return fail(PHOTO_AI_MESSAGES[messageForStatus(res.status)]);
    body = await res.json();
  } catch (e) {
    const name = (e as { name?: string })?.name;
    return fail(PHOTO_AI_MESSAGES[name === "TimeoutError" || name === "AbortError" ? "timeout" : "failed"]);
  }

  const parsed = parseGeminiResponse(body);
  if (!parsed.ok) return fail(PHOTO_AI_MESSAGES.failed);
  if (isUnreadable(parsed.items)) {
    return ok({ photo_id: photo.id, meal_id: photo.entity_id, items: [], message: PHOTO_AI_MESSAGES.unreadable });
  }
  const library = await foods.list(ctx);
  return ok({
    photo_id: photo.id,
    meal_id: photo.entity_id,
    items: toReviewList(parsed.items, library, portion.data),
    message: null,
  });
}

const confirmedItemSchema = z.object({
  name: z.string().trim().min(1).max(80),
  portion: z.string().trim().max(60).nullish(),
  /** Set only when the My Foods values are used unchanged. */
  food_id: z.uuid().nullish(),
  kcal: z.number().min(0).max(20000),
  protein_g: z.number().min(0).max(2000),
  carbs_g: z.number().min(0).max(2000).nullish(),
  fat_g: z.number().min(0).max(2000).nullish(),
});
const confirmedListSchema = z.array(confirmedItemSchema).min(1, "Tick at least one item").max(20);
export type ConfirmedSuggestion = z.input<typeof confirmedItemSchema>;

/** Adds the suggestions the owner confirmed as meal items: My Foods copies where matched, else custom items. */
export async function addSuggestedItems(
  ctx: ServiceContext,
  mealId: unknown,
  input: unknown,
): Promise<Result<{ added: number }>> {
  const parsed = confirmedListSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  let added = 0;
  for (const item of parsed.data) {
    const result = item.food_id
      ? await addFoodToMeal(ctx, mealId, item.food_id, 1)
      : await addItem(ctx, mealId, {
          name: itemNameFor({ name: item.name, portion: item.portion ?? null }),
          quantity: 1,
          kcal: item.kcal,
          protein_g: item.protein_g,
          carbs_g: item.carbs_g ?? null,
          fat_g: item.fat_g ?? null,
        });
    if (!result.ok) return added > 0 ? fail(`Added ${added}; then: ${result.error}`) : result;
    added++;
  }
  return ok({ added });
}
