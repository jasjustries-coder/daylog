/**
 * Pure helpers for restoring a JSON export (FR-SET-4): validation, preview counts and id remapping.
 * Used in the browser (preview) and on the server (before calling `import_user_data`).
 */
import { z } from "zod";
import "@/lib/zod-config";
import { EXPORT_FORMAT, EXPORT_VERSION } from "./data-export";

/** Tables restored, in foreign-key order (same order as `import_user_data`). `profiles` only in Replace mode. */
export const IMPORT_TABLES = [
  "profiles",
  "categories",
  "spend_categories",
  "recurring_rules",
  "exercises",
  "workout_templates",
  "workout_template_items",
  "foods",
  "habits",
  "trackers",
  "tags",
  "days",
  "tasks",
  "time_entries",
  "workouts",
  "workout_sets",
  "meals",
  "meal_items",
  "photos",
  "day_metrics",
  "habit_logs",
  "tracker_values",
  "notes",
  "taggings",
  "spends",
] as const;
export type ImportTable = (typeof IMPORT_TABLES)[number];

/** In the export but never restored: tokens can't be restored without their hash, and the audit log is history. */
export const NOT_RESTORED_TABLES = ["api_tokens", "agent_audit_log"] as const;

export type ImportMode = "merge" | "replace";
export const importModeSchema = z.enum(["merge", "replace"]);

/** Typed confirmation for Replace mode. */
export const REPLACE_CONFIRM_WORD = "RESTORE";

export type Row = Record<string, unknown> & { id: string };

const rowSchema = z.looseObject({ id: z.uuid({ message: "Every row needs a valid id" }) });

export const importFileSchema = z.object({
  format: z.literal(EXPORT_FORMAT, { message: "This is not a Daylog export file" }),
  version: z.number().int().positive(),
  schema_version: z.string().optional(),
  exported_at: z.string(),
  user_id: z.string().optional(),
  tables: z.record(z.string(), z.array(rowSchema)),
});
export type ImportFile = {
  version: number;
  exported_at: string;
  schema_version?: string;
  tables: Record<string, Row[]>;
};

export type ValidateResult = { ok: true; file: ImportFile } | { ok: false; error: string };

/** Parses JSON text or an already parsed value, checks the format and version. */
export function validateImport(input: unknown): ValidateResult {
  let value = input;
  if (typeof input === "string") {
    try {
      value = JSON.parse(input);
    } catch {
      return { ok: false, error: "The file is not valid JSON." };
    }
  }
  if (value && typeof value === "object" && "version" in value) {
    const version = (value as { version: unknown }).version;
    if (typeof version === "number" && version > EXPORT_VERSION)
      return {
        ok: false,
        error: `This export is version ${version}; this app reads up to ${EXPORT_VERSION}. Update the app first.`,
      };
  }
  const parsed = importFileSchema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.length ? ` (${issue.path.join(".")})` : "";
    return { ok: false, error: `${issue?.message ?? "Invalid export file"}${where}` };
  }
  return { ok: true, file: parsed.data as ImportFile };
}

export type PreviewRow = { table: string; rows: number; restored: boolean };

/** Rows per table in the file, restorable tables first in restore order, then the ones that are skipped. */
export function previewCounts(file: ImportFile): PreviewRow[] {
  const known = new Set<string>(IMPORT_TABLES);
  const out: PreviewRow[] = [];
  for (const t of IMPORT_TABLES)
    if (file.tables[t]?.length) out.push({ table: t, rows: file.tables[t].length, restored: true });
  for (const [t, rows] of Object.entries(file.tables))
    if (!known.has(t) && rows.length) out.push({ table: t, rows: rows.length, restored: false });
  return out;
}

export function totalRows(preview: readonly PreviewRow[]): number {
  return preview.filter((p) => p.restored).reduce((s, p) => s + p.rows, 0);
}

// ---------------------------------------------------------------- id remapping

/** Rows already in the database that a unique key (or a same-name library item) would collide with. */
export type ExistingKeys = {
  days: { id: string; date: string }[];
  tags: { id: string; name: string }[];
  categories: { id: string; name: string; deleted_at: string | null }[];
  spend_categories: { id: string; name: string; deleted_at: string | null }[];
  day_metrics: { id: string; day_id: string }[];
  habit_logs: { id: string; habit_id: string; day_id: string }[];
  tracker_values: { id: string; tracker_id: string; day_id: string }[];
  taggings: { id: string; tag_id: string; entity_type: string; entity_id: string }[];
};

export const EMPTY_EXISTING: ExistingKeys = {
  days: [],
  tags: [],
  categories: [],
  spend_categories: [],
  day_metrics: [],
  habit_logs: [],
  tracker_values: [],
  taggings: [],
};

type KeySpec = { table: keyof ExistingKeys; columns: string[]; liveOnly?: boolean };

