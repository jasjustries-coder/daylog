import { z } from "zod";
import "@/lib/zod-config";
import { WORKOUT_TYPES } from "./settings";

/** Zod schemas for gym attendance and workout logging (FR-GYM-1/2/3/8). Shared by forms and services. */

const nullableNumber = (schema: z.ZodNumber) => schema.nullish().transform((v) => v ?? null);
const timestamp = z.iso
  .datetime({ offset: true, error: "Enter a valid time" })
  .nullish()
  .transform((v) => v ?? null);

export const GYM_STATUSES = ["went", "skipped", "rest_day"] as const;
export type GymStatus = (typeof GYM_STATUSES)[number];

export const gymStatusSchema = z
  .object({
    day_id: z.uuid(),
    status: z.enum(GYM_STATUSES).nullable(),
    reason: z
      .string()
      .trim()
      .max(200, "Keep it under 200 characters")
      .nullish()
      .transform((v) => (v ? v : null)),
  })
  .refine((v) => v.status !== "skipped" || v.reason, { message: "Add a reason", path: ["reason"] });
export type GymStatusInput = z.input<typeof gymStatusSchema>;

export const startWorkoutSchema = z.object({
  type: z.enum(WORKOUT_TYPES),
  template_id: z
    .uuid()
    .nullish()
    .transform((v) => v ?? null),
});

export const setSchema = z
  .object({
    reps: nullableNumber(z.number().int("Whole reps only").min(0).max(1000)),
    weight_kg: nullableNumber(z.number().min(0, "Weight can't be negative").max(1000)),
    rpe: nullableNumber(z.number().min(1, "RPE is 1–10").max(10, "RPE is 1–10")),
    duration_s: nullableNumber(z.number().int("Enter whole minutes and seconds").min(0).max(86_400)),
    distance_km: nullableNumber(z.number().min(0).max(1000)),
    avg_hr: nullableNumber(z.number().int().min(20, "Heart rate looks too low").max(250, "Heart rate looks too high")),
  })
  .refine((v) => v.reps != null || v.duration_s != null || v.distance_km != null, {
    message: "Enter reps, a time or a distance",
    path: ["reps"],
  });
export type SetInput = z.input<typeof setSchema>;

export const newSetSchema = z.object({ workout_id: z.uuid(), exercise_id: z.uuid() });

export const workoutDetailsSchema = z
  .object({
    type: z.enum(WORKOUT_TYPES),
    started_at: timestamp,
    ended_at: timestamp,
    rpe: nullableNumber(z.number().int().min(1, "RPE is 1–10").max(10, "RPE is 1–10")),
    notes: z
      .string()
      .trim()
      .max(4000, "Keep notes under 4000 characters")
      .nullish()
      .transform((v) => (v ? v : null)),
    kcal_override: nullableNumber(z.number().int("Whole kcal only").min(0).max(20_000)),
  })
  .refine((v) => !v.started_at || !v.ended_at || new Date(v.ended_at) >= new Date(v.started_at), {
    message: "End must be after the start",
    path: ["ended_at"],
  });
export type WorkoutDetailsInput = z.input<typeof workoutDetailsSchema>;
