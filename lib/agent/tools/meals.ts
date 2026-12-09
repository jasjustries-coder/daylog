import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { formatTime24, MEAL_TYPES, mealTypeForHour, SCALES } from "@/lib/meals";
import { saveOffFood } from "@/lib/services/food-search";
import { foods } from "@/lib/services/libraries";
import {
  addFoodToMeal,
  addItem,
  createMeal,
  getMealDetail,
  softDeleteItem,
  updateMeal,
  type Meal,
} from "@/lib/services/meals";
import { fail, ok, type Result } from "@/lib/services/result";
import { defineTool, type AgentContext, type AuditTrail } from "../registry";
import { idField, optionalDate, timeField, today } from "./shared";

/** Meal tools (FR-FOOD-1–3). Item values are totals for the quantity eaten and are copied, never referenced. */

const itemField = z
  .object({
    food_id: z.uuid().optional().describe("A My Foods id: copies its values × scale."),
    scale: z
      .union(SCALES.map((s) => z.literal(s)) as [z.ZodLiteral<number>, ...z.ZodLiteral<number>[]])
      .optional()
      .describe("Servings of the My Foods entry: 0.5, 1, 1.5 or 2. Default 1."),
    name: z.string().trim().min(1).max(80).optional().describe("Item name (when not using food_id)."),
    quantity: z.number().positive().max(1000).optional().describe("Servings eaten. Default 1."),
    kcal: z.number().min(0).max(20000).optional().describe("Total kcal for this item (the whole quantity)."),
    protein_g: z.number().min(0).max(2000).optional().describe("Total protein in grams."),
    carbs_g: z.number().min(0).max(2000).optional().describe("Total carbohydrates in grams."),
    fat_g: z.number().min(0).max(2000).optional().describe("Total fat in grams."),
  })
  .refine((i) => i.food_id || (i.name && i.kcal !== undefined && i.protein_g !== undefined), {
    message: "Give food_id, or name with kcal and protein_g",
  });
type ItemInput = z.output<typeof itemField>;

async function addItems(
  ctx: AgentContext,
  mealId: string,
  items: ItemInput[],
  audit: AuditTrail,
): Promise<Result<number>> {
  for (const [i, item] of items.entries()) {
    const saved = item.food_id
      ? await addFoodToMeal(ctx, mealId, item.food_id, item.scale ?? 1)
      : await addItem(ctx, mealId, {
          name: item.name,
          quantity: item.quantity ?? 1,
          kcal: item.kcal,
          protein_g: item.protein_g,
          carbs_g: item.carbs_g ?? null,
          fat_g: item.fat_g ?? null,
        });
    if (!saved.ok) return { ...saved, error: `Item ${i + 1}: ${saved.error}` };
    audit.created("meal_items", saved.data.id);
  }
  return ok(items.length);
}

const mealType = z.enum(MEAL_TYPES).describe("breakfast, lunch, dinner, snack or drink.");

export const logMeal = defineTool({
  name: "log_meal",
  title: "Log a meal",
  description:
    "Logs a meal with its items on a date (default: today). Time is 24-hour HH:MM local time (default now on " +
    "today; required for past dates). The type is guessed from the time when left out. Each item is either a My " +
    "Foods entry (food_id × scale) or free values: kcal and protein/carbs/fat in grams are TOTALS for the quantity " +
    "eaten. Calories feed the day score.",
  scope: "write",
  input: z.object({
    date: optionalDate,
    type: mealType.optional(),
    time: timeField.optional().describe("When it was eaten, 24-hour HH:MM local time."),
    note: z.string().trim().max(1000).optional().describe("Short note."),
    items: z.array(itemField).max(30).default([]).describe("What was eaten."),
  }),
  example: {
    type: "lunch",
    time: "13:15",
    items: [{ name: "Dal and rice", quantity: 1, kcal: 550, protein_g: 18, carbs_g: 90, fat_g: 10 }],
  },
  handler: async (ctx, input, audit) => {
    const { today: todayDate, profile } = await today(ctx);
    const date = input.date ?? todayDate;
    if (date !== todayDate && !input.time) {
      return fail("For a past date give the time (HH:MM).", { time: "Required for past dates" });
    }
    const type =
      input.type ?? (input.time ? mealTypeForHour(Number(input.time.slice(0, 2)), profile.day_start_hour) : undefined);
    const created = await createMeal(ctx, type ? { type } : {}, { date });
    if (!created.ok) return created;
    audit.created("meals", created.data.id);
    let meal: Meal = created.data;
    if (input.time || input.note || date !== todayDate) {
      const updated = await updateMeal(ctx, meal.id, {
        type: meal.type,
        time: input.time ?? formatTime24(meal.eaten_at ?? new Date(), profile.timezone),
        note: input.note ?? null,
      });
      if (!updated.ok) return updated;
      meal = updated.data;
    }
    const items = await addItems(ctx, meal.id, input.items, audit);
    if (!items.ok) return items;
    return ok({ date, meal: await getMealDetail(ctx, meal.id) });
  },
});

