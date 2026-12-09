import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  EMPTY_EXISTING,
  importModeSchema,
  NOT_RESTORED_TABLES,
  photoFolders,
  prepareImport,
  splitPhotos,
  summarise,
  validateImport,
  type ExistingKeys,
  type ImportSummary,
  type TableResult,
} from "@/lib/data-import";
import { PHOTO_BUCKET } from "@/lib/photos/paths";
import type { Json } from "@/lib/supabase/database.types";
import type { ServiceContext } from "./context";
import { fail, ok, type Result } from "./result";

/**
 * Restore from a JSON export (FR-SET-4). Validates the file, remaps ids that collide with existing unique
 * keys, keeps only photo rows whose file is in Storage, then runs `import_user_data` (one transaction under
 * the caller's RLS, user_id forced to the caller) which also recomputes every day score.
 */
const PAGE = 1000;

async function readKeys<T>(ctx: ServiceContext, table: keyof ExistingKeys, columns: string): Promise<T[]> {
  const db = ctx.db as unknown as SupabaseClient;
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from(table)
      .select(columns)
      .eq("user_id", ctx.userId)
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Could not read ${table}`);
    rows.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

async function existingKeys(ctx: ServiceContext): Promise<ExistingKeys> {
  const [days, tags, categories, spend_categories, day_metrics, habit_logs, tracker_values, taggings] =
    await Promise.all([
      readKeys<ExistingKeys["days"][number]>(ctx, "days", "id, date"),
      readKeys<ExistingKeys["tags"][number]>(ctx, "tags", "id, name"),
      readKeys<ExistingKeys["categories"][number]>(ctx, "categories", "id, name, deleted_at"),
      readKeys<ExistingKeys["spend_categories"][number]>(ctx, "spend_categories", "id, name, deleted_at"),
      readKeys<ExistingKeys["day_metrics"][number]>(ctx, "day_metrics", "id, day_id"),
      readKeys<ExistingKeys["habit_logs"][number]>(ctx, "habit_logs", "id, habit_id, day_id"),
      readKeys<ExistingKeys["tracker_values"][number]>(ctx, "tracker_values", "id, tracker_id, day_id"),
      readKeys<ExistingKeys["taggings"][number]>(ctx, "taggings", "id, tag_id, entity_type, entity_id"),
    ]);
  return {
    ...EMPTY_EXISTING,
    days,
    tags,
    categories,
    spend_categories,
    day_metrics,
    habit_logs,
    tracker_values,
    taggings,
  };
}

/** Paths that exist in the caller's Storage folders (RLS: other users' folders list as empty). */
async function existingPhotoPaths(ctx: ServiceContext, folders: string[]): Promise<Set<string>> {
  const storage = ctx.db.storage.from(PHOTO_BUCKET);
  const found = new Set<string>();
  for (const folder of folders) {
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await storage.list(folder, { limit: PAGE, offset });
      if (error || !data) break;
      for (const f of data) found.add(`${folder}/${f.name}`);
      if (data.length < PAGE) break;
    }
  }
  return found;
}

function friendlyDbError(error: { code?: string; message: string }): string {
  if (error.code === "42501") return "Some rows in the file belong to another account, so nothing was restored.";
  if (error.code === "23503")
    return "The file has rows that point at missing data (a broken reference), so nothing was restored.";
  if (error.code === "23505") return "The file clashes with data you already have, so nothing was restored.";
  if (error.code?.startsWith("22") || error.code?.startsWith("23"))
    return "Some values in the file are not valid, so nothing was restored.";
  return "Could not restore the file. Nothing was changed; try again.";
}

export async function importData(
  ctx: ServiceContext,
  input: unknown,
  modeInput: unknown,
): Promise<Result<ImportSummary>> {
  const mode = importModeSchema.safeParse(modeInput);
  if (!mode.success) return fail("Choose Merge or Replace.");
  const valid = validateImport(input);
  if (!valid.ok) return fail(valid.error);

  const prepared = prepareImport(valid.file, await existingKeys(ctx), mode.data);
  const tables = prepared.tables;

  let photosMissing: string[] = [];
  if (tables.photos?.length) {
    const present = await existingPhotoPaths(ctx, photoFolders(tables.photos));
    const split = splitPhotos(tables.photos, present);
    photosMissing = split.missing;
    tables.photos = split.keep;
  }

  const { data, error } = await ctx.db.rpc("import_user_data", {
    p_tables: tables as unknown as Json,
    p_mode: mode.data,
  });
  if (error) return fail(friendlyDbError(error));

  const result = data as { tables?: Record<string, TableResult>; rescored?: number } | null;
  const notRestored = NOT_RESTORED_TABLES.filter((t) => (valid.file.tables[t]?.length ?? 0) > 0);
  return ok(summarise(mode.data, result?.tables ?? {}, result?.rescored ?? 0, photosMissing, [...notRestored]));
}
