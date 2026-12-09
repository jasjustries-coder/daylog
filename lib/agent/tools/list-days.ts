import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { listDaySummaries } from "@/lib/services/days";
import { ok } from "@/lib/services/result";
import { defineTool } from "../registry";
import { dateField } from "./shared";

export const listDays = defineTool({
  name: "list_days",
  title: "List day summaries",
  description:
    "One summary row per existing day between two dates (inclusive, at most 366 days): status, score 0–100, kcal in, " +
    "kcal burned, net kcal, protein g, tasks planned/done/skipped, minutes tracked (total and by category id), gym " +
    "status, habits done/total, mood and energy 1–5. Days with nothing logged are absent.",
  scope: "read",
  input: z
    .object({
      from: dateField.describe("First date, YYYY-MM-DD (owner's time zone)."),
      to: dateField.describe("Last date, YYYY-MM-DD (owner's time zone), on or after `from`."),
    })
    .refine((v) => v.from <= v.to, { message: "`from` must be on or before `to`", path: ["to"] }),
  example: { from: "2026-11-01", to: "2026-11-30" },
  handler: async (ctx, input) => ok({ days: await listDaySummaries(ctx, input.from, input.to) }),
});
