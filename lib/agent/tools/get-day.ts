import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { getDayDetail } from "@/lib/services/history";
import { ok } from "@/lib/services/result";
import { defineTool } from "../registry";
import { optionalDate, today } from "./shared";

export const getDay = defineTool({
  name: "get_day",
  title: "Get one day",
  description:
    "Everything logged on one date: day status and score (0–100), tasks (plan vs actual, skip reasons), minutes " +
    "tracked by category, workouts with sets (weight in kg, duration in seconds, kcal burned), meals with items " +
    "(kcal, protein in g), body metrics (kg, hours of sleep, steps), habits, mood/energy (1–5), reflection and notes, " +
    "spends (amountPaise = ₹ × 100, category, note, 24-hour time) with spendTotalPaise. " +
    'Returns kind "empty" when nothing exists for that date yet, "future" for dates that have not started.',
  scope: "read",
  input: z.object({ date: optionalDate }),
  example: { date: "2026-12-01" },
  handler: async (ctx, input) => ok(await getDayDetail(ctx, input.date ?? (await today(ctx)).today)),
});
