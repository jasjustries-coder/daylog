import "server-only";

import { timeEntrySchema } from "@/lib/schemas/daily";
import { idSchema } from "@/lib/schemas/settings";
import type { Tables } from "@/lib/supabase/database.types";
import { dayTimeToInstant, parseHm } from "@/lib/time";
import type { ServiceContext } from "./context";
import { setDayStatusInProgress } from "./days";
import { getProfile } from "./profile";
import { dbFail, fail, fromZodError, ok, ServiceError, type Result } from "./result";

export type RunningTimer = { id: string; startedAt: string; taskId: string | null; taskTitle: string | null };
export type TimeEntry = Tables<"time_entries">;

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

/** Every entry of a day (finished and running), oldest first. */
export async function listTimeEntries(ctx: ServiceContext, dayId: string): Promise<TimeEntry[]> {
  const { data, error } = await ctx.db
    .from("time_entries")
    .select("*")
    .eq("user_id", ctx.userId)
    .eq("day_id", dayId)
    .is("deleted_at", null)
    .order("started_at", { ascending: true });
  if (error) throw new ServiceError("Could not load time entries", error.code);
  return data ?? [];
}

/** Stops the running timer at `at` (a queued stop uses the time it was tapped), never before it started. */
async function stopRunning(ctx: ServiceContext, at: Date = new Date()): Promise<Result<TimeEntry | null>> {
  const running = await ctx.db
    .from("time_entries")
    .select("id, started_at")
    .eq("user_id", ctx.userId)
    .is("ended_at", null)
    .is("deleted_at", null);
  if (running.error) return dbFail(running.error, "Could not stop the timer.");
  let stopped: TimeEntry | null = null;
  for (const entry of running.data ?? []) {
    const end = new Date(Math.max(at.getTime(), new Date(entry.started_at).getTime()));
    const { data, error } = await ctx.db
      .from("time_entries")
      .update({ ended_at: end.toISOString() })
      .eq("id", entry.id)
      .eq("user_id", ctx.userId)
      .is("ended_at", null)
      .select("*")
      .maybeSingle();
    if (error) return dbFail(error, "Could not stop the timer.");
    stopped ??= data;
  }
  return ok(stopped);
}

/** Stops the running timer, if any (FR-TASK-3). */
export async function stopTimer(ctx: ServiceContext, opts: { at?: Date } = {}): Promise<Result<TimeEntry | null>> {
  return stopRunning(ctx, opts.at);
}

/**
 * Starts a timer on a task (FR-TASK-3). Only one runs at a time: the current one is stopped first, and the
 * partial unique index catches a race, in which case it stops and retries once. The task becomes `doing`.
 */
export async function startTimer(
  ctx: ServiceContext,
  taskId: unknown,
  opts: { at?: Date; id?: string } = {},
): Promise<Result<TimeEntry>> {
  const at = opts.at ?? new Date();
  const idParsed = idSchema.safeParse(taskId);
  if (!idParsed.success) return fail("Unknown task");
  const { data: task, error: taskError } = await ctx.db
    .from("tasks")
    .select("id, day_id, status")
    .eq("id", idParsed.data)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (taskError) return dbFail(taskError);
  if (!task) return fail("That task no longer exists.");

  for (let attempt = 0; attempt < 2; attempt++) {
    const stopped = await stopRunning(ctx, at);
    if (!stopped.ok) return stopped;
    const { data, error } = await ctx.db
      .from("time_entries")
      .insert({
        ...(opts.id ? { id: opts.id } : {}),
        user_id: ctx.userId,
        day_id: task.day_id,
        task_id: task.id,
        started_at: at.toISOString(),
      })
      .select("*")
      .single();
    if (error?.code === "23505" && attempt === 0) continue;
    if (error || !data) return dbFail(error, "Could not start the timer.");
    if (task.status !== "doing") {
      const upd = await ctx.db
        .from("tasks")
        .update({ status: "doing", completed_at: null, skip_reason: null })
        .eq("id", task.id)
        .eq("user_id", ctx.userId);
      if (upd.error) return dbFail(upd.error, "Timer started, but the task could not be marked as doing.");
    }
    await setDayStatusInProgress(ctx, task.day_id);
    return ok(data);
  }
  return fail("Could not start the timer.");
}

type EntryFields = {
  day_id: string;
  task_id: string | null;
  started_at: string;
  ended_at: string;
  note: string | null;
};

