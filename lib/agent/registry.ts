import type { z } from "zod";
import type { ServiceContext } from "@/lib/services/context";
import type { Result } from "@/lib/services/result";
import type { TokenScope, ToolScope } from "./tokens";

/**
 * One tool registry for both the MCP server (/api/mcp) and the REST API (/api/v1/<tool>), FR-AGT-2/3/4.
 * A tool is a name, an LLM-friendly description with units, a Zod input schema with one example, a scope and a
 * handler that calls lib/services/* — never the database directly for business logic.
 */

/** A service context built from a bearer token: service-role client, owner's user id, token id and scope. */
export type AgentContext = ServiceContext & { tokenId: string; scope: TokenScope };

/** Tables an agent write can touch; every one has `deleted_at`, so creates undo as soft deletes. */
export type AuditTable =
  | "days"
  | "tasks"
  | "time_entries"
  | "workouts"
  | "workout_sets"
  | "exercises"
  | "meals"
  | "meal_items"
  | "foods"
  | "day_metrics"
  | "notes"
  | "photos"
  | "tracker_values"
  | "spends";

/** What a write handler reports so the call can be audited and undone (FR-AGT-6). */
export interface AuditTrail {
  /** Reads the row as it is now; call before changing it. Only the first snapshot of a row is kept. */
  snapshot(table: AuditTable, id: string): Promise<void>;
  created(table: AuditTable, id: string): void;
  /** A soft delete (sets deleted_at); undo restores it. */
  deleted(table: AuditTable, id: string): void;
}

export type AgentTool<S extends z.ZodType = z.ZodType> = {
  name: string;
  title: string;
  /** Written for LLMs: what it does, units (kg, kcal, minutes), dates as YYYY-MM-DD in the owner's time zone. */
  description: string;
  scope: ToolScope;
  input: S;
  /** One valid example input (FR-AGT-8); shown in tool descriptions and the OpenAPI spec. */
  example: z.input<S>;
  handler: (ctx: AgentContext, input: z.output<S>, audit: AuditTrail) => Promise<Result<unknown>>;
};

export function defineTool<S extends z.ZodType>(tool: AgentTool<S>): AgentTool<S> {
  return tool;
}
