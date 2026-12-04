import { z } from "zod";
import { wallClock } from "./day";

/**
 * Meal photo suggestions (FR-FOOD-8), pure parts: the Gemini request, parsing and validating its answer,
 * matching suggestions to My Foods, and the daily call window. The server-only service does the I/O.
 */

/** Default model: Gemini's stable free-tier Flash-Lite with image input (https://ai.google.dev/gemini-api/docs/models). */
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com";
export const GEMINI_TIMEOUT_MS = 10_000;
/** Calls per day, well inside the free tier. `GEMINI_DAILY_LIMIT` overrides it. */
export const DEFAULT_DAILY_LIMIT = 50;
/** Suggestions below this confidence start unticked in the review list. */
export const LOW_CONFIDENCE = 0.5;
/** When every suggestion is below this, the photo is treated as unreadable. */
export const MIN_USEFUL_CONFIDENCE = 0.3;
export const MAX_SUGGESTIONS = 12;

export const PHOTO_AI_PROMPT = [
  "You are a nutrition assistant for an Indian home cook's food diary.",
  "List each distinct food or drink visible in the photo. Typical items: roti, chapati, phulka, paratha, rice,",
  "jeera rice, dal, sambar, rasam, sabzi, curry, paneer, curd, raita, idli, dosa, upma, poha, chutney, pickle,",
  "papad, salad, egg, chicken, fish, fruit, chai, coffee, lassi. Use common Indian English names.",
  "Estimate the portion actually on the plate with household measures (for example: 2 rotis, 1 katori dal,",
  "1 cup rice, 1 bowl sabzi, 1 glass) and estimate calories and macros for that portion, assuming home-style",
  "cooking with a moderate amount of oil or ghee.",
  "confidence is 0 to 1: how sure you are about the item and its portion together.",
  "If the photo shows no food, return an empty items array.",
  'Answer only with JSON: {"items":[{"name":string,"portion":string,"kcal":number,"protein_g":number,',
  '"carbs_g":number,"fat_g":number,"confidence":number}]}',
].join(" ");

/** Body of a `models/{model}:generateContent` call with one inline image and a JSON answer. */
export function buildGeminiRequest(image: { base64: string; mimeType: string }) {
  return {
    contents: [
      {
        role: "user",
        parts: [{ text: PHOTO_AI_PROMPT }, { inlineData: { mimeType: image.mimeType, data: image.base64 } }],
      },
    ],
    generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
  };
}

export function geminiUrl(baseUrl: string, model: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
}

// ---------------------------------------------------------------------------------------------- parsing

const num = (max: number) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v), z.number().finite().min(0).max(max));

const rawItemSchema = z.object({
  name: z.string().trim().min(1).max(80),
  portion: z
    .string()
    .trim()
    .max(60)
    .nullish()
    .transform((v) => v || null),
  kcal: num(5000),
  protein_g: num(500),
  carbs_g: num(1000).nullish().catch(null),
  fat_g: num(500).nullish().catch(null),
  confidence: num(1).catch(0.5),
});

