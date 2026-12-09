import { z } from "zod";
import "@/lib/zod-config";
import { isTime24, MEAL_TYPES, SCALES } from "@/lib/meals";

/** Zod schemas for meals, items and photos, shared by forms (client) and services (server). */

const optionalNonNegative = (max: number) =>
  z
    .number()
    .min(0)
    .max(max)
    .nullish()
    .transform((v) => v ?? null);

export const mealTypeSchema = z.enum(MEAL_TYPES);

export const createMealSchema = z.object({
  type: mealTypeSchema.optional(),
});

export const updateMealSchema = z.object({
  type: mealTypeSchema,
  time: z.string().trim().refine(isTime24, "Use 24-hour time, like 13:30"),
  note: z
    .string()
    .trim()
    .max(1000, "Keep the note under 1000 characters")
    .nullish()
    .transform((v) => (v ? v : null)),
});
export type UpdateMealInput = z.input<typeof updateMealSchema>;

export const mealItemSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(80, "Keep it under 80 characters"),
  quantity: z.number({ error: "Enter a quantity" }).positive("Quantity must be above 0").max(1000),
  kcal: z.number({ error: "Enter kcal" }).min(0).max(20000),
  protein_g: z.number({ error: "Enter protein" }).min(0).max(2000),
  carbs_g: optionalNonNegative(2000),
  fat_g: optionalNonNegative(2000),
});
export type MealItemInput = z.input<typeof mealItemSchema>;

export const scaleSchema = z.union(
  SCALES.map((s) => z.literal(s)) as [z.ZodLiteral<number>, ...z.ZodLiteral<number>[]],
);

export const comboNameSchema = z.string().trim().min(1, "Enter a name").max(80, "Keep it under 80 characters");

/** Photos belong to a meal, or to a day ("photo of the day", FR-GYM-9). */
export const photoEntitySchema = z.enum(["meal", "day"]);

/** Optional caption of a day photo; blank clears it. */
export const photoCaptionSchema = z
  .string()
  .trim()
  .max(300, "Keep the caption under 300 characters")
  .nullish()
  .transform((v) => (v ? v : null));

export const recordPhotoSchema = z.object({
  id: z.uuid(),
  entity_type: photoEntitySchema,
  entity_id: z.uuid(),
  storage_path: z.string().min(1).max(300),
  thumb_path: z.string().min(1).max(300),
  width: z.number().int().positive().max(20000),
  height: z.number().int().positive().max(20000),
  bytes: z.number().int().min(0).max(50_000_000),
  taken_at: z.iso.datetime({ offset: true }),
});
export type RecordPhotoInput = z.input<typeof recordPhotoSchema>;

/** A signed upload slot for one photo of a meal (agents upload the file themselves, never as base64). */
export const photoUploadSchema = z.object({
  entity_type: z.literal("meal"),
  entity_id: z.uuid(),
  content_type: z.enum(["image/webp", "image/jpeg"]).default("image/webp"),
});
export type PhotoUploadInput = z.input<typeof photoUploadSchema>;
