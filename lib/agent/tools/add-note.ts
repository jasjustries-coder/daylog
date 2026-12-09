import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { NOTE_ENTITY_TYPES } from "@/lib/schemas/daily";
import { ensureLoggableDay } from "@/lib/services/days";
import { createNote } from "@/lib/services/journal";
import { fail, ok } from "@/lib/services/result";
import { defineTool } from "../registry";
import { optionalDate, today } from "./shared";

export const addNote = defineTool({
  name: "add_note",
  title: "Add a note",
  description:
    "Adds a Markdown note to a day (default: today's day), or to a task, workout or meal by id. For a day note " +
    "give `date` (YYYY-MM-DD) or nothing for today; for the others give entity_type and entity_id.",
  scope: "write",
  input: z
    .object({
      entity_type: z.enum(NOTE_ENTITY_TYPES).default("day").describe("day, task, workout or meal. Default: day."),
      entity_id: z.uuid().optional().describe("Id of the task, workout or meal (or day id)."),
      date: optionalDate.describe("For day notes: the local date YYYY-MM-DD. Default: today."),
      body_md: z.string().trim().min(1).max(20000).describe("The note, Markdown."),
    })
    .refine((v) => v.entity_type === "day" || v.entity_id, {
      message: "entity_id is required for task, workout and meal notes",
      path: ["entity_id"],
    }),
  example: { body_md: "Felt sharp after the morning walk." },
  handler: async (ctx, input, audit) => {
    let entityId = input.entity_id;
    if (input.entity_type === "day" && !entityId) {
      const day = await ensureLoggableDay(ctx, input.date ?? (await today(ctx)).today);
      if (!day.ok) return day;
      entityId = day.data.id;
    }
    if (!entityId) return fail("entity_id is required.");
    const result = await createNote(ctx, {
      entity_type: input.entity_type,
      entity_id: entityId,
      body_md: input.body_md,
    });
    if (!result.ok) return result;
    audit.created("notes", result.data.id);
    return ok({ note: result.data });
  },
});
