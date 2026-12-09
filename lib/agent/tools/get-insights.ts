import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { daysBetween, MAX_RANGE_DAYS } from "@/lib/insights";
import { getInsights } from "@/lib/services/insights";
import { getSpendInsights } from "@/lib/services/spend-insights";
import { ok } from "@/lib/services/result";
import { defineTool } from "../registry";
import { dateField } from "./shared";

export const getInsightsTool = defineTool({
  name: "get_insights",
  title: "Get insights",
  description:
    `Trends over an inclusive date range (YYYY-MM-DD, owner's time zone, at most ${MAX_RANGE_DAYS} days): the same ` +
    "numbers as the Insights screen. Per day: score 0–100, mood 1–5, tasks total/done/skipped and completion rate, " +
    "kcal eaten, kcal burned in workouts, protein in grams, minutes tracked, weight in kg with a 7-day moving " +
    "average, sleep in hours. Also averages, gym days per week and streaks, minutes per category, weekly volume per " +
    "muscle group (sets × reps × kg), personal records (heaviest kg and Epley 1RM in kg), most-skipped tasks and " +
    'skip reasons, and "what works": average score and mood on days with vs without a factor (gym, sleep ≥ 7 h, ' +
    "planned the night before, protein target hit, tags, yes/no trackers) with day counts. Correlation, not cause; " +
    "`whatWorks` keeps factors with ≥ 5 days on each side, `allFactors` has them all. `spending` has money spent in " +
    "paise (₹ × 100): total, per category, per day and per calendar month inside the range.",
  scope: "read",
  input: z
    .object({
      from: dateField.describe("First date, YYYY-MM-DD (owner's time zone)."),
      to: dateField.describe("Last date, YYYY-MM-DD (owner's time zone), on or after `from`."),
    })
    .refine((v) => v.from <= v.to, { message: "`from` must be on or before `to`", path: ["to"] })
    .refine((v) => daysBetween(v.from, v.to) <= MAX_RANGE_DAYS, {
      message: `Pick at most ${MAX_RANGE_DAYS} days`,
      path: ["from"],
    }),
  example: { from: "2026-11-01", to: "2026-11-30" },
  handler: async (ctx, input) => {
    const [insights, spending] = await Promise.all([getInsights(ctx, input), getSpendInsights(ctx, input)]);
    return ok({ insights, spending });
  },
});
