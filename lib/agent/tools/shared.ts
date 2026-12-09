import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { MET_DEFAULTS, type WorkoutType } from "@/lib/calories";
import { addDays, isIsoDate, todayFor } from "@/lib/day";
import { dayTimeToInstant } from "@/lib/meals";
import { categories, exercises } from "@/lib/services/libraries";
import { getProfile, type Profile } from "@/lib/services/profile";
import { fail, ok, type Result } from "@/lib/services/result";
import type { AgentContext, AuditTrail } from "../registry";

/** Field schemas shared by tools. Descriptions are written for LLMs (FR-AGT-8). */

export const dateField = z
  .string()
  .refine(isIsoDate, "Use a date like 2026-12-01")
  .describe("Local date YYYY-MM-DD in the owner's time zone (a day starts at the owner's day-start hour, 04:00).");

export const optionalDate = dateField
  .optional()
  .describe("Local date YYYY-MM-DD in the owner's time zone. Default: today.");

export const timeField = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour time like 14:00")
  .describe("24-hour local time HH:MM on that day. Times before the day start (04:00) count as after midnight.");

export const idField = (what: string) => z.uuid().describe(`The ${what} id (uuid).`);

export async function today(ctx: AgentContext): Promise<{ today: string; profile: Profile }> {
  const profile = await getProfile(ctx);
  return { today: todayFor(profile), profile };
}

export async function tomorrow(ctx: AgentContext): Promise<string> {
  return addDays((await today(ctx)).today, 1);
}

/** HH:MM on a local day → ISO instant, honouring the owner's time zone and day start hour. */
export function instantOn(date: string, time: string, profile: Profile): string {
  return dayTimeToInstant(date, time, profile.timezone, profile.day_start_hour).toISOString();
}

/** A category given by id or by name (case-insensitive). Unknown names list the choices. */
export async function resolveCategory(
  ctx: AgentContext,
  input: { category_id?: string | null; category?: string | null },
): Promise<Result<string | null>> {
  if (input.category_id) return ok(input.category_id);
  if (!input.category) return ok(null);
  const list = await categories.list(ctx);
  const wanted = input.category.trim().toLowerCase();
  const match = list.find((c) => c.name.toLowerCase() === wanted);
  if (match) return ok(match.id);
  return fail(`Unknown category "${input.category}". Use one of: ${list.map((c) => c.name).join(", ") || "(none)"}.`);
}

/** An exercise given by id, or by name; an unknown name is added to the library with the type's default MET. */
export async function resolveExercise(
  ctx: AgentContext,
  input: { exercise_id?: string | null; exercise?: string | null },
  type: WorkoutType,
  audit: AuditTrail,
): Promise<Result<string>> {
  const list = await exercises.list(ctx);
  if (input.exercise_id) {
    return list.some((e) => e.id === input.exercise_id) ? ok(input.exercise_id) : fail("Unknown exercise");
  }
  const name = input.exercise?.trim();
  if (!name) return fail("Give exercise_id or exercise (a name) for every set.");
  const match = list.find((e) => e.name.toLowerCase() === name.toLowerCase());
  if (match) return ok(match.id);
  const created = await exercises.create(ctx, { name, type, met: MET_DEFAULTS[type], muscle_group: null });
  if (!created.ok) return created;
  audit.created("exercises", created.data.id);
  return ok(created.data.id);
}

export const categoryFields = {
  category: z.string().trim().max(80).optional().describe('Category name, e.g. "Work" (case-insensitive).'),
  category_id: z.uuid().optional().describe("Category id; alternative to `category`."),
};

export const taskFields = {
  title: z.string().trim().min(1).max(200).describe("What to do, short."),
  ...categoryFields,
  priority: z.number().int().min(1).max(3).optional().describe("1 = high, 2 = normal (default), 3 = low."),
  planned_start: timeField.optional().describe("Planned start, 24-hour HH:MM local time."),
  planned_end: timeField.optional().describe("Planned end, 24-hour HH:MM local time (needs planned_start)."),
  est_minutes: z.number().int().positive().max(1440).optional().describe("Estimated duration in minutes."),
};

type TaskFieldValues = {
  title: string;
  priority?: number;
  planned_start?: string;
  planned_end?: string;
  est_minutes?: number;
};

/** Tool task fields → the input `createTask` / `updateTask` validate with `taskSchema`. */
export function taskPayload(t: TaskFieldValues, categoryId: string | null) {
  return {
    title: t.title,
    category_id: categoryId,
    priority: t.priority ?? 2,
    planned_start: t.planned_start ?? null,
    planned_end: t.planned_end ?? null,
    est_minutes: t.est_minutes ?? null,
  };
}

export const setFields = z.object({
  exercise: z
    .string()
    .trim()
    .max(80)
    .optional()
    .describe('Exercise name, e.g. "Bench press". Added to the library if new.'),
  exercise_id: z.uuid().optional().describe("Exercise id; alternative to `exercise`."),
  reps: z.number().int().min(0).max(1000).optional().describe("Repetitions."),
  weight_kg: z.number().min(0).max(1000).optional().describe("Load in kg."),
  rpe: z.number().min(1).max(10).optional().describe("Effort 1–10."),
  duration_minutes: z.number().min(0).max(1440).optional().describe("Duration in minutes (cardio, planks)."),
  distance_km: z.number().min(0).max(1000).optional().describe("Distance in km."),
  avg_hr: z.number().int().min(20).max(250).optional().describe("Average heart rate in bpm."),
});
export type SetFields = z.output<typeof setFields>;

export function setValues(s: SetFields) {
  return {
    reps: s.reps ?? null,
    weight_kg: s.weight_kg ?? null,
    rpe: s.rpe ?? null,
    duration_s: s.duration_minutes == null ? null : Math.round(s.duration_minutes * 60),
    distance_km: s.distance_km ?? null,
    avg_hr: s.avg_hr ?? null,
  };
}
