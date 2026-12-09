import "server-only";

import { resolveOpTime } from "@/lib/offline-queue";
import { opMetaSchema } from "@/lib/schemas/offline";
import type { Json } from "@/lib/supabase/database.types";
import type { ServiceContext } from "./context";
import { fail, ok, ServiceError, type Result } from "./result";

/** What a logging service call gets from the op: the client op id (also the id of a created row) and its time. */
export type OpContext = { id: string | undefined; at: Date };

/**
 * Runs one logging operation at most once per op id (offline queue, FR-MOB-7). A queued replay first looks
 * the id up in `offline_ops` and returns the stored result when the first attempt already succeeded (its
 * response was lost). Successful ops are recorded afterwards. A failed lookup throws, so the client retries.
 */
export async function runOp<T>(
  ctx: ServiceContext,
  kind: string,
  meta: unknown,
  fn: (op: OpContext) => Promise<Result<T>>,
): Promise<Result<T>> {
  const parsed = opMetaSchema.safeParse(meta ?? {});
  if (!parsed.success) return fail("Invalid request");
  const { id, replay } = parsed.data;

  if (id && replay) {
    const { data, error } = await ctx.db
      .from("offline_ops")
      .select("result")
      .eq("user_id", ctx.userId)
      .eq("op_id", id)
      .maybeSingle();
    if (error) throw new ServiceError("Could not check the queued change", error.code);
    if (data) return ok(data.result as T);
  }

  const result = await fn({ id, at: resolveOpTime(parsed.data) });
  if (result.ok && id) {
    const { error } = await ctx.db.rpc("record_offline_op", {
      p_op_id: id,
      p_kind: kind,
      p_result: (result.data ?? null) as Json,
    });
    // The write itself succeeded; a missing record only matters if this exact response is also lost.
    if (error) console.error("record_offline_op failed", error.code);
  }
  return result;
}
