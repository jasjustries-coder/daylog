/**
 * Open Food Facts → Daylog food fields (FR-FOOD-5). Pure; the HTTP call lives in lib/services/food-search.ts.
 * Values are per serving when the product lists kcal and protein per serving, else per 100 g (or 100 ml).
 */

export type OffNutriments = Record<string, number | string | undefined>;

export type OffProduct = {
  code?: string;
  product_name?: string;
  product_name_en?: string;
  generic_name?: string;
  brands?: string;
  serving_size?: string;
  quantity?: string;
  nutrition_data_per?: string;
  nutriments?: OffNutriments;
};

export type OffFood = {
  name: string;
  brand: string | null;
  barcode: string | null;
  /** Which amount the values describe. */
  basis: "serving" | "100g";
  serving_desc: string;
  kcal: number;
  protein_g: number;
  carbs_g: number | null;
  fat_g: number | null;
};

/** Fields requested from the API (keeps responses small). */
export const OFF_FIELDS = "code,product_name,product_name_en,generic_name,brands,serving_size,quantity,nutriments";

const round1 = (n: number) => Math.round(n * 10) / 10;
const KJ_PER_KCAL = 4.184;

function num(v: number | string | undefined): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function kcalFor(n: OffNutriments, suffix: "serving" | "100g"): number | null {
  const kcal = num(n[`energy-kcal_${suffix}`]);
  if (kcal != null) return kcal;
  const kj = num(n[`energy-kj_${suffix}`]) ?? num(n[`energy_${suffix}`]);
  return kj == null ? null : kj / KJ_PER_KCAL;
}

/** EAN-8, UPC-A (12), EAN-13 or GTIN-14: digits only. */
export function isBarcode(query: string): boolean {
  return /^\d{8,14}$/.test(query.trim());
}

/** Strips spaces and dashes people type between barcode groups. */
export function normalizeBarcode(value: string): string {
  return value.replace(/[\s-]/g, "");
}

/**
 * The Open Food Facts URL for a query: a product lookup for a barcode, else a full-text search
 * (`/cgi/search.pl`, which the v2 search API does not offer).
 */
export function offRequestUrl(baseUrl: string, query: string, pageSize = 20): { url: string; barcode: boolean } {
  const base = baseUrl.replace(/\/+$/, "");
  const q = query.trim();
  const code = normalizeBarcode(q);
  if (isBarcode(code)) return { url: `${base}/api/v2/product/${code}.json?fields=${OFF_FIELDS}`, barcode: true };
  const params = new URLSearchParams({
    search_terms: q,
    search_simple: "1",
    action: "process",
    json: "1",
    page_size: String(pageSize),
    fields: OFF_FIELDS,
  });
  return { url: `${base}/cgi/search.pl?${params}`, barcode: false };
}

/** One product → food fields, or null when it has no name or no kcal/protein at all. */
export function offProductToFood(p: OffProduct): OffFood | null {
  const name = (p.product_name || p.product_name_en || p.generic_name || "").trim();
  if (!name) return null;
  const n = p.nutriments ?? {};
  const brand = (p.brands ?? "").split(",")[0]?.trim() || null;
  const barcode = p.code && /^\d{4,14}$/.test(p.code) ? p.code : null;

  const servingKcal = kcalFor(n, "serving");
  const servingProtein = num(n.proteins_serving);
  const perServing = servingKcal != null && servingProtein != null;
  const suffix = perServing ? "serving" : "100g";
  const kcal = perServing ? servingKcal : kcalFor(n, "100g");
  const protein = perServing ? servingProtein : num(n.proteins_100g);
  if (kcal == null || protein == null) return null;

  const carbs = num(n[`carbohydrates_${suffix}`]);
  const fat = num(n[`fat_${suffix}`]);
  const servingSize = p.serving_size?.trim();
  return {
    name: name.slice(0, 80),
    brand: brand ? brand.slice(0, 80) : null,
    barcode,
    basis: perServing ? "serving" : "100g",
    serving_desc: perServing ? (servingSize ? `1 serving (${servingSize})`.slice(0, 80) : "1 serving") : "100 g",
    kcal: round1(kcal),
    protein_g: round1(protein),
    carbs_g: carbs == null ? null : round1(carbs),
    fat_g: fat == null ? null : round1(fat),
  };
}

/** Item / My Foods name: "Oats (Brand)", within 80 characters. */
export function offDisplayName(food: Pick<OffFood, "name" | "brand">): string {
  if (!food.brand || food.name.toLowerCase().includes(food.brand.toLowerCase())) return food.name.slice(0, 80);
  const suffix = ` (${food.brand})`;
  return suffix.length >= 40 ? food.name.slice(0, 80) : `${food.name.slice(0, 80 - suffix.length)}${suffix}`;
}

/** Search response (`/cgi/search.pl?json=1`) → foods; products without usable values are dropped. */
export function offSearchToFoods(body: unknown, limit = 10): OffFood[] {
  const products = (body as { products?: unknown })?.products;
  if (!Array.isArray(products)) return [];
  const out: OffFood[] = [];
  for (const p of products) {
    const food = offProductToFood(p as OffProduct);
    if (food) out.push(food);
    if (out.length >= limit) break;
  }
  return out;
}

/** Product response (`/api/v2/product/{code}.json`) → one food, or null when not found / unusable. */
export function offProductResponseToFood(body: unknown): OffFood | null {
  const b = body as { status?: number; product?: OffProduct };
  if (!b || b.status !== 1 || !b.product) return null;
  return offProductToFood(b.product);
}
