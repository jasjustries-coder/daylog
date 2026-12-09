import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { exportAllData } from "@/lib/services/export";
import { ok } from "@/lib/services/result";
import { defineTool } from "../registry";

export const exportData = defineTool({
  name: "export_data",
  title: "Export all data",
  description:
    "Returns every row of the owner's data as JSON (version, schema_version and row counts first), one array per table (days, tasks, time_entries, workouts, " +
    "workout_sets, meals, meal_items, foods, day_metrics, habits, notes, spends (amount_paise = ₹ × 100), …), including soft-deleted rows. Photos " +
    "are listed by storage path only; files are not included. Units as stored: kg, kcal, grams, seconds, ml.",
  scope: "read",
  input: z.object({}),
  example: {},
  handler: async (ctx) => ok(await exportAllData(ctx)),
});
