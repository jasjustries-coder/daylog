import { z } from "zod";
import "@/lib/zod-config";

/** Zod schemas for tasks, time entries, reflection and notes (client forms and services). No server imports. */

const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour time like 14:00");
const optionalHm = hm.nullish().transform((v) => v ?? null);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters`)
    .nullish()
    .transform((v) => (v ? v : null));

export const taskSchema = z
  .object({
    title: z.string().trim().min(1, "Enter a title").max(200, "Keep it under 200 characters"),
    category_id: z
      .uuid()
      .nullish()
      .transform((v) => v ?? null),
    priority: z.number().int().min(1).max(3).default(2),
    planned_start: optionalHm,
    planned_end: optionalHm,
    est_minutes: z
      .number({ error: "Enter minutes" })
      .int("Whole minutes")
      .positive("More than 0")
      .max(1440, "At most 1440")
      .nullish()
      .transform((v) => v ?? null),
  })
  .refine((t) => !t.planned_end || t.planned_start, { message: "Add a start time", path: ["planned_start"] })
  .refine((t) => !t.planned_start || !t.planned_end || t.planned_end > t.planned_start, {
    message: "End must be after start",
    path: ["planned_end"],
  });
export type TaskInput = z.input<typeof taskSchema>;

export const skipSchema = z.object({ reason: optionalText(120) });

export const timeEntrySchema = z.object({
  task_id: z
    .uuid()
    .nullish()
    .transform((v) => v ?? null),
  start: hm,
  end: hm,
  note: optionalText(200),
});
export type TimeEntryInput = z.input<typeof timeEntrySchema>;

/** The three prompts plus the optional "What worked" / "What didn't" verdicts (FR-JRNL-1/5). Omitted verdicts stay as they are. */
export const reflectionSchema = z.object({
  reflection_well: optionalText(4000),
  reflection_bad: optionalText(4000),
  reflection_change: optionalText(4000),
  verdict_worked: optionalText(4000).optional(),
  verdict_didnt: optionalText(4000).optional(),
});
export type ReflectionInput = z.input<typeof reflectionSchema>;

const rating = z.number().int().min(1).max(5).nullable();
export const moodEnergySchema = z
  .object({ mood: rating.optional(), energy: rating.optional() })
  .refine((v) => v.mood !== undefined || v.energy !== undefined, { message: "Nothing to save" });

export const NOTE_ENTITY_TYPES = ["day", "task", "workout", "meal"] as const;
export type NoteEntityType = (typeof NOTE_ENTITY_TYPES)[number];

export const noteSchema = z.object({
  entity_type: z.enum(NOTE_ENTITY_TYPES),
  entity_id: z.uuid(),
  body_md: z.string().trim().min(1, "Write something first").max(20000, "That note is too long"),
});
export const noteBodySchema = noteSchema.pick({ body_md: true });
