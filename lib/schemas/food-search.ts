import { z } from "zod";
import "@/lib/zod-config";

/** Zod schemas for food search and Open Food Facts results (FR-FOOD-5). Client-safe. */

export const foodQuerySchema = z
  .string()
  .trim()
  .min(2, "Type at least 2 characters")
  .max(100, "Keep the search under 100 characters");

const optionalNonNegative = (max: number) =>
  z
    .number()
    .min(0)
    .max(max)
    .nullish()
    .transform((v) => v ?? null);

/** An Open Food Facts result sent back by the client to add to a meal or save to My Foods. */
export const offFoodSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(80),
  brand: z
    .string()
    .trim()
    .max(80)
    .nullish()
    .transform((v) => (v ? v : null)),
  barcode: z
    .string()
    .regex(/^\d{4,14}$/, "Barcode is digits only")
    .nullish()
    .transform((v) => v ?? null),
  basis: z.enum(["serving", "100g"]),
  serving_desc: z.string().trim().max(80),
  kcal: z.number().min(0).max(10000),
  protein_g: z.number().min(0).max(1000),
  carbs_g: optionalNonNegative(1000),
  fat_g: optionalNonNegative(1000),
});
export type OffFoodInput = z.input<typeof offFoodSchema>;