export const updateMealTool = defineTool({
  name: "update_meal",
  title: "Update a meal",
  description:
    "Changes a meal's type, time (24-hour HH:MM local time on the meal's date) or note, appends items (kcal and " +
    "grams are totals for the quantity) and/or removes items by id (soft delete). Fields left out keep their value.",
  scope: "write",
  input: z.object({
    meal_id: idField("meal"),
    type: mealType.optional(),
    time: timeField.optional().describe("When it was eaten, 24-hour HH:MM local time."),
    note: z.string().trim().max(1000).nullable().optional().describe("Note; null clears it."),
    add_items: z.array(itemField).max(30).optional().describe("Items to add."),
    remove_item_ids: z.array(z.uuid()).max(30).optional().describe("Meal item ids to remove."),
  }),
  example: {
    meal_id: "5e4d3c2b-1a09-4f8e-9d7c-6b5a4f3e2d1c",
    time: "13:45",
    add_items: [{ name: "Curd", kcal: 90, protein_g: 5 }],
  },
  handler: async (ctx, input, audit) => {
    const current = await getMealDetail(ctx, input.meal_id);
    if (!current) return fail("That meal no longer exists.");
    if (input.type || input.time || input.note !== undefined) {
      await audit.snapshot("meals", current.meal.id);
      const updated = await updateMeal(ctx, current.meal.id, {
        type: input.type ?? current.meal.type,
        time: input.time ?? current.time ?? "12:00",
        note: input.note === undefined ? current.meal.note : input.note,
      });
      if (!updated.ok) return updated;
    }
    const added = await addItems(ctx, current.meal.id, input.add_items ?? [], audit);
    if (!added.ok) return added;
    for (const id of input.remove_item_ids ?? []) {
      if (!current.items.some((i) => i.id === id)) return fail(`Item ${id} is not part of this meal.`);
      const removed = await softDeleteItem(ctx, id);
      if (!removed.ok) return removed;
      audit.deleted("meal_items", id);
    }
    return ok({ meal: await getMealDetail(ctx, current.meal.id) });
  },
});

export const saveFood = defineTool({
  name: "save_food",
  title: "Save to My Foods",
  description:
    "Adds a food to My Foods for one-tap logging later. Values are per serving: kcal, protein/carbs/fat in grams; " +
    'serving_desc says what one serving is (e.g. "1 bowl, 250 g"). For an Open Food Facts result from ' +
    "search_foods, pass its barcode too: it is saved as an Open Food Facts food and, if that barcode is already in " +
    'My Foods, the existing entry is returned (existed: true). For a "100g" basis result, use serving_desc "100 g".',
  scope: "write",
  input: z.object({
    name: z.string().trim().min(1).max(80).describe("Food name."),
    serving_desc: z.string().trim().max(80).optional().describe('One serving, e.g. "1 bowl (250 g)".'),
    kcal: z.number().min(0).max(10000).describe("kcal per serving."),
    protein_g: z.number().min(0).max(1000).describe("Protein per serving, grams."),
    carbs_g: z.number().min(0).max(1000).optional().describe("Carbohydrates per serving, grams."),
    fat_g: z.number().min(0).max(1000).optional().describe("Fat per serving, grams."),
    barcode: z
      .string()
      .regex(/^\d{4,14}$/, "Barcode is digits only")
      .optional()
      .describe("Barcode of an Open Food Facts result (digits)."),
  }),
  example: { name: "Masala oats", serving_desc: "1 bowl (40 g dry)", kcal: 160, protein_g: 5, carbs_g: 27, fat_g: 3 },
  handler: async (ctx, input, audit) => {
    if (input.barcode) {
      const saved = await saveOffFood(ctx, {
        name: input.name,
        brand: null,
        barcode: input.barcode,
        basis: "serving",
        serving_desc: input.serving_desc ?? "",
        kcal: input.kcal,
        protein_g: input.protein_g,
        carbs_g: input.carbs_g ?? null,
        fat_g: input.fat_g ?? null,
      });
      if (!saved.ok) return saved;
      if (!saved.data.existed) audit.created("foods", saved.data.food.id);
      return ok({ food: saved.data.food, existed: saved.data.existed });
    }
    const result = await foods.create(ctx, { ...input, is_combo: false });
    if (result.ok) audit.created("foods", result.data.id);
    return result.ok ? ok({ food: result.data }) : result;
  },
});