/** Validates a manual entry (FR-TASK-4) and turns `HH:MM` on the day into instants (times before the day start = next date). */
async function toEntryFields(ctx: ServiceContext, dayId: unknown, input: unknown): Promise<Result<EntryFields>> {
  const dayParsed = idSchema.safeParse(dayId);
  if (!dayParsed.success) return fail("Unknown day");
  const parsed = timeEntrySchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { data: day, error } = await ctx.db
    .from("days")
    .select("id, date")
    .eq("id", dayParsed.data)
    .eq("user_id", ctx.userId)
    .maybeSingle();
  if (error) return dbFail(error);
  if (!day) return fail("That day no longer exists.");
  if (parsed.data.task_id) {
    const task = await ctx.db
      .from("tasks")
      .select("id")
      .eq("id", parsed.data.task_id)
      .eq("user_id", ctx.userId)
      .maybeSingle();
    if (task.error) return dbFail(task.error);
    if (!task.data) return fail("That task no longer exists.");
  }
  const profile = await getProfile(ctx);
  const start = dayTimeToInstant(day.date, parseHm(parsed.data.start)!, profile.timezone, profile.day_start_hour);
  const end = dayTimeToInstant(day.date, parseHm(parsed.data.end)!, profile.timezone, profile.day_start_hour);
  if (end <= start) return fail("End must be after start", { end: "End must be after start" });
  if (start.getTime() > Date.now()) return fail("That time has not happened yet", { start: "Start is in the future" });
  return ok({
    day_id: day.id,
    task_id: parsed.data.task_id,
    started_at: start.toISOString(),
    ended_at: end.toISOString(),
    note: parsed.data.note,
  });
}

export async function createTimeEntry(ctx: ServiceContext, dayId: unknown, input: unknown): Promise<Result<TimeEntry>> {
  const fields = await toEntryFields(ctx, dayId, input);
  if (!fields.ok) return fields;
  const { data, error } = await ctx.db
    .from("time_entries")
    .insert({ ...fields.data, user_id: ctx.userId })
    .select("*")
    .single();
  if (error || !data) return dbFail(error, "Could not save the time entry.");
  await setDayStatusInProgress(ctx, fields.data.day_id);
  return ok(data);
}

export async function updateTimeEntry(ctx: ServiceContext, id: unknown, input: unknown): Promise<Result<TimeEntry>> {
  const idParsed = idSchema.safeParse(id);
  if (!idParsed.success) return fail("Unknown time entry");
  const { data: current, error: currentError } = await ctx.db
    .from("time_entries")
    .select("day_id")
    .eq("id", idParsed.data)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (currentError) return dbFail(currentError);
  if (!current) return fail("That time entry no longer exists.");
  const fields = await toEntryFields(ctx, current.day_id, input);
  if (!fields.ok) return fields;
  const { data, error } = await ctx.db
    .from("time_entries")
    .update(fields.data)
    .eq("id", idParsed.data)
    .eq("user_id", ctx.userId)
    .select("*")
    .maybeSingle();
  if (error) return dbFail(error, "Could not save the time entry.");
  if (!data) return fail("That time entry no longer exists.");
  return ok(data);
}

async function setDeleted(ctx: ServiceContext, id: unknown, deleted: boolean): Promise<Result<{ id: string }>> {
  const idParsed = idSchema.safeParse(id);
  if (!idParsed.success) return fail("Unknown time entry");
  // A restored running timer could clash with a newer one, so deleting a running entry also ends it.
  const { data, error } = await ctx.db
    .from("time_entries")
    .update(deleted ? { deleted_at: new Date().toISOString() } : { deleted_at: null })
    .eq("id", idParsed.data)
    .eq("user_id", ctx.userId)
    .select("id, ended_at")
    .maybeSingle();
  if (error) return dbFail(error);
  if (!data) return fail("That time entry no longer exists.");
  if (deleted && !data.ended_at) {
    await ctx.db.from("time_entries").update({ ended_at: new Date().toISOString() }).eq("id", data.id);
  }
  return ok({ id: data.id });
}

export const softDeleteTimeEntry = (ctx: ServiceContext, id: unknown) => setDeleted(ctx, id, true);
export const restoreTimeEntry = (ctx: ServiceContext, id: unknown) => setDeleted(ctx, id, false);
