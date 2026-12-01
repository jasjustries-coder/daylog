import "server-only";

import { classifyDate } from "@/lib/history";
import { todayFor } from "@/lib/day";
import { trackerValueSchema } from "@/lib/schemas/journal";
import { fromTrackerColumns, toTrackerColumns, type TrackerType } from "@/lib/trackers";
import type { ServiceContext } from "./context";
import { ensureDay, getDay, setDayStatusInProgress } from "./days";
import type { Tracker } from "./libraries";
import { getProfile } from "./profile";
import { dbFail, fail, fromZodError, ok, ServiceError, type Result } from "./result";

/**
 * Custom tracker values (FR-HAB-3). Tracker definitions are a settings library (`trackers` in libraries.ts);
 * this module reads and writes one value per tracker per day. Reused by the MCP `set_tracker_value` tool and by
 * Insights (yes/no trackers as factors).
 */
export type TrackerValue = number | boolean | string | null;
export type TrackerWithValue = {
  id: string;
  name: string;
  type: TrackerType;
  unit: string | null;
  active: boolean;
  value: TrackerValue;
};

/** Tracker definitions, active first. `activeOnly` hides paused trackers. */
export async function listTrackers(ctx: ServiceContext, opts: { activeOnly?: boolean } = {}): Promise<Tracker[]> {
  let q = ctx.db.from("trackers").select("*").eq("user_id", ctx.userId).is("deleted_at", null);
  if (opts.activeOnly) q = q.eq("active", true);
  const { data, error } = await q.order("active", { ascending: false }).order("created_at");
  if (error) throw new ServiceError("Could not load trackers", error.code);
  return data ?? [];
}

/**
 * Trackers with their value on a day: every active tracker, plus paused ones that have a value that day (so
 * history keeps showing what was logged). Deleted trackers and their values are hidden.
 */
export async function listTrackerValues(ctx: ServiceContext, dayId: string): Promise<TrackerWithValue[]> {
  const [trackers, values] = await Promise.all([
    ctx.db.from("trackers").select("*").eq("user_id", ctx.userId).is("deleted_at", null).order("created_at"),
    ctx.db
      .from("tracker_values")
      .select("tracker_id, value_num, value_bool, value_text")
      .eq("user_id", ctx.userId)
      .eq("day_id", dayId)
      .is("deleted_at", null),
  ]);
  if (trackers.error) throw new ServiceError("Could not load trackers", trackers.error.code);
  if (values.error) throw new ServiceError("Could not load tracker values", values.error.code);
  const byTracker = new Map((values.data ?? []).map((v) => [v.tracker_id, v]));
  return (trackers.data ?? [])
    .map((t) => {
      const type = t.type as TrackerType;
      return {
        id: t.id,
        name: t.name,
        type,
        unit: t.unit,
        active: t.active,
        value: fromTrackerColumns(type, byTracker.get(t.id)),
      };
    })
    .filter((t) => t.active || t.value !== null)
    .sort((a, b) => Number(b.active) - Number(a.active));
}

/**
 * The day a write goes to: by id, or by local date (created when missing; today gets its recurring tasks,
 * a past date is created closed). Future dates are refused.
 */
async function resolveDay(ctx: ServiceContext, ref: { dayId?: string; date?: string }): Promise<Result<string>> {
  if (ref.dayId) {
    const { data, error } = await ctx.db
      .from("days")
      .select("id")
      .eq("id", ref.dayId)
      .eq("user_id", ctx.userId)
      .is("deleted_at", null)
      .maybeSingle();
    if (error) return dbFail(error);
    return data ? ok(data.id) : fail("Unknown day");
  }
  const date = ref.date!;
  const existing = await getDay(ctx, date);
  if (existing) return ok(existing.id);
  const kind = classifyDate(date, todayFor(await getProfile(ctx)));
  if (kind === "invalid") return fail("Unknown date");
  if (kind === "future") return fail("You can't log a day that hasn't started yet.");
  if (kind === "today") return ok((await ensureDay(ctx, date)).id);
  const created = await ctx.db
    .from("days")
    .upsert(
      { user_id: ctx.userId, date, status: "closed", closed_at: new Date().toISOString() },
      { onConflict: "user_id,date", ignoreDuplicates: true },
    )
    .select("id")
    .maybeSingle();
  if (created.error) return dbFail(created.error, "Could not open the day.");
  const id = created.data?.id ?? (await getDay(ctx, date))?.id;
  return id ? ok(id) : fail("Could not open the day.");
}

/** Sets (or with `value: null` clears) a tracker's value for a day. Validated against the tracker type. */
export async function setTrackerValue(
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ trackerId: string; dayId: string; value: TrackerValue }>> {
  const parsed = trackerValueSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { trackerId, value } = parsed.data;

  const tracker = await ctx.db
    .from("trackers")
    .select("id, type")
    .eq("id", trackerId)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (tracker.error) return dbFail(tracker.error);
  if (!tracker.data) return fail("That tracker no longer exists.");
  const type = tracker.data.type as TrackerType;

  const columns = toTrackerColumns(type, value);
  if (!columns.ok) return fail(columns.error, { value: columns.error });

  const day = await resolveDay(ctx, parsed.data);
  if (!day.ok) return day;
  const dayId = day.data;

  if (columns.columns === null) {
    const { error } = await ctx.db
      .from("tracker_values")
      .update({ deleted_at: new Date().toISOString() })
      .eq("user_id", ctx.userId)
      .eq("tracker_id", trackerId)
      .eq("day_id", dayId);
    if (error) return dbFail(error, "Could not clear the value.");
    return ok({ trackerId, dayId, value: null });
  }

  const { error } = await ctx.db
    .from("tracker_values")
    .upsert(
      { user_id: ctx.userId, tracker_id: trackerId, day_id: dayId, ...columns.columns, deleted_at: null },
      { onConflict: "tracker_id,day_id" },
    );
  if (error) return dbFail(error, "Could not save the value.");
  await setDayStatusInProgress(ctx, dayId);
  return ok({ trackerId, dayId, value: fromTrackerColumns(type, columns.columns) });
}
