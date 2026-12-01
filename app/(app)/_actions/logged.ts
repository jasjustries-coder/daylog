import "server-only";

import { refresh } from "next/cache";
import { getUserContext, type ServiceContext } from "@/lib/services/context";
import { runOp, type OpContext } from "@/lib/services/offline-ops";
import type { Result } from "@/lib/services/result";

/**
 * Wrapper for logging server actions that the offline queue may replay (FR-MOB-7): runs the service once per
 * op id (`meta`), with the op's time, and refreshes the page data on success.
 */
export async function runLogged<T>(
  kind: string,
  meta: unknown,
  fn: (ctx: ServiceContext, op: OpContext) => Promise<Result<T>>,
  opts: { refresh?: boolean } = {},
): Promise<Result<T>> {
  const ctx = await getUserContext();
  const result = await runOp(ctx, kind, meta, (op) => fn(ctx, op));
  if (result.ok && opts.refresh !== false) refresh();
  return result;
}
