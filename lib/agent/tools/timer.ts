import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { fail, ok } from "@/lib/services/result";
import { getTask } from "@/lib/services/tasks";
import { getRunningTimer, startTimer, stopTimer } from "@/lib/services/time-entries";
import { defineTool } from "../registry";
import { idField } from "./shared";

export const startTimerTool = defineTool({
  name: "start_timer",
  title: "Start a timer",
  description:
    'Starts the timer on a task now and marks the task "doing". Only one timer runs at a time: a running timer on ' +
    "another task is stopped first.",
  scope: "write",
  input: z.object({ task_id: idField("task") }),
  example: { task_id: "0b7c8d7e-3f5a-4e8b-9c1d-2a3b4c5d6e7f" },
  handler: async (ctx, input, audit) => {
    const task = await getTask(ctx, input.task_id);
    if (!task) return fail("That task no longer exists.");
    const running = await getRunningTimer(ctx);
    if (running) await audit.snapshot("time_entries", running.id);
    await audit.snapshot("tasks", task.id);
    const result = await startTimer(ctx, task.id);
    if (!result.ok) return result;
    audit.created("time_entries", result.data.id);
    return ok({ time_entry: result.data, stopped_previous: running ? running.id : null });
  },
});

export const stopTimerTool = defineTool({
  name: "stop_timer",
  title: "Stop the timer",
  description: "Stops the running timer now, if there is one. Returns the finished time entry, or null.",
  scope: "write",
  input: z.object({}),
  example: {},
  handler: async (ctx, _input, audit) => {
    const running = await getRunningTimer(ctx);
    if (!running) return ok({ time_entry: null });
    await audit.snapshot("time_entries", running.id);
    const result = await stopTimer(ctx);
    return result.ok ? ok({ time_entry: result.data }) : result;
  },
});
