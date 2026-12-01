import "server-only";

import {
  isBarcode,
  normalizeBarcode,
  offDisplayName,
  offProductResponseToFood,
  offRequestUrl,
  offSearchToFoods,
  type OffFood,
} from "@/lib/openfoodfacts";
import { foodQuerySchema, offFoodSchema } from "@/lib/schemas/food-search";
import type { ServiceContext } from "./context";
import type { Food } from "./libraries";
import { addItem, type MealItem } from "./meals";
import { dbFail, fail, fromZodError, ok, ServiceError, type Result } from "./result";

/**
 * Food search (FR-FOOD-5): My Foods first, then Open Food Facts. Open Food Facts is called from the server
 * only (PRD §7), with a descriptive User-Agent and an 8-second timeout. `OFF_BASE_URL` points tests at a
 * local fixture server.
 */

export const OFF_USER_AGENT = "Daylog/1.0 (personal app)";
export const OFF_TIMEOUT_MS = 8000;
const OFF_PAGE_SIZE = 10;
const MY_FOODS_LIMIT = 10;

export type FoodSearchResult =
  | {
      source: "my_foods";
      id: string;
      name: string;
      serving_desc: string | null;
      kcal: number;
      protein_g: number;
      carbs_g: number | null;
      fat_g: number | null;
      barcode: string | null;
      is_combo: boolean;
    }
  | ({ source: "openfoodfacts" } & OffFood);

export type FoodSearchResponse = {
  query: string;
  /** True when the query was read as a barcode. */
  barcode: boolean;
  results: FoodSearchResult[];
  /** Set when Open Food Facts could not be reached; My Foods results are still returned. */
  offError: string | null;
};

export function offBaseUrl(): string {
  return (process.env.OFF_BASE_URL || "https://world.openfoodfacts.org").replace(/\/+$/, "");
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Open Food Facts by name (search) or barcode (product lookup). Never throws. */
export async function searchOpenFoodFacts(
  query: string,
  { fetchImpl = fetch, timeoutMs = OFF_TIMEOUT_MS }: { fetchImpl?: FetchLike; timeoutMs?: number } = {},
): Promise<Result<OffFood[]>> {
  const { url, barcode } = offRequestUrl(offBaseUrl(), query, OFF_PAGE_SIZE * 2);
  try {
    const res = await fetchImpl(url, {
      headers: { "User-Agent": OFF_USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    if (barcode && res.status === 404) return ok([]);
    if (!res.ok) return fail(`Open Food Facts is not answering right now (${res.status}). Try again later.`);
    const body: unknown = await res.json();
    if (barcode) {
      const food = offProductResponseToFood(body);
      return ok(food ? [food] : []);
    }
    return ok(offSearchToFoods(body, OFF_PAGE_SIZE));
  } catch (error) {
    const name = (error as { name?: string })?.name;
    if (name === "TimeoutError" || name === "AbortError") {
      return fail("Open Food Facts took too long to answer. Try again.");
    }
    return fail("Could not reach Open Food Facts. Check your connection and try again.");
  }
}

function myFoodResult(f: Food): FoodSearchResult {
  return {
    source: "my_foods",
    id: f.id,
    name: f.name,
    serving_desc: f.serving_desc,
    kcal: Number(f.kcal),
    protein_g: Number(f.protein_g),
    carbs_g: f.carbs_g == null ? null : Number(f.carbs_g),
    fat_g: f.fat_g == null ? null : Number(f.fat_g),
    barcode: f.barcode,
    is_combo: f.is_combo,
  };
}

/**
 * My Foods matches (name contains the query, or the same barcode; most used first) followed by Open Food Facts
 * results not already saved in My Foods. An Open Food Facts failure is reported in `offError`, not as a failure.
 */
export async function searchFoods(
  ctx: ServiceContext,
  query: unknown,
  opts: { fetchImpl?: FetchLike } = {},
): Promise<Result<FoodSearchResponse>> {
  const parsed = foodQuerySchema.safeParse(query);
  if (!parsed.success) return fromZodError(parsed.error);
  const q = parsed.data;
  const code = normalizeBarcode(q);
  const barcode = isBarcode(code);

  // Escape LIKE wildcards so "100%" matches literally.
  const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  let mine = ctx.db.from("foods").select("*").eq("user_id", ctx.userId).is("deleted_at", null);
  mine = barcode ? mine.eq("barcode", code) : mine.ilike("name", pattern);
  const [myFoods, off] = await Promise.all([
    mine.order("use_count", { ascending: false }).order("name", { ascending: true }).limit(MY_FOODS_LIMIT),
    searchOpenFoodFacts(q, opts),
  ]);
  if (myFoods.error) throw new ServiceError("Could not search My Foods", myFoods.error.code);

  const saved = new Set((myFoods.data ?? []).map((f) => f.barcode).filter(Boolean));
  const offResults: FoodSearchResult[] = off.ok
    ? off.data.filter((f) => !f.barcode || !saved.has(f.barcode)).map((f) => ({ source: "openfoodfacts", ...f }))
    : [];
  return ok({
    query: q,
    barcode,
    results: [...(myFoods.data ?? []).map(myFoodResult), ...offResults],
    offError: off.ok ? null : off.error,
  });
}

/** Adds one Open Food Facts result (one serving, or 100 g) to a meal as a copied item. */
export async function addOffFoodToMeal(
  ctx: ServiceContext,
  mealId: unknown,
  input: unknown,
): Promise<Result<MealItem>> {
  const parsed = offFoodSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const f = parsed.data;
  return addItem(ctx, mealId, {
    name: offDisplayName(f),
    quantity: 1,
    kcal: f.kcal,
    protein_g: f.protein_g,
    carbs_g: f.carbs_g,
    fat_g: f.fat_g,
  });
}

/** Saves an Open Food Facts result to My Foods (`source = openfoodfacts`); a barcode already saved is reused. */
export async function saveOffFood(
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ food: Food; existed: boolean }>> {
  const parsed = offFoodSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const f = parsed.data;
  if (f.barcode) {
    const { data: existing, error } = await ctx.db
      .from("foods")
      .select("*")
      .eq("user_id", ctx.userId)
      .eq("barcode", f.barcode)
      .is("deleted_at", null)
      .limit(1)
      .maybeSingle();
    if (error) return dbFail(error);
    if (existing) return ok({ food: existing, existed: true });
  }
  const { data, error } = await ctx.db
    .from("foods")
    .insert({
      user_id: ctx.userId,
      name: offDisplayName(f),
      serving_desc: f.serving_desc || null,
      kcal: f.kcal,
      protein_g: f.protein_g,
      carbs_g: f.carbs_g,
      fat_g: f.fat_g,
      source: "openfoodfacts",
      barcode: f.barcode,
      is_combo: false,
    })
    .select("*")
    .single();
  if (error || !data) return dbFail(error, "Could not save to My Foods.");
  return ok({ food: data, existed: false });
}
