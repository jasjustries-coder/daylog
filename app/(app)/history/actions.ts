"use server";

import { refresh } from "next/cache";
import { getUserContext } from "@/lib/services/context";
import { setHabitDone } from "@/lib/services/habit-logs";
import { updateDayEntry } from "@/lib/services/history";
import { saveDayMetrics } from "@/lib/services/metrics";
import { runLogged } from "../_actions/logged";

/** Body metrics for today from the Today card / quick-add sheet (FR-HAB-1). */
export async function saveTodayMetrics(dayId: string, input: unknown, meta?: unknown) {
  return runLogged("metrics", meta, (ctx) => saveDayMetrics(ctx, dayId, input, { markInProgress: true }));
}

/** Habit chip on Today (FR-HAB-2). */
export async function toggleHabit(input: unknown, meta?: unknown) {
  return runLogged("habit.toggle", meta, (ctx) => setHabitDone(ctx, input));
}

/** Day view edit mode (FR-HIST-1 "edit button"). */
export async function saveDayEntry(date: string, input: unknown) {
  const ctx = await getUserContext();
  const result = await updateDayEntry(ctx, date, input);
  if (result.ok) refresh();
  return result;
}
