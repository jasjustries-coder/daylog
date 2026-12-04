import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { ServiceContext } from "./context";
import { ServiceError } from "./result";

/**
 * Full JSON export of the owner's rows (FR-SET-3 data, FR-AGT-2 `export_data`). Photo files are not included,
 * only their rows (storage paths). Token hashes never leave the database. Soft-deleted rows are kept so an
 * export can restore everything.
 */
export const EXPORT_TABLES = [
  "profiles",
  "days",
  "categories",
  "recurring_rules",
  "tasks",
  "time_entries",
  "exercises",
  "workout_templates",
  "workout_template_items",
  "workouts",
  "workout_sets",
  "foods",
  "meals",
  "meal_items",
  "photos",
  "day_metrics",
  "habits",
  "habit_logs",
  "trackers",
  "tracker_values",
  "notes",
  "spend_categories",
  "spends",
  "tags",
  "taggings",
  "api_tokens",
  "agent_audit_log",
] as const;
export type ExportTable = (typeof EXPORT_TABLES)[number];

/** Columns per table when not `*`: api_tokens leaves out token_hash; notes leave out the generated tsvector. */
const COLUMNS: Partial<Record<ExportTable, string>> = {
  api_tokens: "id, user_id, name, token_prefix, scope, expires_at, last_used_at, revoked_at, created_at, updated_at",
  notes: "id, user_id, entity_type, entity_id, body_md, created_at, updated_at, deleted_at",
};

const PAGE = 1000;

export type DataExport = {
  format: "daylog-export";
  version: 1;
  exported_at: string;
  user_id: string;
  tables: Record<ExportTable, Record<string, unknown>[]>;
};

export async function exportAllData(ctx: ServiceContext): Promise<DataExport> {
  // Table names come from the fixed list above; the generic name defeats supabase-js inference.
  const db = ctx.db as unknown as SupabaseClient;
  const tables = {} as Record<ExportTable, Record<string, unknown>[]>;
  for (const table of EXPORT_TABLES) {
    const ownerColumn = table === "profiles" ? "id" : "user_id";
    const rows: Record<string, unknown>[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db
        .from(table)
        .select(COLUMNS[table] ?? "*")
        .eq(ownerColumn, ctx.userId)
        .order("created_at")
        .order("id")
        .range(from, from + PAGE - 1);
      if (error) throw new ServiceError(`Could not export ${table}`, error.code);
      rows.push(...((data ?? []) as unknown as Record<string, unknown>[]));
      if (!data || data.length < PAGE) break;
    }
    tables[table] = rows;
  }
  return { format: "daylog-export", version: 1, exported_at: new Date().toISOString(), user_id: ctx.userId, tables };
}
