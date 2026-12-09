import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { spendCategories } from "@/lib/services/libraries";
import { fail, ok, type Result } from "@/lib/services/result";
import { createSpend, listSpends } from "@/lib/services/spends";
import { formatRupees, MAX_SPEND_PAISE, rupeesToPaise } from "@/lib/spend";
import { defineTool, type AgentContext } from "../registry";
import { dateField, optionalDate, timeField } from "./shared";

/** Spending tools (FR-SPEND-4). Amounts go in and out as ₹ (rupees); the database keeps integer paise. */

async function resolveSpendCategory(
  ctx: AgentContext,
  input: { category_id?: string; category?: string },
): Promise<Result<string | null>> {
  const list = await spendCategories.list(ctx);
  if (input.category_id) {
    return list.some((c) => c.id === input.category_id) ? ok(input.category_id) : fail("Unknown spend category id");
  }
  if (!input.category) return ok(null);
  const wanted = input.category.trim().toLowerCase();
  const match = list.find((c) => c.name.toLowerCase() === wanted);
  if (match) return ok(match.id);
  return fail(
    `Unknown spend category "${input.category}". Use one of: ${list.map((c) => c.name).join(", ") || "(none)"}.`,
  );
}

export const logSpend = defineTool({
  name: "log_spend",
  title: "Log a spend",
  description:
    "Records money spent, in Indian rupees (₹, INR). `amount` is rupees with up to two decimals (249.5 = ₹249.50), " +
    "at most ₹1 crore. `category` is one of the owner's spend categories by name (default set: Food, Travel, " +
    "Shopping, Bills, Health, Entertainment, Other) or `category_id`. Default date is today and default time now; " +
    "give `date` (YYYY-MM-DD) and `time` (24-hour HH:MM) to back-fill. Can be undone from Agent activity.",
  scope: "write",
  input: z.object({
    amount: z
      .number()
      .positive()
      .max(MAX_SPEND_PAISE / 100)
      .describe("Amount in ₹ (rupees), up to two decimals, e.g. 120 or 249.5."),
    category: z.string().trim().max(80).optional().describe('Spend category name, e.g. "Food" (case-insensitive).'),
    category_id: z.uuid().optional().describe("Spend category id; alternative to `category`."),
    note: z.string().trim().max(500).optional().describe('What it was for, e.g. "Auto to office".'),
    date: optionalDate,
    time: timeField.optional().describe("24-hour HH:MM local time it was spent. Default: now (today) or 12:00."),
  }),
  example: { amount: 180, category: "Travel", note: "Auto to office" },
  handler: async (ctx, input, audit) => {
    const paise = rupeesToPaise(input.amount);
    if (paise === null) return fail("Give the amount in ₹ with at most two decimals, like 249.5");
    const category = await resolveSpendCategory(ctx, input);
    if (!category.ok) return category;
    const created = await createSpend(
      ctx,
      { amount_paise: paise, category_id: category.data, note: input.note ?? null, time: input.time },
      { date: input.date },
    );
    if (!created.ok) return created;
    audit.created("spends", created.data.id);
    return ok({
      spend: {
        id: created.data.id,
        amount: paise / 100,
        amount_display: formatRupees(paise),
        category_id: created.data.category_id,
        note: created.data.note,
        spent_at: created.data.spent_at,
      },
    });
  },
});

export const listSpendsTool = defineTool({
  name: "list_spends",
  title: "List spends",
  description:
    "Spends on local dates `from`..`to` inclusive (YYYY-MM-DD, owner's time zone, at most 366 days), oldest first: " +
    "date, 24-hour time, amount in ₹ (rupees), category name, note. Also the total in ₹ for the range.",
  scope: "read",
  input: z.object({
    from: dateField.describe("First date, YYYY-MM-DD."),
    to: dateField.describe("Last date, YYYY-MM-DD, on or after `from`."),
  }),
  example: { from: "2026-12-01", to: "2026-12-31" },
  handler: async (ctx, input) => {
    const result = await listSpends(ctx, input);
    if (!result.ok) return result;
    const { from, to, totalPaise, spends } = result.data;
    return ok({
      from,
      to,
      total: totalPaise / 100,
      total_display: formatRupees(totalPaise),
      count: spends.length,
      spends: spends.map((s) => ({
        id: s.id,
        date: s.date,
        time: s.time,
        amount: s.amountPaise / 100,
        category: s.category?.name ?? null,
        category_id: s.category?.id ?? null,
        note: s.note,
      })),
    });
  },
});
