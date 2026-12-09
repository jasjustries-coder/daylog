/**
 * Supabase Free limits the app stays inside (PRD §3 "Free-tier limits"), plus the data-tool limits derived
 * from them. One place to change if the free tier changes.
 */
const MB = 1024 * 1024;

export const FREE_TIER = {
  /** 500 MB database. */
  databaseBytes: 500 * MB,
  /** 1 GB file storage. */
  storageBytes: 1024 * MB,
  /** 50 MB max per stored file. */
  maxFileBytes: 50 * MB,
  /** 5 GB egress per month. */
  egressBytesPerMonth: 5 * 1024 * MB,
} as const;

/** Usage at or above this share of a limit shows the warning banner and the nav dot (FR-SET-5). */
export const USAGE_WARN_RATIO = 0.8;

/** Largest JSON export accepted for a restore (FR-SET-4). */
export const IMPORT_MAX_BYTES = 25 * MB;

/** Vercel Hobby caps a request body at 4.5 MB; the browser gzips the restore file to stay under this. */
export const REQUEST_BODY_MAX_BYTES = 4 * MB;

/** A photo zip holds one month of photos, split into parts of at most this many bytes. */
export const PHOTO_ZIP_PART_BYTES = 150 * MB;
