import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { offDisplayName } from "@/lib/openfoodfacts";
import { foodQuerySchema } from "@/lib/schemas/food-search";
import { searchFoods } from "@/lib/services/food-search";
import { ok } from "@/lib/services/result";
import { defineTool } from "../registry";

/** Food search for agents (FR-FOOD-5, FR-AGT-2): My Foods first, then Open Food Facts (called from the server). */
export const searchFoodsTool = defineTool({
  name: "search_foods",
  title: "Search foods",
  description:
    "Searches My Foods first, then Open Food Facts, by name (at least 2 characters) or barcode (8–14 digits). " +
    "Each result has source (my_foods or openfoodfacts), name, serving_desc, basis and nutrition: kcal, protein_g, " +
    'carbs_g, fat_g (grams). basis says what the numbers describe: "serving" = one serving as in serving_desc, ' +
    '"100g" = per 100 g (Open Food Facts products without per-serving data). My Foods results are always per ' +
    "serving and carry food_id: log them with log_meal items [{food_id, scale}]. To log an Open Food Facts result, " +
    "pass its name and the values multiplied by the amount eaten as a log_meal item (item values are totals), or " +
    "keep it with save_food including its barcode. off_error is set when Open Food Facts could not be reached; " +
    "My Foods results are still returned.",
  scope: "read",
  input: z.object({ query: foodQuerySchema.describe("Food name or barcode, e.g. greek yogurt or 8901058000290.") }),
  example: { query: "greek yogurt" },
  handler: async (ctx, input) => {
    const result = await searchFoods(ctx, input.query);
    if (!result.ok) return result;
    const { query, barcode, results, offError } = result.data;
    return ok({
      query,
      barcode,
      results: results.map((r) =>
        r.source === "my_foods"
          ? {
              source: r.source,
              food_id: r.id,
              name: r.name,
              serving_desc: r.serving_desc,
              basis: "serving" as const,
              kcal: r.kcal,
              protein_g: r.protein_g,
              carbs_g: r.carbs_g,
              fat_g: r.fat_g,
              barcode: r.barcode,
              is_combo: r.is_combo,
            }
          : {
              source: r.source,
              name: offDisplayName(r),
              brand: r.brand,
              serving_desc: r.serving_desc,
              basis: r.basis,
              kcal: r.kcal,
              protein_g: r.protein_g,
              carbs_g: r.carbs_g,
              fat_g: r.fat_g,
              barcode: r.barcode,
            },
      ),
      off_error: offError,
    });
  },
});
