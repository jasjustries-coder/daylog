"use server";

import { refresh } from "next/cache";
import { getUserContext, type ServiceContext } from "@/lib/services/context";
import * as planning from "@/lib/services/planning";
import type { Result } from "@/lib/services/result";

/** Thin server actions over lib/services/planning (FR-PLAN-3/4/5): validation lives there. */
async function run<T>(fn: (ctx: ServiceContext) => Promise<Result<T>>): Promise<Result<T>> {
  const ctx = await getUserContext();
  const result = await fn(ctx);
  if (result.ok) refresh();
  return result;
}

export async function planWorkout(input: unknown) {
  return run((ctx) => planning.planWorkout(ctx, input));
}

export async function startPlannedWorkout(id: string) {
  // No refresh: the caller navigates to the workout.
  const ctx = await getUserContext();
  return planning.startPlannedWorkout(ctx, id);
}

export async function addPlannedMealItem(input: unknown) {
  return run((ctx) => planning.addPlannedMealItem(ctx, input));
}

export async function removePlannedMealItem(id: string) {
  return run((ctx) => planning.removePlannedMealItem(ctx, id));
}

export async function restorePlannedMealItem(id: string) {
  return run((ctx) => planning.restorePlannedMealItem(ctx, id));
}

export async function rescheduleTask(id: string, input: unknown) {
  return run((ctx) => planning.rescheduleTask(ctx, id, input));
}
