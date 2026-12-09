import { z } from "zod";
import "@/lib/zod-config";
import { MEAL_TYPES } from "@/lib/meals";
import { daysForPattern, RECURRENCE_PATTERNS } from "@/lib/recurrence";

/** Zod schemas for planning (FR-PLAN-3/4/5/6). Shared by forms and services; no server imports. */

const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour time like 14:00");

export const recurringRuleSchema = z
  .object({
    title: z.string().trim().min(1, "Enter a title").max(200, "Keep it under 200 characters"),
    category_id: z
      .uuid()
      .nullish()
      .transform((v) => v ?? null),
    pattern: z.enum(RECURRENCE_PATTERNS),
    days: z.array(z.number().int().min(0).max(6)).max(7).default([]),
    planned_start: hm.nullish().transform((v) => v ?? null),
    est_minutes: z
      .number({ error: "Enter minutes" })
      .int("Whole minutes")
      .positive("More than 0")
      .max(1440, "At most 1440")
      .nullish()
      .transform((v) => v ?? null),
    active: z.boolean().default(true),
  })
  .refine((r) => r.pattern !== "weekly" || r.days.length > 0, { message: "Pick at least one day", path: ["days"] })
  .transform(({ pattern, days, ...rest }) => ({ ...rest, days_of_week: daysForPattern(pattern, days) }));
export type RecurringRuleInput = z.input<typeof recurringRuleSchema>;

/** FR-PLAN-3: a workout template, a rest day, or nothing planned. */
export const planWorkoutSchema = z.object({
  day_id: z.uuid(),
  choice: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("template"), template_id: z.uuid() }),
    z.object({ kind: z.literal("rest") }),
    z.object({ kind: z.literal("none") }),
  ]),
});
export type PlanWorkoutInput = z.input<typeof planWorkoutSchema>;

/** FR-PLAN-4: one serving of a My Foods item into the planned meal of that type. */
export const planMealItemSchema = z.object({
  day_id: z.uuid(),
  type: z.enum(MEAL_TYPES),
  food_id: z.uuid(),
});
export type PlanMealItemInput = z.input<typeof planMealItemSchema>;

/** FR-PLAN-5: new planned times from the timeline. */
export const rescheduleSchema = z
  .object({ planned_start: hm, planned_end: hm })
  .refine((t) => t.planned_end > t.planned_start, { message: "End must be after start", path: ["planned_end"] });
export type RescheduleInput = z.input<typeof rescheduleSchema>;
