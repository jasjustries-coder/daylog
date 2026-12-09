import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { portionAmountSchema, portionUnitSchema } from "@/lib/photo-ai";
import { suggestMealItems } from "@/lib/services/photo-ai";
import { ok } from "@/lib/services/result";
import { defineTool } from "../registry";
import { idField } from "./shared";

/** Meal photo suggestions for agents (FR-FOOD-8): the same service as the meal screen. Never writes. */
export const suggestMealItemsTool = defineTool({
  name: "suggest_meal_items",
  title: "Suggest meal items from a photo",
  description:
    "Reads an uploaded meal photo and returns estimated items, sent to Google Gemini's free tier (the owner can " +
    "switch it off). Nothing is saved: review the list, then log the items you keep with log_meal or update_meal. " +
    "Optional amount + unit (g, ml, piece, katori, cup, tbsp, plate; unit defaults to g) give the total portion on " +
    "the plate, e.g. {amount: 60, unit: 'g'}; the estimates are then for exactly that amount (1 katori ≈ 150 ml, " +
    "1 cup ≈ 240 ml, 1 tbsp ≈ 15 ml). " +
    "Each item has name, portion (household measure, e.g. 1 katori), kcal, protein_g, carbs_g, fat_g (grams) for " +
    "that portion, confidence 0–1, selected (false when unsure) and food_id when it matched a My Foods entry (its " +
    "values replace the estimate; log it as {food_id, scale: 1}). With an amount, the estimate wins over My Foods " +
    "unless the amount is in g and the My Foods serving is in grams: then its values are scaled, food_id is null " +
    "and scaled_from_food_id is set. message is set when the photo could not be read. " +
    "Fails with a short reason when suggestions are off, not set up, over the daily budget (50 calls, each call " +
    "counts) or timed out (10 s); then log by hand.",
  scope: "read",
  input: z
    .object({
      photo_id: idField("meal photo"),
      amount: portionAmountSchema.optional().describe("Total amount on the plate, 0 < amount ≤ 5000."),
      unit: portionUnitSchema.optional().describe("Unit of amount; defaults to g."),
    })
    .refine((v) => v.unit === undefined || v.amount !== undefined, {
      message: "`unit` needs an `amount`",
      path: ["amount"],
    }),
  example: { photo_id: "7c6b5a49-3827-4e1d-9c0b-a9f8e7d6c5b4", amount: 60, unit: "g" },
  handler: async (ctx, input) => {
    const hint = input.amount === undefined ? null : { amount: input.amount, unit: input.unit ?? "g" };
    const result = await suggestMealItems(ctx, input.photo_id, hint);
    if (!result.ok) return result;
    return ok(result.data);
  },
});
