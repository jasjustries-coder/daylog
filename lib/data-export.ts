/**
 * Pure helpers for Settings → Data (FR-SET-3 export, FR-SET-5 usage). No I/O: the services feed them rows.
 */
import { PHOTO_ZIP_PART_BYTES, USAGE_WARN_RATIO } from "./free-tier";

/** Bumped when the export layout changes. Version 1 (agent slice) had no manifest; imports accept both. */
export const EXPORT_VERSION = 2;
/** The newest migration the export was written against (supabase/migrations/<schema_version>_*.sql). */
export const SCHEMA_VERSION = "20261209000002";
export const EXPORT_FORMAT = "daylog-export";

export type ExportManifest = {
  format: typeof EXPORT_FORMAT;
  version: typeof EXPORT_VERSION;
  schema_version: string;
  exported_at: string;
  user_id: string;
  counts: Record<string, number>;
};

export function buildManifest(
  userId: string,
  tables: Record<string, readonly unknown[]>,
  exportedAt = new Date(),
): ExportManifest {
  const counts: Record<string, number> = {};
  for (const [name, rows] of Object.entries(tables)) counts[name] = rows.length;
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    schema_version: SCHEMA_VERSION,
    exported_at: exportedAt.toISOString(),
    user_id: userId,
    counts,
  };
}

/** `daylog-export-2026-12-09.json` style names, dated in the owner's timezone. */
export function exportFileName(kind: "json" | "csv", date: string): string {
  return kind === "json" ? `daylog-export-${date}.json` : `daylog-export-${date}-csv.zip`;
}

// ---------------------------------------------------------------- CSV

/** One CSV cell (RFC 4180): objects as JSON, null/undefined empty, quoted when needed. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text: string;
  if (typeof value === "string") text = value;
  else if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") text = String(value);
  else text = JSON.stringify(value);
  // Spreadsheet formula injection: a leading = + - @ (or tab/CR) is neutralised with a quote prefix,
  // except for plain numbers like -12.5.
  if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Rows → CSV with a header row (union of keys, first-seen order), CRLF line ends. */
export function toCsv(rows: readonly Record<string, unknown>[], columns?: readonly string[]): string {
  const header = columns ? [...columns] : unionKeys(rows);
  if (header.length === 0) return "";
  const lines = [header.map(csvCell).join(",")];
  for (const row of rows) lines.push(header.map((c) => csvCell(row[c])).join(","));
  return `${lines.join("\r\n")}\r\n`;
}

function unionKeys(rows: readonly Record<string, unknown>[]): string[] {
  const keys = new Set<string>();
  for (const row of rows) for (const k of Object.keys(row)) keys.add(k);
  return [...keys];
}

/** File map for the CSV zip: one `<table>.csv` per table plus `manifest.json`. */
export function csvFiles(
  manifest: ExportManifest,
  tables: Record<string, readonly Record<string, unknown>[]>,
): Record<string, string> {
  const files: Record<string, string> = { "manifest.json": `${JSON.stringify(manifest, null, 2)}\n` };
  for (const [name, rows] of Object.entries(tables)) files[`${name}.csv`] = toCsv(rows);
  return files;
}

// ---------------------------------------------------------------- photo zips

export type PhotoFileRow = { id: string; storage_path: string; bytes: number | null; created_at: string };

export type PhotoChunk = {
  /** `2026-11` or `2026-11-p2` for the second part of a big month. */
  key: string;
  month: string;
  part: number;
  parts: number;
  count: number;
  bytes: number;
  paths: string[];
};

/** Month of a photo from its storage path (`{user}/{yyyy}/{mm}/…`), else from created_at. */
export function photoMonth(row: Pick<PhotoFileRow, "storage_path" | "created_at">): string {
  const m = /^[^/]+\/(\d{4})\/(\d{2})\//.exec(row.storage_path);
  return m ? `${m[1]}-${m[2]}` : row.created_at.slice(0, 7);
}

/**
 * Groups photos by month, newest first, splitting a month into parts of at most `partBytes` so each zip
 * stays small enough for one serverless response.
 */
export function photoChunks(rows: readonly PhotoFileRow[], partBytes = PHOTO_ZIP_PART_BYTES): PhotoChunk[] {
  const byMonth = new Map<string, PhotoFileRow[]>();
  for (const row of rows) {
    const month = photoMonth(row);
    const list = byMonth.get(month) ?? [];
    list.push(row);
    byMonth.set(month, list);
  }
  const chunks: PhotoChunk[] = [];
  for (const month of [...byMonth.keys()].sort().reverse()) {
    const list = byMonth.get(month)!.sort((a, b) => a.storage_path.localeCompare(b.storage_path));
    const parts: PhotoFileRow[][] = [];
    let current: PhotoFileRow[] = [];
    let size = 0;
    for (const row of list) {
      const b = row.bytes ?? 0;
      if (current.length > 0 && size + b > partBytes) {
        parts.push(current);
        current = [];
        size = 0;
      }
      current.push(row);
      size += b;
    }
    if (current.length > 0) parts.push(current);
    parts.forEach((part, i) =>
      chunks.push({
        key: parts.length === 1 ? month : `${month}-p${i + 1}`,
        month,
        part: i + 1,
        parts: parts.length,
        count: part.length,
        bytes: part.reduce((s, r) => s + (r.bytes ?? 0), 0),
        paths: part.map((r) => r.storage_path),
      }),
    );
  }
  return chunks;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Photos Nov 2026 (34 MB)", "Photos Nov 2026, part 2 of 3 (150 MB)". */
export function photoChunkLabel(chunk: Pick<PhotoChunk, "month" | "part" | "parts" | "bytes">): string {
  const [y, m] = chunk.month.split("-");
  const name = `${MONTHS[Number(m) - 1] ?? m} ${y}`;
  const part = chunk.parts > 1 ? `, part ${chunk.part} of ${chunk.parts}` : "";
  return `Photos ${name}${part} (${formatBytes(chunk.bytes)})`;
}

/** Name inside the zip: the path without the user folder (`2026/11/abc.webp`). */
export function zipEntryName(storagePath: string): string {
  return storagePath.split("/").slice(1).join("/") || storagePath;
}

export function isPhotoChunkKey(key: string): boolean {
  return /^\d{4}-\d{2}(-p\d{1,3})?$/.test(key);
}

// ---------------------------------------------------------------- sizes and usage

/** Binary units, one decimal under 10: "0 B", "812 KB", "3.4 MB", "1.2 GB". */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  const digits = i === 0 || value >= 10 ? 0 : 1;
  return `${value.toFixed(digits)} ${units[i]}`;
}

export type UsageMeter = { used: number; limit: number; ratio: number; percent: number; warn: boolean };

export function usageMeter(used: number, limit: number): UsageMeter {
  const ratio = limit > 0 ? Math.max(0, used) / limit : 0;
  return {
    used,
    limit,
    ratio,
    percent: Math.min(100, Math.round(ratio * 1000) / 10),
    warn: ratio >= USAGE_WARN_RATIO,
  };
}
