import "server-only";

import { z } from "zod";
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
    "Each item has name, portion (household measure, e.g. 1 katori), kcal, protein_g, carbs_g, fat_g (grams) for " +
    "that portion, confidence 0–1, selected (false when unsure) and food_id when it matched a My Foods entry (its " +
    "values replace the estimate; log it as {food_id, scale: 1}). message is set when the photo could not be read. " +
    "Fails with a short reason when suggestions are off, not set up, over the daily budget (50 calls) or timed " +
    "out (10 s); then log by hand.",
  scope: "read",
  input: z.object({ photo_id: idField("meal photo") }),
  example: { photo_id: "7c6b5a49-3827-4e1d-9c0b-a9f8e7d6c5b4" },
  handler: async (ctx, input) => {
    const result = await suggestMealItems(ctx, input.photo_id);
    if (!result.ok) return result;
    return ok(result.data);
  },
});
