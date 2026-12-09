import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { ensureLoggableDay } from "@/lib/services/days";
import { saveReflection, setMoodEnergy } from "@/lib/services/journal";
import { ok } from "@/lib/services/result";
import { defineTool } from "../registry";
import { optionalDate, today } from "./shared";

const text = (what: string) => z.string().trim().max(4000).nullable().optional().describe(what);
const rating = (what: string) => z.number().int().min(1).max(5).nullable().optional().describe(what);

export const writeReflection = defineTool({
  name: "write_reflection",
  title: "Write the reflection",
  description:
    "Saves the end-of-day reflection for a date (default: today): what went well, what went badly, what to change " +
    "tomorrow, plus mood and energy 1 (low) – 5 (high). Only the fields given change; null clears one.",
  scope: "write",
  input: z
    .object({
      date: optionalDate,
      reflection_well: text("What went well."),
      reflection_bad: text("What went badly."),
      reflection_change: text("What to change tomorrow."),
      mood: rating("Mood 1–5."),
      energy: rating("Energy 1–5."),
    })
    .refine((v) => Object.entries(v).some(([k, x]) => k !== "date" && x !== undefined), {
      message: "Give at least one field",
    }),
  example: {
    reflection_well: "Finished the report before lunch.",
    reflection_bad: "Skipped the gym.",
    reflection_change: "Pack the gym bag the night before.",
    mood: 4,
    energy: 3,
  },
  handler: async (ctx, input, audit) => {
    const day = await ensureLoggableDay(ctx, input.date ?? (await today(ctx)).today);
    if (!day.ok) return day;
    const d = day.data;
    await audit.snapshot("days", d.id);
    let saved = d;
    const keys = ["reflection_well", "reflection_bad", "reflection_change"] as const;
    if (keys.some((k) => input[k] !== undefined)) {
      const result = await saveReflection(ctx, d.id, {
        reflection_well: input.reflection_well === undefined ? d.reflection_well : input.reflection_well,
        reflection_bad: input.reflection_bad === undefined ? d.reflection_bad : input.reflection_bad,
        reflection_change: input.reflection_change === undefined ? d.reflection_change : input.reflection_change,
      });
      if (!result.ok) return result;
      saved = result.data;
    }
    if (input.mood !== undefined || input.energy !== undefined) {
      const result = await setMoodEnergy(ctx, d.id, { mood: input.mood, energy: input.energy });
      if (!result.ok) return result;
      saved = result.data;
    }
    return ok({ day: saved });
  },
});
