import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { SEARCH_MAX_LENGTH, splitHighlights } from "@/lib/history-filters";
import { search as searchHistory } from "@/lib/services/search";
import { ok } from "@/lib/services/result";
import { defineTool } from "../registry";
import { dateField } from "./shared";

/** Search snippets mark hits with private-use characters; agents get them as **bold** Markdown instead. */
export function snippetToMarkdown(snippet: string): string {
  return splitHighlights(snippet)
    .map((p) => (p.hit ? `**${p.text}**` : p.text))
    .join("");
}

const mood = (what: string) => z.number().int().min(1).max(5).optional().describe(what);

export const searchTool = defineTool({
  name: "search",
  title: "Search history",
  description:
    "Full-text search across task titles, notes, reflections, what worked / didn't verdicts, meal notes and meal " +
    "item names and spend notes. All words must match (quotes for a phrase, `or` between alternatives, `-word` to exclude). Optional " +
    "filters narrow the days: date range (YYYY-MM-DD, owner's time zone), a tag, gym yes/no, mood 1–5. Returns hits " +
    "newest date first, each with date (YYYY-MM-DD), kind (task, reflection, note, meal, meal_item, spend), the entity id, " +
    "the meal id for meal hits, and a snippet with matches in **bold**.",
  scope: "read",
  input: z
    .object({
      query: z.string().trim().min(1).max(SEARCH_MAX_LENGTH).describe("Words to look for."),
      from: dateField.optional().describe("Only days on or after this date, YYYY-MM-DD."),
      to: dateField.optional().describe("Only days on or before this date, YYYY-MM-DD."),
      tag: z.string().trim().min(1).max(80).optional().describe('Only days with this tag, e.g. "deep-work".'),
      gym: z.boolean().optional().describe("true: only gym days; false: only days without the gym."),
      mood_min: mood("Only days with mood ≥ this (1–5)."),
      mood_max: mood("Only days with mood ≤ this (1–5)."),
      limit: z.number().int().min(1).max(200).optional().describe("Most hits to return (default 50, max 200)."),
    })
    .refine((v) => !v.from || !v.to || v.from <= v.to, { message: "`from` must be on or before `to`", path: ["to"] }),
  example: { query: "headache", from: "2026-11-01", to: "2026-11-30" },
  handler: async (ctx, input) => {
    const result = await searchHistory(ctx, {
      q: input.query,
      filters: {
        from: input.from,
        to: input.to,
        tag: input.tag,
        gym: input.gym,
        moodMin: input.mood_min,
        moodMax: input.mood_max,
        limit: input.limit,
      },
    });
    if (!result.ok) return result;
    return ok({
      hits: result.data.hits.map((h) => ({
        date: h.date,
        day_id: h.dayId,
        kind: h.kind,
        id: h.entityId,
        meal_id: h.mealId,
        snippet: snippetToMarkdown(h.snippet),
      })),
      truncated: result.data.truncated,
    });
  },
});