/** Parents first: their new ids feed the children's keys. */
const PARENT_KEYS: KeySpec[] = [
  { table: "days", columns: ["date"] },
  { table: "tags", columns: ["name"] },
  { table: "categories", columns: ["name"], liveOnly: true },
  { table: "spend_categories", columns: ["name"], liveOnly: true },
];
const CHILD_KEYS: KeySpec[] = [
  { table: "day_metrics", columns: ["day_id"] },
  { table: "habit_logs", columns: ["habit_id", "day_id"] },
  { table: "tracker_values", columns: ["tracker_id", "day_id"] },
  { table: "taggings", columns: ["tag_id", "entity_type", "entity_id"] },
];

const keyOf = (row: Record<string, unknown>, columns: string[]) =>
  columns.map((c) => String(row[c] ?? "")).join("\u0000");

function collectMap(tables: Record<string, Row[]>, existing: ExistingKeys, specs: KeySpec[], map: Map<string, string>) {
  for (const spec of specs) {
    const have = new Map<string, string>();
    for (const row of existing[spec.table] as Record<string, unknown>[]) {
      if (spec.liveOnly && row.deleted_at) continue;
      have.set(keyOf(row, spec.columns), String(row.id));
    }
    for (const row of tables[spec.table] ?? []) {
      if (spec.liveOnly && row.deleted_at) continue;
      const hit = have.get(keyOf(row, spec.columns));
      if (hit && hit !== row.id) map.set(row.id, hit);
    }
  }
}

/** Replaces ids and every `*_id` reference (including polymorphic entity_id) found in the map. */
export function applyIdMap(tables: Record<string, Row[]>, map: ReadonlyMap<string, string>): Record<string, Row[]> {
  if (map.size === 0) return tables;
  const out: Record<string, Row[]> = {};
  for (const [name, rows] of Object.entries(tables)) {
    out[name] = rows.map((row) => {
      let next: Row | null = null;
      for (const [k, v] of Object.entries(row)) {
        if (k === "user_id" || typeof v !== "string") continue;
        if ((k === "id" || k.endsWith("_id")) && map.has(v)) {
          next ??= { ...row };
          (next as Record<string, unknown>)[k] = map.get(v)!;
        }
      }
      return next ?? row;
    });
  }
  return out;
}

export type PreparedImport = { tables: Record<string, Row[]>; remapped: number };

/**
 * Keeps the restorable tables and points rows that collide with an existing unique key (a day with the
 * same date, a tag with the same name, a day's metrics, …) at the existing row's id, so Merge skips them
 * and Replace updates them instead of failing. Every reference to a remapped id follows.
 */
export function prepareImport(file: ImportFile, existing: ExistingKeys, mode: ImportMode): PreparedImport {
  let tables: Record<string, Row[]> = {};
  for (const t of IMPORT_TABLES) {
    if (t === "profiles" && mode !== "replace") continue;
    if (file.tables[t]?.length) tables[t] = file.tables[t];
  }
  const map = new Map<string, string>();
  collectMap(tables, existing, PARENT_KEYS, map);
  tables = applyIdMap(tables, map);
  const childMap = new Map<string, string>();
  collectMap(tables, existing, CHILD_KEYS, childMap);
  tables = applyIdMap(tables, childMap);
  return { tables, remapped: map.size + childMap.size };
}

/**
 * Photo rows whose file is in Storage are kept. Missing files on live rows are reported; soft-deleted rows
 * with no file are dropped quietly (their files are removed after the undo window).
 */
export function splitPhotos(
  rows: readonly Row[],
  existingPaths: ReadonlySet<string>,
): { keep: Row[]; missing: string[] } {
  const keep: Row[] = [];
  const missing: string[] = [];
  for (const row of rows) {
    const path = typeof row.storage_path === "string" ? row.storage_path : "";
    if (path && existingPaths.has(path)) keep.push(row);
    else if (!row.deleted_at) missing.push(path || row.id);
  }
  return { keep, missing };
}

/** Folders to list in Storage for the given photo paths (`user/2026/11`). */
export function photoFolders(rows: readonly Row[]): string[] {
  const set = new Set<string>();
  for (const row of rows) {
    const path = typeof row.storage_path === "string" ? row.storage_path : "";
    const i = path.lastIndexOf("/");
    if (i > 0) set.add(path.slice(0, i));
  }
  return [...set].sort();
}

export type TableResult = { total: number; inserted: number; updated: number; skipped: number };

export type ImportSummary = {
  mode: ImportMode;
  tables: Record<string, TableResult>;
  inserted: number;
  updated: number;
  skipped: number;
  rescored: number;
  photosMissing: string[];
  notRestored: string[];
};

export function summarise(
  mode: ImportMode,
  tables: Record<string, TableResult>,
  rescored: number,
  photosMissing: string[],
  notRestored: string[],
): ImportSummary {
  const sum = (k: keyof TableResult) => Object.values(tables).reduce((s, t) => s + t[k], 0);
  return {
    mode,
    tables,
    inserted: sum("inserted"),
    updated: sum("updated"),
    skipped: sum("skipped"),
    rescored,
    photosMissing,
    notRestored,
  };
}

/** Table names for people: "workout_sets" → "Workout sets". */
export function tableLabel(table: string): string {
  const s = table.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
