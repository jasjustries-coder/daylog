import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { dayMetricsSchema } from "@/lib/schemas/day-entry";
import type { Tables } from "@/lib/supabase/database.types";
import type { ServiceContext } from "./context";
import { dayOfInstant, setDayStatusInProgress } from "./days";
import { dbFail, fail, fromZodError, ok, ServiceError, type Result } from "./result";
import { uuidSchema } from "@/lib/schemas/day-entry";

export type DayMetrics = Tables<"day_metrics">;

/** Body metrics for one day (FR-HAB-1), or null when nothing was logged. */
export async function getDayMetrics(ctx: ServiceContext, dayId: string): Promise<DayMetrics | null> {
  const { data, error } = await ctx.db
    .from("day_metrics")
    .select("*")
    .eq("user_id", ctx.userId)
    .eq("day_id", dayId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new ServiceError("Could not load metrics", error.code);
  return data;
}

const waterDeltaSchema = z
  .number({ error: "Enter an amount in ml" })
  .int("Whole ml only")
  .min(-5000, "At most 5000 ml at a time")
  .max(5000, "At most 5000 ml at a time")
  .refine((v) => v !== 0, "Enter an amount in ml");

/**
 * FR-FOOD-6: adds `deltaMl` (negative subtracts) to the day's water in one atomic statement (`add_water`),
 * never below 0. Returns the new total.
 */
export async function addWater(
  ctx: ServiceContext,
  dayId: unknown,
  deltaMl: unknown,
): Promise<Result<{ day_id: string; water_ml: number }>> {
  const id = uuidSchema.safeParse(dayId);
  if (!id.success) return fail("Unknown day");
  const delta = waterDeltaSchema.safeParse(deltaMl);
  if (!delta.success) return fromZodError(delta.error);
  const owns = await ctx.db.from("days").select("id, date").eq("id", id.data).eq("user_id", ctx.userId).maybeSingle();
  if (owns.error) return dbFail(owns.error);
  if (!owns.data) return fail("Unknown day");
  const { data, error } = await ctx.db.rpc("add_water", { p_day_id: id.data, p_delta: delta.data });
  if (error || data == null) return dbFail(error, "Could not save water.");
  if (delta.data > 0) await setDayStatusInProgress(ctx, id.data);
  return ok({ day_id: id.data, water_ml: data });
}

/** Water on today's day (quick add, agents). */
export async function addWaterToday(
  ctx: ServiceContext,
  deltaMl: unknown,
  opts: { at?: Date } = {},
): Promise<Result<{ day_id: string; water_ml: number; target_ml: number | null }>> {
  const { day, profile } = await dayOfInstant(ctx, opts.at);
  const result = await addWater(ctx, day.id, deltaMl);
  return result.ok ? ok({ ...result.data, target_ml: profile.water_target_ml }) : result;
}

/**
 * Upserts the day's single metrics row (day_metrics.day_id is unique). Empty fields clear the value.
 * Set `markInProgress` for today so the day leaves `planned` (FR-DAY-3).
 */
export async function saveDayMetrics(
  ctx: ServiceContext,
  dayId: unknown,
  input: unknown,
  { markInProgress = false }: { markInProgress?: boolean } = {},
): Promise<Result<DayMetrics>> {
  const id = uuidSchema.safeParse(dayId);
  if (!id.success) return fail("Unknown day");
  const parsed = dayMetricsSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);

  const owns = await ctx.db.from("days").select("id").eq("id", id.data).eq("user_id", ctx.userId).maybeSingle();
  if (owns.error) return dbFail(owns.error);
  if (!owns.data) return fail("Unknown day");

  const { data, error } = await ctx.db
    .from("day_metrics")
    .upsert({ ...parsed.data, day_id: id.data, user_id: ctx.userId, deleted_at: null }, { onConflict: "day_id" })
    .select("*")
    .single();
  if (error || !data) return dbFail(error, "Could not save metrics.");

  const hasValue = Object.values(parsed.data).some((v) => v !== null);
  if (markInProgress && hasValue) await setDayStatusInProgress(ctx, id.data);
  return ok(data);
}
