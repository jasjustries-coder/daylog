import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { TRACKER_TEXT_MAX, type TrackerType } from "@/lib/trackers";
import { getDay } from "@/lib/services/days";
import { listTrackers, listTrackerValues, setTrackerValue } from "@/lib/services/trackers";
import type { Tracker } from "@/lib/services/libraries";
import { dbFail, fail, ok, type Result } from "@/lib/services/result";
import { defineTool, type AgentContext } from "../registry";
import { optionalDate, today } from "./shared";

/** What a value means per tracker type, for descriptions and errors. */
const TYPE_HELP: Record<TrackerType, string> = {
  number: "a number in the tracker's unit",
  yes_no: "true or false",
  scale_1_5: "a whole number 1–5",
  text: `text up to ${TRACKER_TEXT_MAX} characters`,
  duration: "whole minutes 0–1440",
};

/** A tracker given by id, or by name (case-insensitive). Unknown names list the choices. */
async function resolveTracker(
  ctx: AgentContext,
  input: { tracker_id?: string; tracker?: string },
): Promise<Result<Tracker>> {
  const list = await listTrackers(ctx);
  const wanted = input.tracker?.trim().toLowerCase();
  const match = input.tracker_id
    ? list.find((t) => t.id === input.tracker_id)
    : list.find((t) => t.name.toLowerCase() === wanted);
  if (match) return ok(match);
  const names = list.map((t) => t.name).join(", ") || "(none; add trackers in Settings → Trackers)";
  return fail(input.tracker_id ? "Unknown tracker" : `Unknown tracker "${input.tracker}". Use one of: ${names}.`);
}

export const listTrackersTool = defineTool({
  name: "list_trackers",
  title: "List trackers",
  description:
    "The owner's custom trackers (Settings → Trackers) with id, name, type, unit, whether active (paused ones are " +
    "inactive) and the value logged on a date (default: today; null when not logged). Types: number (in `unit`), " +
    "yes_no (true/false), scale_1_5 (1–5), text, duration (minutes). Use the id or name with set_tracker_value.",
  scope: "read",
  input: z.object({ date: optionalDate }),
  example: { date: "2026-12-01" },
  handler: async (ctx, input) => {
    const date = input.date ?? (await today(ctx)).today;
    const [trackers, day] = await Promise.all([listTrackers(ctx), getDay(ctx, date)]);
    const values = new Map((day ? await listTrackerValues(ctx, day.id) : []).map((t) => [t.id, t.value]));
    return ok({
      date,
      trackers: trackers.map((t) => ({
        id: t.id,
        name: t.name,
        type: t.type as TrackerType,
        unit: t.unit,
        active: t.active,
        value: values.get(t.id) ?? null,
      })),
    });
  },
});

export const setTrackerValueTool = defineTool({
  name: "set_tracker_value",
  title: "Set a tracker value",
  description:
    "Logs a custom tracker's value for a date (default: today; YYYY-MM-DD in the owner's time zone, not in the " +
    "future). Name the tracker by `tracker` (name, case-insensitive) or `tracker_id` (see list_trackers). The value " +
    `depends on the tracker type: number → ${TYPE_HELP.number}; yes_no → ${TYPE_HELP.yes_no}; scale_1_5 → ` +
    `${TYPE_HELP.scale_1_5}; text → ${TYPE_HELP.text}; duration → ${TYPE_HELP.duration}. null clears the value. ` +
    "Replaces any value already logged that day.",
  scope: "write",
  input: z
    .object({
      tracker: z.string().trim().min(1).max(80).optional().describe('Tracker name, e.g. "Water" (case-insensitive).'),
      tracker_id: z.uuid().optional().describe("Tracker id; alternative to `tracker`."),
      date: optionalDate,
      value: z
        .union([z.number(), z.boolean(), z.string().max(TRACKER_TEXT_MAX), z.null()])
        .describe("Number, true/false, 1–5, text or minutes, by tracker type. null clears it."),
    })
    .refine((v) => !!v.tracker || !!v.tracker_id, {
      message: "Give tracker (a name) or tracker_id",
      path: ["tracker"],
    }),
  example: { tracker: "Water", date: "2026-12-01", value: 2.5 },
  handler: async (ctx, input, audit) => {
    const tracker = await resolveTracker(ctx, input);
    if (!tracker.ok) return tracker;
    const trackerId = tracker.data.id;
    const date = input.date ?? (await today(ctx)).today;

    // Snapshot the value already stored for that day (even a cleared one) so undo puts it back.
    const day = await getDay(ctx, date);
    const before = day ? await valueRowId(ctx, trackerId, day.id) : ok(null);
    if (!before.ok) return before;
    if (before.data) await audit.snapshot("tracker_values", before.data);

    const result = await setTrackerValue(ctx, { trackerId, date, value: input.value });
    if (!result.ok) {
      const type = tracker.data.type as TrackerType;
      return { ...result, error: `${result.error} (${tracker.data.name} takes ${TYPE_HELP[type]}).` };
    }
    if (!before.data) {
      const created = await valueRowId(ctx, trackerId, result.data.dayId);
      if (created.ok && created.data) audit.created("tracker_values", created.data);
    }
    return ok({
      date,
      tracker: { id: trackerId, name: tracker.data.name, type: tracker.data.type, unit: tracker.data.unit },
      value: result.data.value,
    });
  },
});

async function valueRowId(ctx: AgentContext, trackerId: string, dayId: string): Promise<Result<string | null>> {
  const { data, error } = await ctx.db
    .from("tracker_values")
    .select("id")
    .eq("user_id", ctx.userId)
    .eq("tracker_id", trackerId)
    .eq("day_id", dayId)
    .maybeSingle();
  if (error) return dbFail(error);
  return ok(data?.id ?? null);
}
