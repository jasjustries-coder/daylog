/**
 * A memoised loader for a module that should not ship with the page (PRD §7: Today client JS ≤ 200 KB gzipped).
 * The first call starts the import and later calls share it; a failed import (offline before it was ever loaded)
 * is forgotten so the next call tries again.
 */
export function lazy<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () => {
    pending ??= load().catch((error: unknown) => {
      pending = null;
      throw error;
    });
    return pending;
  };
}
