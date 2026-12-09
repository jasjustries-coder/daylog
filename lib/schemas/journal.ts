import { z } from "zod";
import "@/lib/zod-config";
import { isIsoDate } from "@/lib/day";
import { SEARCH_MAX_LENGTH } from "@/lib/history-filters";
import { normalizeTagName, TAG_MAX_LENGTH } from "@/lib/tags";
import { TRACKER_TYPES } from "@/lib/trackers";

/** Zod schemas for tags, verdicts, trackers, habit values and History search (FR-JRNL-4/5, FR-HAB-2/3, FR-HIST-3/4). */

export const TAG_ENTITY_TYPES = ["day", "task", "note"] as const;
export type TagEntityType = (typeof TAG_ENTITY_TYPES)[number];

export const tagNameSchema = z
  .string()
  .max(TAG_MAX_LENGTH * 2, "That tag is too long")
  .transform(normalizeTagName)
  .refine((v) => v.length > 0, "Use letters or numbers");

export const tagSchema = z.object({ name: tagNameSchema });

export const tagLinkSchema = z.object({
  entityType: z.enum(TAG_ENTITY_TYPES),
  entityId: z.uuid(),
  name: tagNameSchema,
});

export const tagUnlinkSchema = z.object({
  entityType: z.enum(TAG_ENTITY_TYPES),
  entityId: z.uuid(),
  tagId: z.uuid(),
});

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters`)
    .nullish()
    .transform((v) => (v ? v : null));

/** "What worked" / "What didn't" verdicts on a day (FR-JRNL-5). */
export const verdictSchema = z.object({
  verdict_worked: optionalText(4000),
  verdict_didnt: optionalText(4000),
});

export const trackerSchema = z
  .object({
    name: z.string().trim().min(1, "Enter a name").max(80, "Keep it under 80 characters"),
    type: z.enum(TRACKER_TYPES),
    unit: optionalText(20),
    active: z.boolean().default(true),
  })
  // Only numbers carry a unit; duration is always minutes.
  .transform((t) => ({ ...t, unit: t.type === "number" ? t.unit : null }));
export type TrackerInput = z.input<typeof trackerSchema>;

const isoDate = z.string().refine(isIsoDate, "Use a date like 2026-12-01");

/** `setTrackerValue` input: a day by id or by local date, and the value (null clears it). */
export const trackerValueSchema = z
  .object({
    trackerId: z.uuid(),
    dayId: z.uuid().optional(),
    date: isoDate.optional(),
    value: z.union([z.number(), z.boolean(), z.string().max(2000), z.null()]),
  })
  .refine((v) => !!v.dayId !== !!v.date, { message: "Give either a day id or a date", path: ["date"] });
export type TrackerValueInput = z.input<typeof trackerValueSchema>;

export const habitValueSchema = z.object({
  habitId: z.uuid(),
  dayId: z.uuid(),
  value: z.number().min(0, "0 or more").max(100_000, "That is too much").nullable(),
});

const mood = z.number().int().min(1).max(5).nullish();

/** History search (FR-HIST-3) with the History filters (FR-HIST-4). */
export const searchSchema = z.object({
  q: z.string().trim().min(1, "Type something to search").max(SEARCH_MAX_LENGTH),
  filters: z
    .object({
      tag: z.string().nullish(),
      gym: z.boolean().nullish(),
      moodMin: mood,
      moodMax: mood,
      from: isoDate.nullish(),
      to: isoDate.nullish(),
      limit: z.number().int().min(1).max(200).optional(),
    })
    .default({}),
});
export type SearchInput = z.input<typeof searchSchema>;
