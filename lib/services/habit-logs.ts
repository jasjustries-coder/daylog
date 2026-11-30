import "server-only";

import { habitToggleSchema } from "@/lib/schemas/day-entry";
import type { ServiceContext } from "./context";
import { setDayStatusInProgress } from "./days";
import { dbFail, fail, fromZodError, ok, ServiceError, type Result } from "./result";

export type HabitCheck = { id: string; name: string; target: string | null; done: boolean };

/** Active habits with whether each is done on the day (FR-HAB-2). */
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
      .select("habit_id, done")
      .eq("user_id", ctx.userId)
      .eq("day_id", dayId)
      .is("deleted_at", null),
  ]);
  if (habits.error) throw new ServiceError("Could not load habits", habits.error.code);
  if (logs.error) throw new ServiceError("Could not load habit checks", logs.error.code);
  const done = new Set((logs.data ?? []).filter((l) => l.done).map((l) => l.habit_id));
  return (habits.data ?? []).map((h) => ({ ...h, done: done.has(h.id) }));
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
