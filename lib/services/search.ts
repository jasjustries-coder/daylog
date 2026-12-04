import "server-only";

import { groupByDate, type HistoryFilters } from "@/lib/history-filters";
import { searchSchema } from "@/lib/schemas/journal";
import type { ServiceContext } from "./context";
import { dbFail, fromZodError, ok, ServiceError, type Result } from "./result";

/**
 * History search and filters (FR-HIST-3/4) over the SQL functions `search_history` and `history_filter_days`
 * (migrations 20261202000003, 20261205000001 adds spend notes). Reused by the MCP `search` tool.
 */
export type SearchHitKind = "task" | "reflection" | "note" | "meal" | "meal_item" | "spend";

export type SearchHit = {
  date: string;
  dayId: string;
  kind: SearchHitKind;
  entityId: string;
  /** Meal to open for meal, meal item and meal-note hits. */
  mealId: string | null;
  /** Text with hits wrapped in U+E000 … U+E001 (see splitHighlights in lib/history-filters.ts). */
  snippet: string;
  rank: number;
};

export type SearchResult = { hits: SearchHit[]; groups: { date: string; items: SearchHit[] }[]; truncated: boolean };

export type DayFilterInput = Omit<HistoryFilters, "q">;

function filterArgs(f: Partial<DayFilterInput>) {
  return {
    p_from: f.from ?? undefined,
    p_to: f.to ?? undefined,
    p_tag: f.tag ?? undefined,
    p_gym: f.gym ?? undefined,
    p_mood_min: f.moodMin ?? undefined,
    p_mood_max: f.moodMax ?? undefined,
  };
}

/** Full-text search, `{ q, filters }` → hits grouped by date (newest first) with highlighted snippets. */
export async function search(ctx: ServiceContext, input: unknown): Promise<Result<SearchResult>> {
  const parsed = searchSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { q, filters } = parsed.data;
  const limit = filters.limit ?? 50;
  const { data, error } = await ctx.db.rpc("search_history", {
    p_user_id: ctx.userId,
    p_query: q,
    ...filterArgs(filters),
    p_limit: limit + 1,
  });
  if (error) return dbFail(error, "Search failed. Try other words.");
  const rows = data ?? [];
  const hits: SearchHit[] = rows.slice(0, limit).map((r) => ({
    date: r.date,
    dayId: r.day_id,
    kind: r.kind as SearchHitKind,
    entityId: r.entity_id,
    mealId: (r.meal_id as string | null) ?? null,
    snippet: r.snippet ?? "",
    rank: Number(r.rank) || 0,
  }));
  return ok({ hits, groups: groupByDate(hits), truncated: rows.length > limit });
}

export type FilteredDay = { dayId: string; date: string; score: number | null; mood: number | null };

/** Days matching the History filters (no search text), newest first. */
export async function filterDays(ctx: ServiceContext, filters: Partial<DayFilterInput>): Promise<FilteredDay[]> {
  const { data, error } = await ctx.db
    .rpc("history_filter_days", { p_user_id: ctx.userId, ...filterArgs(filters) })
    .order("date", { ascending: false })
    .limit(400);
  if (error) throw new ServiceError("Could not filter days", error.code);
  return (data ?? []).map((d) => ({
    dayId: d.day_id,
    date: d.date,
    score: (d.score as number | null) ?? null,
    mood: (d.mood as number | null) ?? null,
  }));
}
