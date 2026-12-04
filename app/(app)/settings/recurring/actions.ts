"use server";

import { refresh } from "next/cache";
import { getUserContext, type ServiceContext } from "@/lib/services/context";
import * as recurring from "@/lib/services/recurring";
import type { Result } from "@/lib/services/result";

/** Thin server actions over lib/services/recurring (FR-PLAN-6). */
async function run<T>(fn: (ctx: ServiceContext) => Promise<Result<T>>): Promise<Result<T>> {
  const ctx = await getUserContext();
  const result = await fn(ctx);
  if (result.ok) refresh();
  return result;
}

export async function createRule(input: unknown) {
  return run((ctx) => recurring.createRule(ctx, input));
}
export async function updateRule(id: string, input: unknown) {
  return run((ctx) => recurring.updateRule(ctx, id, input));
}
export async function deleteRule(id: string) {
  return run((ctx) => recurring.softDeleteRule(ctx, id));
}
export async function restoreRule(id: string) {
  return run((ctx) => recurring.restoreRule(ctx, id));
}
