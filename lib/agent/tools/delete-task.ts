import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { softDeleteTask } from "@/lib/services/tasks";
import { defineTool } from "../registry";
import { idField } from "./shared";

export const deleteTask = defineTool({
  name: "delete_task",
  title: "Delete a task",
  description:
    "Deletes a task (soft delete). The owner can restore it from Settings → Agent activity for 30 days. Prefer " +
    'update_task with status "skipped" when the task simply did not happen.',
  scope: "write",
  input: z.object({ task_id: idField("task") }),
  example: { task_id: "0b7c8d7e-3f5a-4e8b-9c1d-2a3b4c5d6e7f" },
  handler: async (ctx, input, audit) => {
    const result = await softDeleteTask(ctx, input.task_id);
    if (result.ok) audit.deleted("tasks", result.data.id);
    return result;
  },
});
