"use server";

import { refresh } from "next/cache";
import { getUserContext, type ServiceContext } from "@/lib/services/context";
import type { Result } from "@/lib/services/result";
import * as spends from "@/lib/services/spends";
import { runLogged } from "../_actions/logged";

/** Thin server actions over lib/services/spends (FR-SPEND-1): validation lives there, page data refreshes here. */
async function run<T>(fn: (ctx: ServiceContext) => Promise<Result<T>>): Promise<Result<T>> {
  const ctx = await getUserContext();
  const result = await fn(ctx);
  if (result.ok) refresh();
  return result;
}

/** Logging action: the offline queue may replay it, so it runs once per op id and lands on the op's day. */
export async function logSpendAction(input: unknown, meta?: unknown) {
  return runLogged("spend.add", meta, async (ctx, op) => {
    const r = await spends.createSpend(ctx, input, { id: op.id, at: op.at });
    return r.ok ? { ok: true as const, data: { id: r.data.id, amount_paise: r.data.amount_paise } } : r;
  });
}

export async function updateSpendAction(id: string, input: unknown) {
  return run((ctx) => spends.updateSpend(ctx, id, input));
}
export async function deleteSpendAction(id: string) {
  return run((ctx) => spends.softDeleteSpend(ctx, id));
}
export async function restoreSpendAction(id: string) {
  return run((ctx) => spends.restoreSpend(ctx, id));
}
