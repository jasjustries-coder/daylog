import "server-only";

import { isIsoDate, todayFor } from "@/lib/day";
import type { Tables } from "@/lib/supabase/database.types";
import type { ServiceContext } from "./context";
import { getProfile, type Profile } from "./profile";
import { dbFail, fail, ok, ServiceError, type Result } from "./result";

export type Day = Tables<"days">;
export type DailySummary = Tables<"daily_summary">;

/**
 * Creates the day row (and its recurring tasks) if missing. `ensure_day_for` accepts the owner's own id from a
 * browser session, and any owner id from the server-side service role (agent calls), so both paths share it.
 */
export async function ensureDay(ctx: ServiceContext, date: string): Promise<Day> {
  if (!isIsoDate(date)) throw new ServiceError(`Invalid date: ${date}`);
  const { data, error } = await ctx.db.rpc("ensure_day_for", { p_user_id: ctx.userId, p_date: date });
  if (error || !data) throw new ServiceError("Could not open the day", error?.code);
  return data;
}

/**
 * Today for the owner's timezone and day start hour (FR-DAY-1/2). Creates the day on first visit and
 * closes every earlier day that is still open, because the next day has started (FR-DAY-3).
 */
export async function getOrCreateToday(ctx: ServiceContext): Promise<{ day: Day; today: string; profile: Profile }> {
  const profile = await getProfile(ctx);
  const today = todayFor(profile);
  const day = await ensureDay(ctx, today);
  const { error } = await ctx.db
    .from("days")
    .update({ status: "closed", closed_at: new Date().toISOString() })
    .eq("user_id", ctx.userId)
    .lt("date", today)
    .neq("status", "closed");
  if (error) throw new ServiceError("Could not close earlier days", error.code);
  return { day, today, profile };
}

/**
 * The day an instant belongs to (offline queue: a change made before midnight that syncs after it still lands
 * on the day it was made). Without `at`, or when `at` is today, this is `getOrCreateToday`.
 */
export async function dayOfInstant(ctx: ServiceContext, at?: Date): Promise<{ day: Day; profile: Profile }> {
  if (at) {
    const profile = await getProfile(ctx);
    const date = todayFor(profile, at);
    if (date < todayFor(profile)) return { day: await ensureDay(ctx, date), profile };
  }
  return getOrCreateToday(ctx);
}

/** A day by local date, without creating it. */
export async function getDay(ctx: ServiceContext, date: string): Promise<Day | null> {
  if (!isIsoDate(date)) throw new ServiceError(`Invalid date: ${date}`);
  const { data, error } = await ctx.db
    .from("days")
    .select("*")
    .eq("user_id", ctx.userId)
    .eq("date", date)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new ServiceError("Could not load the day", error.code);
  return data;
}

export async function getDailySummary(ctx: ServiceContext, dayId: string): Promise<DailySummary | null> {
  const { data, error } = await ctx.db
    .from("daily_summary")
    .select("*")
    .eq("user_id", ctx.userId)
    .eq("day_id", dayId)
    .maybeSingle();
  if (error) throw new ServiceError("Could not load the day summary", error.code);
  return data;
}

/** daily_summary rows between two local dates (inclusive), oldest first. At most 366 days. */
export async function listDaySummaries(ctx: ServiceContext, from: string, to: string): Promise<DailySummary[]> {
  if (!isIsoDate(from) || !isIsoDate(to)) throw new ServiceError("Dates must be YYYY-MM-DD");
  if (from > to) throw new ServiceError("`from` must be on or before `to`");
  const { data, error } = await ctx.db
    .from("daily_summary")
    .select("*")
    .eq("user_id", ctx.userId)
    .gte("date", from)
    .lte("date", to)
    .order("date")
    .limit(366);
  if (error) throw new ServiceError("Could not load the days", error.code);
  return data ?? [];
}

/**
 * The day for a local date that has already started (today or earlier), created if missing. Logging tools
 * use it so a date in the future is refused instead of silently creating a day that has not begun.
 */
export async function ensureLoggableDay(ctx: ServiceContext, date: string): Promise<Result<Day>> {
  if (!isIsoDate(date)) return fail("Use a date like 2026-12-01", { date: "Use YYYY-MM-DD" });
  const profile = await getProfile(ctx);
  if (date > todayFor(profile)) return fail("That day hasn't started yet.", { date: "Future date" });
  return ok(await ensureDay(ctx, date));
}

/** Call after the first actual log of a day (task done, timer, meal, set…). No-op unless the day is `planned`. */
export async function setDayStatusInProgress(ctx: ServiceContext, dayId: string): Promise<Result<null>> {
  if (!dayId) return fail("Missing day");
  const { error } = await ctx.db
    .from("days")
    .update({ status: "in_progress" })
    .eq("id", dayId)
    .eq("user_id", ctx.userId)
    .eq("status", "planned");
  if (error) return dbFail(error);
  return ok(null);
}
