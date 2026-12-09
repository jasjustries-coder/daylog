import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { ensureLoggableDay } from "@/lib/services/days";
import { getDayMetrics, saveDayMetrics } from "@/lib/services/metrics";
import { fail, ok } from "@/lib/services/result";
import { defineTool } from "../registry";
import { optionalDate, today } from "./shared";

export const logMetrics = defineTool({
  name: "log_metrics",
  title: "Log body metrics",
  description:
    "Records body metrics for a date (default: today): body weight in kg, sleep in hours, sleep quality 1–5 and " +
    "steps. Only the fields given change; null clears a value.",
  scope: "write",
  input: z
    .object({
      date: optionalDate,
      weight_kg: z.number().min(20).max(400).nullable().optional().describe("Body weight in kg."),
      sleep_hours: z.number().min(0).max(24).nullable().optional().describe("Hours slept last night."),
      sleep_quality: z
        .number()
        .int()
        .min(1)
        .max(5)
        .nullable()
        .optional()
        .describe("Sleep quality 1 (poor) – 5 (great)."),
      steps: z.number().int().min(0).max(200000).nullable().optional().describe("Step count."),
    })
    .refine((v) => [v.weight_kg, v.sleep_hours, v.sleep_quality, v.steps].some((x) => x !== undefined), {
      message: "Give at least one metric",
    }),
  example: { weight_kg: 72.4, sleep_hours: 7.5, sleep_quality: 4 },
  handler: async (ctx, input, audit) => {
    const { today: todayDate } = await today(ctx);
    const day = await ensureLoggableDay(ctx, input.date ?? todayDate);
    if (!day.ok) return day;
    const existing = await getDayMetrics(ctx, day.data.id);
    if (existing) await audit.snapshot("day_metrics", existing.id);
    const pick = <K extends "weight_kg" | "sleep_hours" | "sleep_quality" | "steps">(key: K) =>
      input[key] === undefined ? (existing?.[key] ?? null) : input[key];
    const saved = await saveDayMetrics(
      ctx,
      day.data.id,
      {
        weight_kg: pick("weight_kg") == null ? null : Number(pick("weight_kg")),
        sleep_hours: pick("sleep_hours") == null ? null : Number(pick("sleep_hours")),
        sleep_quality: pick("sleep_quality"),
        steps: pick("steps"),
      },
      { markInProgress: day.data.date === todayDate },
    );
    if (!saved.ok) return saved;
    if (!existing) audit.created("day_metrics", saved.data.id);
    return saved.data ? ok({ date: day.data.date, metrics: saved.data }) : fail("Could not save metrics.");
  },
});