export type PhotoSuggestion = {
  name: string;
  portion: string | null;
  kcal: number;
  protein_g: number;
  carbs_g: number | null;
  fat_g: number | null;
  confidence: number;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Removes a ```json fence if the model added one. */
function stripFence(text: string): string {
  const m = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/i.exec(text);
  return m ? m[1]! : text;
}

/**
 * Reads a generateContent response into validated suggestions. Items that do not validate are dropped, not
 * fatal; a missing or non-JSON answer is an error.
 */
export function parseGeminiResponse(body: unknown): { ok: true; items: PhotoSuggestion[] } | { ok: false } {
  const parts = (body as { candidates?: { content?: { parts?: { text?: unknown }[] } }[] } | null)?.candidates?.[0]
    ?.content?.parts;
  const text = (parts ?? [])
    .map((p) => (typeof p?.text === "string" ? p.text : ""))
    .join("")
    .trim();
  if (!text) return { ok: false };
  let json: unknown;
  try {
    json = JSON.parse(stripFence(text));
  } catch {
    return { ok: false };
  }
  const list = Array.isArray(json) ? json : (json as { items?: unknown } | null)?.items;
  if (!Array.isArray(list)) return { ok: false };
  const items: PhotoSuggestion[] = [];
  for (const raw of list) {
    const parsed = rawItemSchema.safeParse(raw);
    if (!parsed.success) continue;
    const i = parsed.data;
    items.push({
      name: i.name,
      portion: i.portion,
      kcal: Math.round(i.kcal),
      protein_g: round1(i.protein_g),
      carbs_g: i.carbs_g == null ? null : round1(i.carbs_g),
      fat_g: i.fat_g == null ? null : round1(i.fat_g),
      confidence: round1(i.confidence),
    });
    if (items.length >= MAX_SUGGESTIONS) break;
  }
  return { ok: true, items };
}

// ---------------------------------------------------------------------------------------------- My Foods

export function normalizeFoodName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\(.*?\)/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
    .join(" ");
}

type FoodLike = {
  id: string;
  name: string;
  kcal: number;
  protein_g: number;
  carbs_g: number | null;
  fat_g: number | null;
  serving_desc?: string | null;
};

/**
 * The My Foods entry that a suggestion names: the same normalized name, or every word of the shorter name in
 * the longer one (e.g. "dal" ↔ "Dal tadka", "roti" ↔ "Rotis"). Exact matches win, then the shortest name.
 */
export function matchMyFood<F extends FoodLike>(name: string, foods: readonly F[]): F | null {
  const target = normalizeFoodName(name);
  if (!target) return null;
  const targetWords = target.split(" ");
  let best: { food: F; score: number } | null = null;
  for (const food of foods) {
    const n = normalizeFoodName(food.name);
    if (!n) continue;
    let score = 0;
    if (n === target) score = 1000;
    else {
      const words = n.split(" ");
      const [short, long] = words.length <= targetWords.length ? [words, targetWords] : [targetWords, words];
      if (short.every((w) => long.includes(w))) score = 100 - Math.abs(words.length - targetWords.length) * 10;
    }
    if (
      score > 0 &&
      (!best || score > best.score || (score === best.score && food.name.length < best.food.name.length))
    )
      best = { food, score };
  }
  return best?.food ?? null;
}

export type ReviewSuggestion = PhotoSuggestion & {
  /** My Foods entry the suggestion matched; its values replace the estimate. */
  food_id: string | null;
  /** Ticked by default unless the model was unsure. */
  selected: boolean;
};

/** Suggestions ready for the review list: My Foods values where a name matches, low confidence unticked. */
export function toReviewList(items: PhotoSuggestion[], foods: readonly FoodLike[]): ReviewSuggestion[] {
  return items.map((item) => {
    const food = matchMyFood(item.name, foods);
    const base = food
      ? {
          ...item,
          name: food.name,
          portion: food.serving_desc ?? item.portion,
          kcal: Number(food.kcal),
          protein_g: Number(food.protein_g),
          carbs_g: food.carbs_g == null ? null : Number(food.carbs_g),
          fat_g: food.fat_g == null ? null : Number(food.fat_g),
        }
      : item;
    return { ...base, food_id: food?.id ?? null, selected: item.confidence >= LOW_CONFIDENCE };
  });
}

/** True when nothing useful came back: no items, or every item below the useful confidence. */
export function isUnreadable(items: PhotoSuggestion[]): boolean {
  return items.length === 0 || items.every((i) => i.confidence < MIN_USEFUL_CONFIDENCE);
}

/** Meal item name for a suggestion: "Dal (1 katori)", at most 80 characters. */
export function itemNameFor(s: { name: string; portion: string | null; food_id?: string | null }): string {
  const name = s.portion && !s.food_id ? `${s.name} (${s.portion})` : s.name;
  return name.length <= 80 ? name : s.name.slice(0, 80);
}

// ---------------------------------------------------------------------------------------------- daily budget

/** Gemini's free-tier daily quotas reset at midnight Pacific time, so the call budget follows that calendar. */
export const QUOTA_TIME_ZONE = "America/Los_Angeles";

/** The budget day an instant counts toward. */
export function usageDay(now: Date = new Date()): string {
  return wallClock(now, QUOTA_TIME_ZONE).date;
}

/** Positive integer limit from `GEMINI_DAILY_LIMIT`, else the default. */
export function dailyLimit(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_DAILY_LIMIT;
}

/** Friendly reasons a suggestion did not run; logging always continues by hand. */
export const PHOTO_AI_MESSAGES = {
  disabled: "Photo suggestions are off. Add items by hand.",
  notConfigured: "Photo suggestions are not set up. Add items by hand.",
  limit: "Today's photo suggestions are used up. Add items by hand; they're back tomorrow.",
  quota: "The suggestion service is busy right now. Add items by hand or try again later.",
  timeout: "Suggestions took too long. Add items by hand or try again.",
  failed: "Could not get suggestions for this photo. Add items by hand.",
  unreadable: "Couldn't tell what's in this photo. Add items by hand.",
  noPhoto: "That photo is not available yet. Try again once it has uploaded.",
} as const;

/** Maps an HTTP status from Gemini to a message key. */
export function messageForStatus(status: number): keyof typeof PHOTO_AI_MESSAGES {
  if (status === 429) return "quota";
  if (status === 401 || status === 403) return "notConfigured";
  return "failed";
}
