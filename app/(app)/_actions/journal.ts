"use server";

import { refresh } from "next/cache";
import { getUserContext, type ServiceContext } from "@/lib/services/context";
import { setHabitValue as setHabitValueService } from "@/lib/services/habit-logs";
import type { Result } from "@/lib/services/result";
import * as tags from "@/lib/services/tags";
import { setTrackerValue as setTrackerValueService } from "@/lib/services/trackers";
import { runLogged } from "./logged";

/** Server actions for tags, tracker values and numeric habits (FR-JRNL-4, FR-HAB-2/3). Thin wrappers. */
async function run<T>(fn: (ctx: ServiceContext) => Promise<Result<T>>): Promise<Result<T>> {
  const ctx = await getUserContext();
  const result = await fn(ctx);
  if (result.ok) refresh();
  return result;
}

// ---------------------------------------------------------------- tags on items

export async function addTag(input: unknown) {
  return run((ctx) => tags.addTagTo(ctx, input));
}

export async function removeTag(input: unknown) {
  return run((ctx) => tags.removeTagFrom(ctx, input));
}

// ---------------------------------------------------------------- Settings → Tags

export async function createTag(input: unknown) {
  return run((ctx) => tags.createTag(ctx, input));
}

export async function renameTag(id: string, input: unknown) {
  return run((ctx) => tags.renameTag(ctx, id, input));
}

export async function deleteTag(id: string) {
  return run((ctx) => tags.softDeleteTag(ctx, id));
}

export async function restoreTag(id: string) {
  return run((ctx) => tags.restoreTag(ctx, id));
}

// ---------------------------------------------------------------- trackers and habits

export async function setTrackerValue(input: unknown, meta?: unknown) {
  return runLogged("tracker", meta, (ctx) => setTrackerValueService(ctx, input));
}

export async function setHabitValue(input: unknown, meta?: unknown) {
  return runLogged("habit.value", meta, (ctx) => setHabitValueService(ctx, input));
}
