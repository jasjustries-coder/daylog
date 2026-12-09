import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { Zip, ZipPassThrough, zipSync, strToU8 } from "fflate";
import {
  buildManifest,
  csvFiles,
  EXPORT_FORMAT,
  EXPORT_VERSION,
  photoChunks,
  SCHEMA_VERSION,
  zipEntryName,
  type PhotoChunk,
  type PhotoFileRow,
} from "@/lib/data-export";
import { localDateFor } from "@/lib/day";
import { isOwnPhotoPath, PHOTO_BUCKET } from "@/lib/photos/paths";
import type { ServiceContext } from "./context";
import { ServiceError } from "./result";

/**
 * Full JSON export of the owner's rows (FR-SET-3, FR-AGT-2 `export_data`). Photo files are not included,
 * only their rows (storage paths); the photo zips below carry the files. Token hashes never leave the
 * database. Soft-deleted rows are kept so an export can restore everything.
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
  format: typeof EXPORT_FORMAT;
  version: typeof EXPORT_VERSION;
  schema_version: string;
  exported_at: string;
  user_id: string;
  counts: Record<string, number>;
  tables: Record<ExportTable, Record<string, unknown>[]>;
};

async function readAll(ctx: ServiceContext, table: ExportTable): Promise<Record<string, unknown>[]> {
  // Table names come from the fixed list above; the generic name defeats supabase-js inference.
  const db = ctx.db as unknown as SupabaseClient;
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
  return rows;
}

export async function exportAllData(ctx: ServiceContext): Promise<DataExport> {
  const tables = {} as Record<ExportTable, Record<string, unknown>[]>;
  for (const table of EXPORT_TABLES) tables[table] = await readAll(ctx, table);
  const manifest = buildManifest(ctx.userId, tables);
  return { ...manifest, version: EXPORT_VERSION, schema_version: SCHEMA_VERSION, tables };
}

/** Today's date in the owner's timezone, for file names. */
export async function exportDate(ctx: ServiceContext): Promise<string> {
  const { data } = await ctx.db.from("profiles").select("timezone").eq("id", ctx.userId).maybeSingle();
  return localDateFor(new Date(), data?.timezone ?? "Asia/Kolkata", 0);
}

/** One CSV per table plus manifest.json, zipped (FR-SET-3). */
export async function exportCsvZip(ctx: ServiceContext): Promise<Uint8Array> {
  const data = await exportAllData(ctx);
  const { tables, ...manifest } = data;
  const files = csvFiles(manifest, tables);
  const entries: Record<string, Uint8Array> = {};
  for (const [name, text] of Object.entries(files)) entries[name] = strToU8(text);
  return zipSync(entries, { level: 6 });
}

// ---------------------------------------------------------------- photo zips

async function photoRows(ctx: ServiceContext): Promise<PhotoFileRow[]> {
  const rows: PhotoFileRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await ctx.db
      .from("photos")
      .select("id, storage_path, bytes, created_at")
      .eq("user_id", ctx.userId)
      .is("deleted_at", null)
      .order("created_at")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new ServiceError("Could not list photos", error.code);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return rows.filter((r) => isOwnPhotoPath(r.storage_path, ctx.userId));
}

/** Photo zips available for download, one per month (big months in parts), newest first. */
export async function listPhotoChunks(ctx: ServiceContext): Promise<PhotoChunk[]> {
  return photoChunks(await photoRows(ctx));
}

/**
 * Streams one month's photo files as a zip (stored, not recompressed: WebP is already compressed). Files are
 * downloaded one at a time, so memory stays at one photo; a file that can't be read is listed in
 * `missing.txt` instead of failing the zip.
 */
export async function photoZipStream(ctx: ServiceContext, key: string): Promise<ReadableStream<Uint8Array> | null> {
  const chunk = (await listPhotoChunks(ctx)).find((c) => c.key === key);
  if (!chunk) return null;
  const storage = ctx.db.storage.from(PHOTO_BUCKET);

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const zip = new Zip((err, data, final) => {
        if (err) {
          controller.error(err);
          return;
        }
        controller.enqueue(data);
        if (final) controller.close();
      });
      const missing: string[] = [];
      try {
        for (const path of chunk.paths) {
          const { data, error } = await storage.download(path);
          if (error || !data) {
            missing.push(path);
            continue;
          }
          const entry = new ZipPassThrough(zipEntryName(path));
          zip.add(entry);
          entry.push(new Uint8Array(await data.arrayBuffer()), true);
        }
        if (missing.length > 0) {
          const entry = new ZipPassThrough("missing.txt");
          zip.add(entry);
          entry.push(strToU8(`Files that could not be read:\n${missing.join("\n")}\n`), true);
        }
        zip.end();
      } catch (e) {
        controller.error(e);
      }
    },
  });
}
