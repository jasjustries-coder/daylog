import { z } from "zod";
import { MET_DEFAULTS, type WorkoutType } from "@/lib/calories";

/** Zod schemas shared by settings forms (client) and services (server). No server-only imports here. */

const name = z.string().trim().min(1, "Enter a name").max(80, "Keep it under 80 characters");
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));
const optionalPositive = (max: number) =>
  z
    .number()
    .positive()
    .max(max)
    .nullish()
    .transform((v) => v ?? null);
const optionalNonNegative = (max: number) =>
  z
    .number()
    .min(0)
    .max(max)
    .nullish()
    .transform((v) => v ?? null);

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const scoreWeightsSchema = z
  .object({
    tasks: z.number().int().min(0).max(100),
    gym: z.number().int().min(0).max(100),
    calories: z.number().int().min(0).max(100),
    habits: z.number().int().min(0).max(100),
    exclude_skipped_with_reason: z.boolean().default(false),
  })
  .refine((w) => w.tasks + w.gym + w.calories + w.habits > 0, { message: "At least one weight must be above 0" });

export type ScoreWeights = z.infer<typeof scoreWeightsSchema>;

export const DEFAULT_SCORE_WEIGHTS: ScoreWeights = {
  tasks: 40,
  gym: 20,
  calories: 20,
  habits: 20,
  exclude_skipped_with_reason: false,
};

/** Reads stored score_weights leniently (older rows may lack the opt-in flag). */
export function parseScoreWeights(value: unknown): ScoreWeights {
  const parsed = scoreWeightsSchema.safeParse({ ...DEFAULT_SCORE_WEIGHTS, ...(value as object) });
  return parsed.success ? parsed.data : DEFAULT_SCORE_WEIGHTS;
}

export const profileSchema = z.object({
  display_name: optionalText(80),
  timezone: z.string().trim().refine(isValidTimeZone, "Unknown time zone"),
  day_start_hour: z.number().int().min(0).max(23),
  height_cm: optionalPositive(300),
  weight_kg: optionalPositive(500),
  kcal_target: z
    .number()
    .int()
    .positive()
    .max(20000)
    .nullish()
    .transform((v) => v ?? null),
  protein_target_g: z
    .number()
    .int()
    .positive()
    .max(1000)
    .nullish()
    .transform((v) => v ?? null),
  water_target_ml: z
    .number()
    .int()
    .positive()
    .max(20000)
    .nullish()
    .transform((v) => v ?? null),
  score_weights: scoreWeightsSchema,
});
export type ProfileInput = z.input<typeof profileSchema>;

export const CATEGORY_COLORS = ["#3b82f6", "#16a34a", "#8b5cf6", "#f59e0b", "#ec4899", "#0891b2", "#64748b", "#dc2626"];

export const categorySchema = z.object({
  name: name,
  color: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i, "Pick a colour")
    .transform((v) => v.toLowerCase()),
  sort_order: z.number().int().min(0).max(10000).default(0),
});
export type CategoryInput = z.input<typeof categorySchema>;

export const WORKOUT_TYPES = ["strength", "cardio", "sport", "mobility"] as const satisfies readonly WorkoutType[];

export const exerciseSchema = z.object({
  name: name,
  muscle_group: optionalText(40),
  type: z.enum(WORKOUT_TYPES),
  met: z.number().min(0.5, "MET is at least 0.5").max(25, "MET is at most 25"),
});
export type ExerciseInput = z.input<typeof exerciseSchema>;
export { MET_DEFAULTS };

export const foodSchema = z.object({
  name: name,
  serving_desc: optionalText(80),
  kcal: z.number({ error: "Enter kcal" }).min(0).max(10000),
  protein_g: z.number({ error: "Enter protein" }).min(0).max(1000),
  carbs_g: optionalNonNegative(1000),
  fat_g: optionalNonNegative(1000),
  is_combo: z.boolean().default(false),
});
export type FoodInput = z.input<typeof foodSchema>;

export const habitSchema = z.object({
  name: name,
  target: optionalText(80),
  active: z.boolean().default(true),
});
export type HabitInput = z.input<typeof habitSchema>;

export const idSchema = z.uuid();
