import { z } from "zod";
import "@/lib/zod-config";

/** Zod schemas for workout templates (FR-GYM-5). Shared by forms and services. */

const name = z.string().trim().min(1, "Enter a name").max(80, "Keep it under 80 characters");

const optionalCount = (max: number, message: string) =>
  z
    .number({ error: message })
    .int(message)
    .min(1, message)
    .max(max, message)
    .nullish()
    .transform((v) => v ?? null);

export const templateItemSchema = z.object({
  exercise_id: z.uuid({ error: "Pick an exercise" }),
  default_sets: optionalCount(20, "Sets are 1–20"),
  default_reps: optionalCount(100, "Reps are 1–100"),
});
export type TemplateItemInput = z.input<typeof templateItemSchema>;

export const templateSchema = z.object({
  name,
  items: z
    .array(templateItemSchema)
    .min(1, "Add at least one exercise")
    .max(30, "Keep it to 30 exercises")
    .refine((items) => new Set(items.map((i) => i.exercise_id)).size === items.length, {
      message: "Each exercise only once",
    }),
});
export type TemplateInput = z.input<typeof templateSchema>;

export const saveWorkoutAsTemplateSchema = z.object({ workout_id: z.uuid(), name });

export const startFromTemplateSchema = z.object({ template_id: z.uuid() });
