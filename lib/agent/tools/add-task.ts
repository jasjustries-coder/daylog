import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { ensureDay } from "@/lib/services/days";
import { ok } from "@/lib/services/result";
import { createTask } from "@/lib/services/tasks";
import { defineTool } from "../registry";
import { optionalDate, resolveCategory, taskFields, taskPayload, today } from "./shared";

export const addTask = defineTool({
  name: "add_task",
  title: "Add a task",
  description:
    "Adds one task to a date (default: today). On today it counts as unplanned unless `unplanned` is false; on " +
    "other dates it is planned. Times are 24-hour HH:MM local time, the estimate is in minutes.",
  scope: "write",
  input: z.object({
    date: optionalDate,
    ...taskFields,
    unplanned: z.boolean().optional().describe("Mark as unplanned work. Default: true for today, false otherwise."),
  }),
  example: { title: "Call the bank", category: "Errands", est_minutes: 15 },
  handler: async (ctx, input, audit) => {
    const { today: todayDate } = await today(ctx);
    const date = input.date ?? todayDate;
    const category = await resolveCategory(ctx, input);
    if (!category.ok) return category;
    const day = await ensureDay(ctx, date);
    const result = await createTask(ctx, day.id, taskPayload(input, category.data), {
      unplanned: input.unplanned ?? date === todayDate,
    });
    if (result.ok) audit.created("tasks", result.data.id);
    return result.ok ? ok({ date, task: result.data }) : result;
  },
});
