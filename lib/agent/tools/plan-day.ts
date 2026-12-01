import "server-only";

import { z } from "zod";
import { ensureDay } from "@/lib/services/days";
import { createTask, type Task } from "@/lib/services/tasks";
import { fail, ok } from "@/lib/services/result";
import { defineTool } from "../registry";
import { dateField, resolveCategory, taskFields, taskPayload, today, tomorrow } from "./shared";

export const planDay = defineTool({
  name: "plan_day",
  title: "Plan a day",
  description:
    "Adds planned tasks to today or a future date (default: tomorrow), like the Plan tomorrow screen. Tasks are " +
    "appended; existing tasks stay. Times are 24-hour HH:MM local time, estimates in minutes, priority 1 (high) to " +
    "3 (low). Recurring tasks for that weekday are added automatically when the day is first created.",
  scope: "write",
  input: z.object({
    date: dateField.optional().describe("Local date YYYY-MM-DD, today or later. Default: tomorrow."),
    tasks: z.array(z.object(taskFields)).min(1).max(50).describe("Tasks to add, in order."),
  }),
  example: {
    date: "2026-12-02",
    tasks: [
      { title: "Write weekly report", category: "Work", planned_start: "09:30", planned_end: "11:00", priority: 1 },
      { title: "Gym — push day", category: "Health", est_minutes: 60 },
    ],
  },
  handler: async (ctx, input, audit) => {
    const { today: todayDate } = await today(ctx);
    const date = input.date ?? (await tomorrow(ctx));
    if (date < todayDate) return fail("plan_day plans today or a future date. Use add_task for past days.");
    const day = await ensureDay(ctx, date);
    const created: Task[] = [];
    for (const t of input.tasks) {
      const category = await resolveCategory(ctx, t);
      if (!category.ok) return category;
      const result = await createTask(ctx, day.id, taskPayload(t, category.data), { unplanned: false });
      if (!result.ok) return { ...result, error: `Task "${t.title}": ${result.error}` };
      audit.created("tasks", result.data.id);
      created.push(result.data);
    }
    return ok({ date, day_id: day.id, tasks: created });
  },
});
