import "server-only";

import type { ServiceContext } from "./context";
import { ServiceError } from "./result";

export type RunningTimer = { id: string; startedAt: string; taskId: string | null; taskTitle: string | null };

/** The one running timer (FR-TASK-3), or null. */
export async function getRunningTimer(ctx: ServiceContext): Promise<RunningTimer | null> {
  const { data, error } = await ctx.db
    .from("time_entries")
    .select("id, started_at, task_id, tasks(title)")
    .eq("user_id", ctx.userId)
    .is("ended_at", null)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new ServiceError("Could not load the running timer", error.code);
  if (!data) return null;
  return { id: data.id, startedAt: data.started_at, taskId: data.task_id, taskTitle: data.tasks?.title ?? null };
}
