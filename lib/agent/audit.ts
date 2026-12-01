import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Json } from "@/lib/supabase/database.types";
import { redactSecrets } from "./redact";
import type { AgentContext, AuditTable, AuditTrail } from "./registry";
import type { AuditEntry } from "./undo";

/**
 * Collects what one agent write touched and stores it in agent_audit_log (FR-AGT-6). Rows are inserted with the
 * service-role client only; browsers can read their own audit rows but never write them.
 */
export class AuditRecorder implements AuditTrail {
  readonly entries: AuditEntry[] = [];

  constructor(private readonly ctx: AgentContext) {}

  private has(table: AuditTable, id: string) {
    return this.entries.some((e) => e.table === table && e.id === id);
  }

  async snapshot(table: AuditTable, id: string): Promise<void> {
    if (this.has(table, id)) return;
    const { data } = await (this.ctx.db as unknown as SupabaseClient)
      .from(table)
      .select("*")
      .eq("id", id)
      .eq("user_id", this.ctx.userId)
      .maybeSingle();
    if (data) this.entries.push({ table, id, op: "update", before: data as Record<string, unknown> });
  }

  created(table: AuditTable, id: string): void {
    if (!this.has(table, id)) this.entries.push({ table, id, op: "create" });
  }

  deleted(table: AuditTable, id: string): void {
    const existing = this.entries.findIndex((e) => e.table === table && e.id === id);
    if (existing >= 0) this.entries.splice(existing, 1);
    this.entries.push({ table, id, op: "delete" });
  }

  /** Writes the audit row. Never throws: a failed audit write must not turn a saved change into an error. */
  async commit(tool: string, input: unknown): Promise<string | null> {
    const affected = this.entries.map(({ table, id, op }) => ({ table, id, op }));
    const { data, error } = await this.ctx.db
      .from("agent_audit_log")
      .insert({
        user_id: this.ctx.userId,
        token_id: this.ctx.tokenId,
        tool,
        input: (redactSecrets(input ?? {}) ?? {}) as NonNullable<Json>,
        affected: { rows: affected } as NonNullable<Json>,
        undo: this.entries.length > 0 ? ({ entries: this.entries } as unknown as Json) : null,
      })
      .select("id")
      .single();
    if (error) {
      console.error("agent audit write failed", { tool, code: error.code });
      return null;
    }
    return data.id;
  }
}
