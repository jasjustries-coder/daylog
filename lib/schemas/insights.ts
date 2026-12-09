import { z } from "zod";
import "@/lib/zod-config";
import { isIsoDate } from "@/lib/day";
import { daysBetween, MAX_RANGE_DAYS } from "@/lib/insights";

/** Input of getInsights (UI, REST and the MCP get_insights tool). Inclusive local dates. */
export const insightsRangeSchema = z
  .object({
    from: z.string().refine(isIsoDate, "Use a YYYY-MM-DD date"),
    to: z.string().refine(isIsoDate, "Use a YYYY-MM-DD date"),
  })
  .refine((r) => r.from <= r.to, { message: "`from` must be on or before `to`", path: ["from"] })
  .refine((r) => daysBetween(r.from, r.to) <= MAX_RANGE_DAYS, {
    message: `Pick at most ${MAX_RANGE_DAYS} days`,
    path: ["from"],
  });

export type InsightsRange = z.infer<typeof insightsRangeSchema>;
