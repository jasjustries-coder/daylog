import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { ensureLoggableDay } from "@/lib/services/days";
import { ok } from "@/lib/services/result";
import { createTimeEntry } from "@/lib/services/time-entries";
import { defineTool } from "../registry";
import { optionalDate, timeField, today } from "./shared";

export const logTimeEntry = defineTool({
  name: "log_time_entry",
  title: "Log time worked",
  description:
    "Records a finished block of time on a date (default: today), optionally on a task. Start and end are 24-hour " +
    "HH:MM local times on that day (times before 04:00 count as after midnight); the end must be after the start " +
    "and not in the future.",
  scope: "write",
  input: z.object({
    date: optionalDate,
    task_id: z.uuid().optional().describe("Task id the time was spent on (optional)."),
    start: timeField.describe("Start, 24-hour HH:MM local time."),
    end: timeField.describe("End, 24-hour HH:MM local time."),
    note: z.string().trim().max(200).optional().describe("Short note."),
  }),
  example: { date: "2026-12-01", start: "09:00", end: "10:30", note: "Deep work on the report" },
  handler: async (ctx, input, audit) => {
    const day = await ensureLoggableDay(ctx, input.date ?? (await today(ctx)).today);
    if (!day.ok) return day;
    const result = await createTimeEntry(ctx, day.data.id, {
      task_id: input.task_id ?? null,
      start: input.start,
      end: input.end,
      note: input.note ?? null,
    });
    if (!result.ok) return result;
    audit.created("time_entries", result.data.id);
    return ok({ time_entry: result.data });
  },
});
