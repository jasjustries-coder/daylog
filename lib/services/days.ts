import "server-only";

import { isIsoDate, todayFor } from "@/lib/day";
import type { Tables } from "@/lib/supabase/database.types";
import type { ServiceContext } from "./context";
import { getProfile, type Profile } from "./profile";
import { dbFail, fail, ok, ServiceError, type Result } from "./result";

export type Day = Tables<"days">;
export type DailySummary = Tables<"daily_summary">;

/** Creates the day row (and its recurring tasks) if missing. Uses auth.uid(), so needs a user session. */
export async function ensureDay(ctx: ServiceContext, date: string): Promise<Day> {
  if (!isIsoDate(date)) throw new ServiceError(`Invalid date: ${date}`);
  const { data, error } = await ctx.db.rpc("ensure_day", { p_date: date });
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
