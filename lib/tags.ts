/**
 * Tag helpers (FR-JRNL-4). Pure. Tags are stored normalised: lower case, no leading "#", words joined by "-",
 * only letters, digits, "-" and "_" (any script), at most 40 characters. "#Deep Work" → "deep-work".
 */

export const TAG_MAX_LENGTH = 40;

export function normalizeTagName(raw: string): string {
  return raw
    .normalize("NFKC")
    .trim()
    .replace(/^#+/, "")
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}_-]/gu, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, TAG_MAX_LENGTH);
}

export function isValidTagName(name: string): boolean {
  return name.length > 0 && name.length <= TAG_MAX_LENGTH && normalizeTagName(name) === name;
}

/**
 * Autocomplete: tags whose name starts with the query first, then ones that contain it, skipping tags already
 * applied. An empty query lists every unused tag (alphabetical), capped at `limit`.
 */
export function suggestTags<T extends { name: string }>(
  all: T[],
  query: string,
  applied: Iterable<string> = [],
  limit = 8,
): T[] {
  const skip = new Set(applied);
  const q = normalizeTagName(query);
  const pool = all.filter((t) => !skip.has(t.name));
  if (!q) return [...pool].sort((a, b) => a.name.localeCompare(b.name)).slice(0, limit);
  const starts = pool.filter((t) => t.name.startsWith(q));
  const contains = pool.filter((t) => !t.name.startsWith(q) && t.name.includes(q));
  const byName = (a: T, b: T) => a.name.localeCompare(b.name);
  return [...starts.sort(byName), ...contains.sort(byName)].slice(0, limit);
}
