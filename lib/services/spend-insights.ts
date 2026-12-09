import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { insightsRangeSchema } from "@/lib/schemas/insights";
import type { ServiceContext } from "./context";
import { ServiceError } from "./result";

/**
 * Spend insights (FR-SPEND-4): one RPC to the security-invoker `get_spend_insights` SQL function. Amounts are
 * paise. Runs beside `get_insights`, so the Insights screen stays at three round trips.
 */

const num = z.coerce.number();

const rowSchema = z.object({
  from: z.string(),
  to: z.string(),
  total_paise: num,
  count: num,
  categories: z.array(
    z.object({
      category_id: z.string().nullable(),
      name: z.string(),
      color: z.string().nullable(),
      paise: num,
      count: num,
    }),
  ),
  days: z.array(z.object({ date: z.string(), paise: num })),
  months: z.array(z.object({ month: z.string(), paise: num })),
});

export type SpendInsights = {
  from: string;
  to: string;
  totalPaise: number;
  count: number;
  /** Average per calendar day in the range (days without spends count as 0). */
  dailyAveragePaise: number;
  byCategory: { categoryId: string | null; name: string; color: string | null; paise: number; count: number }[];
  days: { date: string; paise: number }[];
  /** "YYYY-MM": spends of that month that fall inside the range. */
  months: { month: string; paise: number }[];
};

export async function getSpendInsights(
  ctx: ServiceContext,
  input: { from: string; to: string },
): Promise<SpendInsights> {
  const parsed = insightsRangeSchema.safeParse(input);
  if (!parsed.success) throw new ServiceError(parsed.error.issues[0]?.message ?? "Invalid range", "invalid_range");
  const { from, to } = parsed.data;
  const { data, error } = await ctx.db.rpc("get_spend_insights", { p_user_id: ctx.userId, p_from: from, p_to: to });
  if (error) throw new ServiceError("Could not load spending", error.code);
  const row = rowSchema.safeParse(data);
  if (!row.success) throw new ServiceError("Spending came back in an unexpected shape");
  const r = row.data;
  return {
    from: r.from,
    to: r.to,
    totalPaise: r.total_paise,
    count: r.count,
    dailyAveragePaise: r.days.length ? Math.round(r.total_paise / r.days.length) : 0,
    byCategory: r.categories.map((c) => ({
      categoryId: c.category_id,
      name: c.name,
      color: c.color,
      paise: c.paise,
      count: c.count,
    })),
    days: r.days,
    months: r.months,
  };
}
