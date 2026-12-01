/**
 * History search and filters (FR-HIST-3/4). Pure: URL search params ⇄ a validated filter object, plus the
 * snippet highlighter for search results. Unknown or invalid params are dropped, never thrown.
 */
import { isIsoDate } from "@/lib/day";
import { normalizeTagName } from "@/lib/tags";

export type HistoryFilters = {
  q: string | null;
  tag: string | null;
  gym: boolean | null;
  moodMin: number | null;
  moodMax: number | null;
  from: string | null;
  to: string | null;
};

export const EMPTY_FILTERS: HistoryFilters = {
  q: null,
  tag: null,
  gym: null,
  moodMin: null,
  moodMax: null,
  from: null,
  to: null,
};

export const SEARCH_MAX_LENGTH = 200;

type RawParams = Record<string, string | string[] | undefined> | URLSearchParams;

function first(params: RawParams, key: string): string | undefined {
  if (params instanceof URLSearchParams) return params.get(key) ?? undefined;
  const v = params[key];
  return Array.isArray(v) ? v[0] : v;
}

function mood(raw: string | undefined): number | null {
  if (!raw || !/^[1-5]$/.test(raw)) return null;
  return Number(raw);
}

export function parseHistoryFilters(params: RawParams): HistoryFilters {
  const q = first(params, "q")?.trim().slice(0, SEARCH_MAX_LENGTH) || null;
  const tag = normalizeTagName(first(params, "tag") ?? "") || null;
  const gymRaw = first(params, "gym");
  const gym = gymRaw === "yes" ? true : gymRaw === "no" ? false : null;
  let moodMin = mood(first(params, "moodMin"));
  let moodMax = mood(first(params, "moodMax"));
  if (moodMin !== null && moodMax !== null && moodMin > moodMax) [moodMin, moodMax] = [moodMax, moodMin];
  const fromRaw = first(params, "from");
  const toRaw = first(params, "to");
  let from = fromRaw && isIsoDate(fromRaw) ? fromRaw : null;
  let to = toRaw && isIsoDate(toRaw) ? toRaw : null;
  if (from && to && from > to) [from, to] = [to, from];
  return { q, tag, gym, moodMin, moodMax, from, to };
}

/** Filters other than the search text are set (they narrow the calendar and the result list). */
export function hasDayFilters(f: HistoryFilters): boolean {
  return (
    f.tag !== null || f.gym !== null || f.moodMin !== null || f.moodMax !== null || f.from !== null || f.to !== null
  );
}

export function hasAnyFilter(f: HistoryFilters): boolean {
  return f.q !== null || hasDayFilters(f);
}

/** Filter object → query string pairs (stable order, only set values). Extra pairs (e.g. month) go last. */
export function filtersToParams(f: HistoryFilters, extra: Record<string, string | null | undefined> = {}) {
  const params = new URLSearchParams();
  if (f.q) params.set("q", f.q);
  if (f.tag) params.set("tag", f.tag);
  if (f.gym !== null) params.set("gym", f.gym ? "yes" : "no");
  if (f.moodMin !== null) params.set("moodMin", String(f.moodMin));
  if (f.moodMax !== null) params.set("moodMax", String(f.moodMax));
  if (f.from) params.set("from", f.from);
  if (f.to) params.set("to", f.to);
  for (const [k, v] of Object.entries(extra)) if (v) params.set(k, v);
  return params;
}

/** Short human summary of the active filters, e.g. "#travel · gym · mood 3–5 · 2026-11-01 → 2026-11-30". */
export function describeFilters(f: HistoryFilters): string[] {
  const parts: string[] = [];
  if (f.tag) parts.push(`#${f.tag}`);
  if (f.gym !== null) parts.push(f.gym ? "Gym days" : "No-gym days");
  if (f.moodMin !== null || f.moodMax !== null) parts.push(`Mood ${f.moodMin ?? 1}–${f.moodMax ?? 5}`);
  if (f.from || f.to) parts.push(`${f.from ?? "start"} → ${f.to ?? "today"}`);
  return parts;
}

/** Markers the search SQL puts around hits in snippets (U+E000 / U+E001, see search_history()). */
export const HIGHLIGHT_START = "";
export const HIGHLIGHT_END = "";

export type SnippetPart = { text: string; hit: boolean };

/** Splits a marked snippet into plain and highlighted runs, so React renders it as text (no HTML). */
export function splitHighlights(snippet: string): SnippetPart[] {
  const parts: SnippetPart[] = [];
  let rest = snippet;
  while (rest.length > 0) {
    const start = rest.indexOf(HIGHLIGHT_START);
    if (start === -1) {
      parts.push({ text: rest, hit: false });
      break;
    }
    if (start > 0) parts.push({ text: rest.slice(0, start), hit: false });
    const end = rest.indexOf(HIGHLIGHT_END, start + 1);
    if (end === -1) {
      parts.push({ text: rest.slice(start + 1), hit: false });
      break;
    }
    const hit = rest.slice(start + 1, end);
    if (hit) parts.push({ text: hit, hit: true });
    rest = rest.slice(end + 1);
  }
  // Merge neighbours of the same kind and drop stray markers.
  const merged: SnippetPart[] = [];
  for (const p of parts) {
    const text = p.text.replaceAll(HIGHLIGHT_START, "").replaceAll(HIGHLIGHT_END, "");
    if (!text) continue;
    const last = merged[merged.length - 1];
    if (last && last.hit === p.hit) last.text += text;
    else merged.push({ text, hit: p.hit });
  }
  return merged;
}

/** Groups items by `date`, newest date first, keeping item order inside a date. */
export function groupByDate<T extends { date: string }>(items: T[]): { date: string; items: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(item.date, [...(groups.get(item.date) ?? []), item]);
  return [...groups.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([date, list]) => ({ date, items: list }));
}
