import "server-only";

import { habitDoneFor, parseHabitTarget, type HabitTarget } from "@/lib/habits";
import { habitToggleSchema } from "@/lib/schemas/day-entry";
import { habitValueSchema } from "@/lib/schemas/journal";
import type { ServiceContext } from "./context";
import { setDayStatusInProgress } from "./days";
import { dbFail, fail, fromZodError, ok, ServiceError, type Result } from "./result";

/** `numeric` is set when the target starts with a number ("20 min"): log a value, done when value ≥ target. */
export type HabitCheck = {
  id: string;
  name: string;
  target: string | null;
  done: boolean;
  value: number | null;
  numeric: HabitTarget | null;
};

/** Active habits with whether each is done (and the logged value) on the day (FR-HAB-2). */
export async function listHabitChecks(ctx: ServiceContext, dayId: string): Promise<HabitCheck[]> {
  const [habits, logs] = await Promise.all([
    ctx.db
      .from("habits")
      .select("id, name, target")
      .eq("user_id", ctx.userId)
      .eq("active", true)
      .is("deleted_at", null)
      .order("created_at", { ascending: true }),
    ctx.db
      .from("habit_logs")
      .select("habit_id, done, value")
      .eq("user_id", ctx.userId)
      .eq("day_id", dayId)
      .is("deleted_at", null),
  ]);
  if (habits.error) throw new ServiceError("Could not load habits", habits.error.code);
  if (logs.error) throw new ServiceError("Could not load habit checks", logs.error.code);
  const byHabit = new Map((logs.data ?? []).map((l) => [l.habit_id, l]));
  return (habits.data ?? []).map((h) => {
    const log = byHabit.get(h.id);
    return {
      ...h,
      done: log?.done ?? false,
      value: log?.value === null || log?.value === undefined ? null : Number(log.value),
      numeric: parseHabitTarget(h.target),
    };
  });
}

/** Checks or unchecks a habit for a day. The score trigger on habit_logs recomputes the day score. */
export async function setHabitDone(
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ habitId: string; done: boolean }>> {
  const parsed = habitToggleSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { habitId, dayId, done } = parsed.data;

  const [habit, day] = await Promise.all([
    ctx.db.from("habits").select("id").eq("id", habitId).eq("user_id", ctx.userId).is("deleted_at", null).maybeSingle(),
    ctx.db.from("days").select("id").eq("id", dayId).eq("user_id", ctx.userId).maybeSingle(),
  ]);
  if (habit.error || day.error) return dbFail(habit.error ?? day.error);
  if (!habit.data) return fail("That habit no longer exists.");
  if (!day.data) return fail("Unknown day");

  const { error } = await ctx.db
    .from("habit_logs")
    .upsert(
      { habit_id: habitId, day_id: dayId, user_id: ctx.userId, done, deleted_at: null },
      { onConflict: "habit_id,day_id" },
    );
  if (error) return dbFail(error, "Could not save the habit.");
  if (done) await setDayStatusInProgress(ctx, dayId);
  return ok({ habitId, done });
}

/**
 * Logs a value for a numeric habit ("Read 20 min" → 15). Done is derived: value ≥ target. `null` clears the
 * value (not done). For habits without a numeric target any value above 0 counts as done.
 */
export async function setHabitValue(
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ habitId: string; value: number | null; done: boolean }>> {
  const parsed = habitValueSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { habitId, dayId, value } = parsed.data;

  const [habit, day] = await Promise.all([
    ctx.db
      .from("habits")
      .select("id, target")
      .eq("id", habitId)
      .eq("user_id", ctx.userId)
      .is("deleted_at", null)
      .maybeSingle(),
    ctx.db.from("days").select("id").eq("id", dayId).eq("user_id", ctx.userId).maybeSingle(),
  ]);
  if (habit.error || day.error) return dbFail(habit.error ?? day.error);
  if (!habit.data) return fail("That habit no longer exists.");
  if (!day.data) return fail("Unknown day");

  const done = habitDoneFor(parseHabitTarget(habit.data.target), value);
  const { error } = await ctx.db
    .from("habit_logs")
    .upsert(
      { habit_id: habitId, day_id: dayId, user_id: ctx.userId, done, value, deleted_at: null },
      { onConflict: "habit_id,day_id" },
    );
  if (error) return dbFail(error, "Could not save the habit.");
  if (value !== null) await setDayStatusInProgress(ctx, dayId);
  return ok({ habitId, value, done });
}
