import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { canUndo, parseUndo, undoDeadline, undoSteps } from "@/lib/agent/undo";
import { idSchema } from "@/lib/schemas/settings";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ServiceContext } from "./context";
import { dbFail, fail, ok, ServiceError, type Result } from "./result";

/**
 * Settings → Agent activity (FR-AGT-6): what agents changed, with one-tap undo. Undo writes go through the owner's
 * own session (RLS applies, score triggers fire); only the `undone_at` stamp on the audit row uses the service
 * role, because browsers can read the audit log but never write it.
 */
export type AffectedRow = { table: string; id: string; op: "create" | "update" | "delete" };
export type AgentActivity = {
  id: string;
  tool: string;
  tokenName: string | null;
  createdAt: string;
  undoneAt: string | null;
  affected: AffectedRow[];
  undoUntil: string | null;
  canUndo: boolean;
};

export async function listAgentActivity(ctx: ServiceContext, limit = 50): Promise<AgentActivity[]> {
  const { data, error } = await ctx.db
    .from("agent_audit_log")
    .select("id, tool, created_at, undone_at, affected, undo, api_tokens(name)")
    .eq("user_id", ctx.userId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new ServiceError("Could not load agent activity", error.code);
  const now = new Date();
  return (data ?? []).map((row) => {
    const undo = parseUndo(row.undo);
    const affected = ((row.affected as { rows?: AffectedRow[] } | null)?.rows ?? []).filter((r) => r && r.table);
    return {
      id: row.id,
      tool: row.tool,
      tokenName: row.api_tokens?.name ?? null,
      createdAt: row.created_at,
      undoneAt: row.undone_at,
      affected,
      undoUntil: undo && undo.entries.length > 0 ? undoDeadline(row.created_at, undo.entries).toISOString() : null,
      canUndo: canUndo(row, now).ok,
    };
  });
}

export async function undoAgentAction(ctx: ServiceContext, id: unknown): Promise<Result<{ id: string }>> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return fail("Unknown activity");
  const { data: row, error } = await ctx.db
    .from("agent_audit_log")
    .select("id, created_at, undone_at, undo")
    .eq("id", parsed.data)
    .eq("user_id", ctx.userId)
    .maybeSingle();
  if (error) return dbFail(error);
  if (!row) return fail("That activity no longer exists.");
  const check = canUndo(row);
  if (!check.ok) return fail(check.reason);

  // Generic table names come from the stored audit entries, which only the server writes.
  const db = ctx.db as unknown as SupabaseClient;
  for (const step of undoSteps(parseUndo(row.undo)!.entries)) {
    const res = await db.from(step.table).update(step.patch).eq("id", step.id).eq("user_id", ctx.userId);
    if (res.error) return dbFail(res.error, "Could not undo all of it. Try again, or fix it by hand.");
  }

  const stamp = await createAdminClient()
    .from("agent_audit_log")
    .update({ undone_at: new Date().toISOString() })
    .eq("id", row.id)
    .eq("user_id", ctx.userId);
  if (stamp.error) return dbFail(stamp.error, "Undone, but the activity could not be marked.");
  return ok({ id: row.id });
}
