import "server-only";

import { carriedCopy, isUnfinished, TASK_STATUSES } from "@/lib/tasks";
import type { Tables } from "@/lib/supabase/database.types";
import { idSchema } from "@/lib/schemas/settings";
import { skipSchema, taskSchema } from "@/lib/schemas/daily";
import { z } from "zod";
import "@/lib/zod-config";
import type { ServiceContext } from "./context";
import { ensureDay, setDayStatusInProgress } from "./days";
import { ownsRow } from "./ownership";
import { dbFail, fail, fromZodError, ok, ServiceError, type Result } from "./result";

/** Tasks (FR-PLAN-1/2, FR-TASK-1/2). Score updates come from the database triggers, never from here. */
export type Task = Tables<"tasks">;

const statusSchema = z.enum(TASK_STATUSES);

export async function listTasks(ctx: ServiceContext, dayId: string): Promise<Task[]> {
  const { data, error } = await ctx.db
    .from("tasks")
    .select("*")
    .eq("user_id", ctx.userId)
    .eq("day_id", dayId)
    .is("deleted_at", null);
  if (error) throw new ServiceError("Could not load tasks", error.code);
  return data ?? [];
}

/** One live task, or null. */
export async function getTask(ctx: ServiceContext, id: unknown): Promise<Task | null> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return null;
  const { data, error } = await ctx.db
    .from("tasks")
    .select("*")
    .eq("id", parsed.data)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new ServiceError("Could not load the task", error.code);
  return data;
}

/** Adds a task to a day the caller already resolved (today or tomorrow). */
export async function createTask(
  ctx: ServiceContext,
  dayId: string,
  input: unknown,
  opts: { unplanned: boolean; id?: string },
): Promise<Result<Task>> {
  const parsed = taskSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  if (!(await ownsRow(ctx, "days", dayId))) return fail("Unknown day");
  if (parsed.data.category_id && !(await ownsRow(ctx, "categories", parsed.data.category_id))) {
    return fail("Unknown category", { category_id: "Unknown category" });
  }
  const { data, error } = await ctx.db
    .from("tasks")
    .insert({
      ...parsed.data,
      ...(opts.id ? { id: opts.id } : {}),
      day_id: dayId,
      user_id: ctx.userId,
      is_unplanned: opts.unplanned,
    })
    .select("*")
    .single();
  if (error || !data) return dbFail(error, "Could not add the task.");
  return ok(data);
}

export async function updateTask(ctx: ServiceContext, id: unknown, input: unknown): Promise<Result<Task>> {
  const idParsed = idSchema.safeParse(id);
  if (!idParsed.success) return fail("Unknown task");
  const parsed = taskSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  if (parsed.data.category_id && !(await ownsRow(ctx, "categories", parsed.data.category_id))) {
    return fail("Unknown category", { category_id: "Unknown category" });
  }
  const { data, error } = await ctx.db
    .from("tasks")
    .update(parsed.data)
    .eq("id", idParsed.data)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .select("*")
    .maybeSingle();
  if (error) return dbFail(error, "Could not save the task.");
  if (!data) return fail("That task no longer exists.");
  return ok(data);
}

/**
 * Status change (FR-TASK-1). Done stamps completed_at; skipped keeps an optional one-line reason.
 * Finishing or skipping a task stops its running timer. Marks the day in progress.
 */
export async function setTaskStatus(
  ctx: ServiceContext,
  id: unknown,
  status: unknown,
  reason?: unknown,
  opts: { at?: Date } = {},
): Promise<Result<Task>> {
  const idParsed = idSchema.safeParse(id);
  if (!idParsed.success) return fail("Unknown task");
  const statusParsed = statusSchema.safeParse(status);
  if (!statusParsed.success) return fail("Unknown status");
  const reasonParsed = skipSchema.safeParse({ reason });
  if (!reasonParsed.success) return fromZodError(reasonParsed.error);
  const next = statusParsed.data;
  const at = (opts.at ?? new Date()).toISOString();

  const { data, error } = await ctx.db
    .from("tasks")
    .update({
      status: next,
      completed_at: next === "done" ? at : null,
      skip_reason: next === "skipped" ? reasonParsed.data.reason : null,
    })
    .eq("id", idParsed.data)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .select("*")
    .maybeSingle();
  if (error) return dbFail(error, "Could not update the task.");
  if (!data) return fail("That task no longer exists.");

  if (next === "done" || next === "skipped") {
    const stop = await ctx.db
      .from("time_entries")
      .update({ ended_at: at })
      .eq("user_id", ctx.userId)
      .eq("task_id", data.id)
      .lte("started_at", at)
      .is("ended_at", null)
      .is("deleted_at", null);
    if (stop.error) return dbFail(stop.error, "Task saved, but its timer could not be stopped.");
  }
  if (next !== "todo") await setDayStatusInProgress(ctx, data.day_id);
  return ok(data);
}

async function setDeleted(ctx: ServiceContext, id: unknown, deleted: boolean): Promise<Result<{ id: string }>> {
  const idParsed = idSchema.safeParse(id);
  if (!idParsed.success) return fail("Unknown task");
  const { data, error } = await ctx.db
    .from("tasks")
    .update({ deleted_at: deleted ? new Date().toISOString() : null })
    .eq("id", idParsed.data)
    .eq("user_id", ctx.userId)
    .select("id")
    .maybeSingle();
  if (error) return dbFail(error);
  if (!data) return fail("That task no longer exists.");
  return ok({ id: data.id });
}

export const softDeleteTask = (ctx: ServiceContext, id: unknown) => setDeleted(ctx, id, true);
export const restoreTask = (ctx: ServiceContext, id: unknown) => setDeleted(ctx, id, false);

const carrySchema = z.array(idSchema).min(1, "Select at least one task").max(100, "Carry at most 100 tasks at once");

/**
 * Carry-over (FR-PLAN-2): copies the selected unfinished tasks onto `toDate` with a link to the original and
 * carry count + 1. Tasks already carried into that day are skipped, so a double tap never duplicates.
 */
export async function carryOverTasks(
  ctx: ServiceContext,
  taskIds: unknown,
  toDate: string,
): Promise<Result<{ carried: number }>> {
  const parsed = carrySchema.safeParse(taskIds);
  if (!parsed.success) return fromZodError(parsed.error);
  const target = await ensureDay(ctx, toDate);

  const [originals, existing] = await Promise.all([
    ctx.db.from("tasks").select("*").eq("user_id", ctx.userId).in("id", parsed.data).is("deleted_at", null),
    ctx.db
      .from("tasks")
      .select("carried_from_task_id")
      .eq("user_id", ctx.userId)
      .eq("day_id", target.id)
      .in("carried_from_task_id", parsed.data)
      .is("deleted_at", null),
  ]);
  if (originals.error) return dbFail(originals.error);
  if (existing.error) return dbFail(existing.error);

  const already = new Set((existing.data ?? []).map((t) => t.carried_from_task_id));
  const rows = (originals.data ?? [])
    .filter((t) => isUnfinished(t.status) && !already.has(t.id) && t.day_id !== target.id)
    .map((t) => ({ ...carriedCopy(t, target.id), user_id: ctx.userId }));
  if (rows.length === 0) return ok({ carried: 0 });

  const { error } = await ctx.db.from("tasks").insert(rows);
  if (error) return dbFail(error, "Could not carry the tasks over.");
  return ok({ carried: rows.length });
}
