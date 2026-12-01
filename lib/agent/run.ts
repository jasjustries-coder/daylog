import "server-only";

import { fromZodError, ServiceError } from "@/lib/services/result";
import { AuditRecorder } from "./audit";
import type { AgentContext, AgentTool } from "./registry";
import { scopeAllows } from "./tokens";

/**
 * Runs one tool call for REST and MCP alike: scope check (FR-AGT-5), input validation with the tool's Zod
 * schema, the handler (which calls lib/services/*), and the audit row for writes (FR-AGT-6).
 */
export type ToolCallOutcome =
  | { status: 200; body: { ok: true; data: unknown; audit_id?: string | null } }
  | { status: 400 | 403 | 404 | 500; body: { ok: false; error: string; fieldErrors?: Record<string, string> } };

export function readOnlyMessage(toolName: string): string {
  return `This token is read-only, and "${toolName}" changes data. Use a read_write token (Settings → Agent access).`;
}

export async function callTool(ctx: AgentContext, tool: AgentTool, rawInput: unknown): Promise<ToolCallOutcome> {
  if (!scopeAllows(ctx.scope, tool.scope)) {
    return { status: 403, body: { ok: false, error: readOnlyMessage(tool.name) } };
  }
  const parsed = tool.input.safeParse(rawInput ?? {});
  if (!parsed.success) return { status: 400, body: fromZodError(parsed.error) };

  const audit = new AuditRecorder(ctx);
  let outcome: ToolCallOutcome;
  try {
    const result = await tool.handler(ctx, parsed.data, audit);
    outcome = result.ok
      ? { status: 200, body: { ok: true, data: result.data } }
      : {
          status: 400,
          body: result.fieldErrors
            ? { ok: false, error: result.error, fieldErrors: result.fieldErrors }
            : { ok: false, error: result.error },
        };
  } catch (error) {
    if (error instanceof ServiceError) {
      // Service messages are written for people; a database code means the failure was ours, not the input's.
      outcome = { status: error.code ? 500 : 400, body: { ok: false, error: error.message } };
    } else {
      console.error("agent tool failed", { tool: tool.name, error: error instanceof Error ? error.message : error });
      outcome = { status: 500, body: { ok: false, error: "Something went wrong. Try again." } };
    }
  }

  // Every write call is logged, including a partial failure that still changed rows (so it can be undone).
  if (tool.scope === "write" && (outcome.status === 200 || audit.entries.length > 0)) {
    const auditId = await audit.commit(tool.name, rawInput);
    if (outcome.status === 200) outcome.body.audit_id = auditId;
  }
  return outcome;
}
