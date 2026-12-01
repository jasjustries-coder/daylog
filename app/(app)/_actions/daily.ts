"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { addDays, todayFor } from "@/lib/day";
import { getUserContext, type ServiceContext } from "@/lib/services/context";
import { ensureDay } from "@/lib/services/days";
import * as journal from "@/lib/services/journal";
import { getProfile } from "@/lib/services/profile";
import type { Result } from "@/lib/services/result";
import * as tasks from "@/lib/services/tasks";
import * as time from "@/lib/services/time-entries";
import { runLogged } from "./logged";

/**
 * Server actions for the daily loop (Today tasks and timer, Plan tomorrow, Reflect). Thin wrappers over
 * lib/services: they resolve which day is meant on the server, then refresh the page data on success.
 */
async function run<T>(fn: (ctx: ServiceContext) => Promise<Result<T>>): Promise<Result<T>> {
  const ctx = await getUserContext();
  const result = await fn(ctx);
  if (result.ok) refresh();
  return result;
}

async function dayIdFor(ctx: ServiceContext, offset: 0 | 1, at?: Date): Promise<string> {
  const profile = await getProfile(ctx);
  return (await ensureDay(ctx, addDays(todayFor(profile, at), offset))).id;
}

// ---------------------------------------------------------------- tasks (FR-TASK-1/2, FR-PLAN-1/2)

/** A task added on Today during the day (FR-TASK-2). Queued offline: lands on the day it was added. */
export async function addTodayTask(input: unknown, unplanned: boolean, meta?: unknown) {
  return runLogged("task.add", meta, async (ctx, op) =>
    tasks.createTask(ctx, await dayIdFor(ctx, 0, op.at), input, { unplanned: unplanned !== false, id: op.id }),
  );
}

/** A task planned for tomorrow (FR-PLAN-1). */
export async function addTomorrowTask(input: unknown) {
  return run(async (ctx) => tasks.createTask(ctx, await dayIdFor(ctx, 1), input, { unplanned: false }));
}

export async function updateTask(id: string, input: unknown) {
  return run((ctx) => tasks.updateTask(ctx, id, input));
}

export async function setTaskStatus(id: string, status: string, reason?: string | null, meta?: unknown) {
  return runLogged("task.status", meta, (ctx, op) => tasks.setTaskStatus(ctx, id, status, reason, { at: op.at }));
}

export async function deleteTask(id: string) {
  return run((ctx) => tasks.softDeleteTask(ctx, id));
}

export async function restoreTask(id: string) {
  return run((ctx) => tasks.restoreTask(ctx, id));
}

/** Carry the selected unfinished tasks into tomorrow (FR-PLAN-2). */
export async function carryOverToTomorrow(taskIds: string[]) {
  return run(async (ctx) => {
    const profile = await getProfile(ctx);
    return tasks.carryOverTasks(ctx, taskIds, addDays(todayFor(profile), 1));
  });
}

// ---------------------------------------------------------------- timer and time entries (FR-TASK-3/4)

export async function startTimer(taskId: string, meta?: unknown) {
  return runLogged("timer.start", meta, (ctx, op) => time.startTimer(ctx, taskId, { at: op.at, id: op.id }));
}

export async function stopTimer(meta?: unknown) {
  return runLogged("timer.stop", meta, (ctx, op) => time.stopTimer(ctx, { at: op.at }));
}

export async function addTimeEntry(dayId: string, input: unknown) {
  return run((ctx) => time.createTimeEntry(ctx, dayId, input));
}

export async function updateTimeEntry(id: string, input: unknown) {
  return run((ctx) => time.updateTimeEntry(ctx, id, input));
}

export async function deleteTimeEntry(id: string) {
  return run((ctx) => time.softDeleteTimeEntry(ctx, id));
}

export async function restoreTimeEntry(id: string) {
  return run((ctx) => time.restoreTimeEntry(ctx, id));
}

// ---------------------------------------------------------------- journal (FR-JRNL-1/2/3, FR-DAY-3)

export async function saveReflection(dayId: string, input: unknown) {
  return run((ctx) => journal.saveReflection(ctx, dayId, input));
}

export async function setMoodEnergy(dayId: string, input: unknown, meta?: unknown) {
  return runLogged("mood", meta, (ctx) => journal.setMoodEnergy(ctx, dayId, input));
}

/** Close day (FR-DAY-3). With an empty reflection it goes straight to /reflect (server redirect, no race with refresh). */
export async function closeDay(dayId: string) {
  const result = await run((ctx) => journal.closeDay(ctx, dayId));
  if (result.ok && result.data.reflectionEmpty) redirect("/reflect");
  return result;
}

export async function reopenDay(dayId: string) {
  return run((ctx) => journal.reopenDay(ctx, dayId));
}

export async function addNote(input: unknown) {
  return run((ctx) => journal.createNote(ctx, input));
}

export async function updateNote(id: string, input: unknown) {
  return run((ctx) => journal.updateNote(ctx, id, input));
}

export async function deleteNote(id: string) {
  return run((ctx) => journal.softDeleteNote(ctx, id));
}

export async function restoreNote(id: string) {
  return run((ctx) => journal.restoreNote(ctx, id));
}
