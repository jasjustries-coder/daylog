import { z } from "zod";
import "@/lib/zod-config";

/** Zod schemas for body metrics (FR-HAB-1), habit checks and the Day view edit mode. Client-safe. */

const optionalNumber = (min: number, max: number, message: string) =>
  z
    .number({ error: message })
    .min(min, message)
    .max(max, message)
    .nullish()
    .transform((v) => v ?? null);

const optionalInt = (min: number, max: number, message: string) =>
  z
    .number({ error: message })
    .int(message)
    .min(min, message)
    .max(max, message)
    .nullish()
    .transform((v) => v ?? null);

export const dayMetricsSchema = z.object({
  weight_kg: optionalNumber(20, 400, "Weight must be 20–400 kg")
    // numeric(5,1): keep one decimal.
    .transform((v) => (v === null ? null : Math.round(v * 10) / 10)),
  sleep_hours: optionalNumber(0, 24, "Sleep must be 0–24 hours").transform((v) =>
    v === null ? null : Math.round(v * 100) / 100,
  ),
  sleep_quality: optionalInt(1, 5, "Sleep quality is 1–5"),
  steps: optionalInt(0, 200_000, "Steps must be 0–200,000"),
});

export type DayMetricsInput = z.input<typeof dayMetricsSchema>;
export type DayMetricsValues = z.output<typeof dayMetricsSchema>;

export const uuidSchema = z.uuid();

export const habitToggleSchema = z.object({
  habitId: z.uuid(),
  dayId: z.uuid(),
  done: z.boolean(),
});

const optionalText = z
  .string()
  .trim()
  .max(4000, "Keep it under 4000 characters")
  .nullish()
  .transform((v) => (v ? v : null));

/** Day view edit mode (past days): mood, energy, reflection and metrics. */
export const dayEditSchema = z.object({
  mood: optionalInt(1, 5, "Mood is 1–5"),
  energy: optionalInt(1, 5, "Energy is 1–5"),
  reflection_well: optionalText,
  reflection_bad: optionalText,
  reflection_change: optionalText,
  verdict_worked: optionalText.optional(),
  verdict_didnt: optionalText.optional(),
  metrics: dayMetricsSchema,
});

export type DayEditInput = z.input<typeof dayEditSchema>;
