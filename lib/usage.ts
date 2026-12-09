/** Storage and database usage against the Supabase Free limits (FR-SET-5). Pure. */
import { usageMeter, type UsageMeter } from "./data-export";
import { FREE_TIER } from "./free-tier";

export type Usage = {
  database: UsageMeter;
  storage: UsageMeter;
  storageMine: number;
  photoFiles: number;
  tables: { table: string; rows: number; bytes: number }[];
  warn: boolean;
};

/** What `usage_stats()` returns: numbers only. */
export type RawUsage = {
  db_bytes: number;
  storage_user_bytes: number;
  storage_user_objects: number;
  storage_bucket_bytes: number;
  tables: { table: string; rows: number; bytes: number }[];
};

/** Storage is measured for the whole bucket, since the 1 GB limit is per project. */
export function toUsage(raw: RawUsage): Usage {
  const database = usageMeter(Number(raw.db_bytes), FREE_TIER.databaseBytes);
  const storage = usageMeter(Number(raw.storage_bucket_bytes), FREE_TIER.storageBytes);
  const tables = (raw.tables ?? [])
    .map((t) => ({ table: t.table, rows: Number(t.rows), bytes: Number(t.bytes) }))
    .sort((a, b) => b.rows - a.rows || b.bytes - a.bytes);
  return {
    database,
    storage,
    storageMine: Number(raw.storage_user_bytes),
    photoFiles: Number(raw.storage_user_objects),
    tables,
    warn: database.warn || storage.warn,
  };
}
