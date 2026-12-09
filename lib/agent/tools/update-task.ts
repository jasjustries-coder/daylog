import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { TASK_STATUSES } from "@/lib/tasks";
import { dbTimeToHm } from "@/lib/time";
import { fail, ok } from "@/lib/services/result";
import { getTask, setTaskStatus, updateTask, type Task } from "@/lib/services/tasks";
import { getRunningTimer } from "@/lib/services/time-entries";
import { defineTool } from "../registry";
import { categoryFields, idField, resolveCategory, taskFields, taskPayload, timeField } from "./shared";

export const updateTaskTool = defineTool({
  name: "update_task",
  title: "Update a task",
  description:
    "Changes a task: any of title, category, priority (1–3), planned times (HH:MM, null clears), estimate in " +
    'minutes, and/or status ("todo", "doing", "done", "skipped" with an optional one-line skip_reason). Fields left ' +
    "out keep their value. Marking done or skipped stops the task's running timer.",
  scope: "write",
  input: z.object({
    task_id: idField("task"),
    title: taskFields.title.optional(),
    ...categoryFields,
    priority: taskFields.priority,
    planned_start: timeField.nullable().optional().describe("Planned start HH:MM; null clears it."),
    planned_end: timeField.nullable().optional().describe("Planned end HH:MM; null clears it."),
    est_minutes: z
      .number()
      .int()
      .positive()
      .max(1440)
      .nullable()
      .optional()
      .describe("Estimate in minutes; null clears it."),
    status: z.enum(TASK_STATUSES).optional().describe("New status."),
    skip_reason: z.string().trim().max(120).optional().describe('Why it was skipped (with status "skipped").'),
  }),
  example: { task_id: "0b7c8d7e-3f5a-4e8b-9c1d-2a3b4c5d6e7f", status: "done" },
  handler: async (ctx, input, audit) => {
    const current = await getTask(ctx, input.task_id);
    if (!current) return fail("That task no longer exists.");
    await audit.snapshot("tasks", current.id);

    let task: Task = current;
    const detailKeys = ["title", "category", "category_id", "priority", "planned_start", "planned_end", "est_minutes"];
    if (detailKeys.some((k) => input[k as keyof typeof input] !== undefined)) {
      const category =
        input.category !== undefined || input.category_id !== undefined
          ? await resolveCategory(ctx, input)
          : ok(current.category_id);
      if (!category.ok) return category;
      const payload = taskPayload(
        {
          title: input.title ?? current.title,
          priority: input.priority ?? current.priority,
          planned_start:
            input.planned_start === undefined
              ? (dbTimeToHm(current.planned_start) ?? undefined)
              : (input.planned_start ?? undefined),
          planned_end:
            input.planned_end === undefined
              ? (dbTimeToHm(current.planned_end) ?? undefined)
              : (input.planned_end ?? undefined),
          est_minutes:
            input.est_minutes === undefined ? (current.est_minutes ?? undefined) : (input.est_minutes ?? undefined),
        },
        category.data,
      );
      const saved = await updateTask(ctx, current.id, payload);
      if (!saved.ok) return saved;
      task = saved.data;
    }

    if (input.status) {
      if (input.status === "done" || input.status === "skipped") {
        const running = await getRunningTimer(ctx);
        if (running?.taskId === current.id) await audit.snapshot("time_entries", running.id);
      }
      const saved = await setTaskStatus(ctx, current.id, input.status, input.skip_reason ?? null);
      if (!saved.ok) return saved;
      task = saved.data;
    }
    return ok({ task });
  },
});
