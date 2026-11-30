"use server";

import { refresh } from "next/cache";
import { getUserContext } from "@/lib/services/context";
import { setHabitDone } from "@/lib/services/habit-logs";
import { updateDayEntry } from "@/lib/services/history";
import { saveDayMetrics } from "@/lib/services/metrics";

/** Body metrics for today from the Today card / quick-add sheet (FR-HAB-1). */
export async function saveTodayMetrics(dayId: string, input: unknown) {
  const ctx = await getUserContext();
  const result = await saveDayMetrics(ctx, dayId, input, { markInProgress: true });
  if (result.ok) refresh();
  return result;
}

/** Habit chip on Today (FR-HAB-2). */
export async function toggleHabit(input: unknown) {
  const ctx = await getUserContext();
  const result = await setHabitDone(ctx, input);
  if (result.ok) refresh();
  return result;
}

/** Day view edit mode (FR-HIST-1 "edit button"). */
export async function saveDayEntry(date: string, input: unknown) {
  const ctx = await getUserContext();
  const result = await updateDayEntry(ctx, date, input);
  if (result.ok) refresh();
  return result;
}
