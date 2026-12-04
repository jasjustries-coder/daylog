import "server-only";

import { addDays, isIsoDate, todayFor } from "@/lib/day";
import { dayTimeToInstant, formatTime24 } from "@/lib/meals";
import { idSchema } from "@/lib/schemas/settings";
import { createSpendSchema, updateSpendSchema } from "@/lib/schemas/spend";
import type { Tables } from "@/lib/supabase/database.types";
import type { ServiceContext } from "./context";
import { dayOfInstant, ensureLoggableDay, setDayStatusInProgress, type Day } from "./days";
import { getProfile, type Profile } from "./profile";
import { dbFail, fail, fromZodError, ok, ServiceError, type Result } from "./result";

/** Spends (FR-SPEND-1..4). Amounts are integer paise; every query filters by ctx.userId. */
export type Spend = Tables<"spends">;

export type SpendCategoryRef = { id: string; name: string; color: string | null };

export type SpendRow = {
  id: string;
  amountPaise: number;
  note: string | null;
  /** Local HH:MM. */
  time: string;
  spentAt: string;
  category: SpendCategoryRef | null;
};

export type SpendWithDate = SpendRow & { date: string };

const FIELDS = "id, amount_paise, note, spent_at, created_at, spend_categories(id, name, color)";

type RawSpend = {
  id: string;
  amount_paise: number;
  note: string | null;
  spent_at: string;
  spend_categories: SpendCategoryRef | null;
};

function toRow(s: RawSpend, timeZone: string): SpendRow {
  return {
    id: s.id,
    amountPaise: Number(s.amount_paise),
    note: s.note,
    time: formatTime24(s.spent_at, timeZone),
    spentAt: s.spent_at,
    category: s.spend_categories
      ? { id: s.spend_categories.id, name: s.spend_categories.name, color: s.spend_categories.color }
      : null,
  };
}

function parseId(id: unknown): string | null {
  const parsed = idSchema.safeParse(id);
  return parsed.success ? parsed.data : null;
}

// ---------------------------------------------------------------------------------------------- reads

/** A day's spends, by time spent (Today card, Day view, get_day). */
export async function listSpendsForDay(ctx: ServiceContext, dayId: string, timeZone: string): Promise<SpendRow[]> {
  const { data, error } = await ctx.db
    .from("spends")
    .select(FIELDS)
    .eq("user_id", ctx.userId)
    .eq("day_id", dayId)
    .is("deleted_at", null)
    .order("spent_at")
    .order("created_at");
  if (error) throw new ServiceError("Could not load spends", error.code);
  return ((data ?? []) as unknown as RawSpend[]).map((s) => toRow(s, timeZone));
}

/** Spends on local dates from..to inclusive, oldest first (`list_spends`). At most 1000 rows. */
export async function listSpends(
  ctx: ServiceContext,
  range: { from: string; to: string },
): Promise<Result<{ from: string; to: string; totalPaise: number; spends: SpendWithDate[] }>> {
  const { from, to } = range;
  if (!isIsoDate(from) || !isIsoDate(to)) return fail("Use dates like 2026-12-01");
  if (from > to) return fail("`from` must be on or before `to`");
  if (addDays(from, 366) < to) return fail("Ask for at most 366 days at a time");
  const profile = await getProfile(ctx);
  const { data, error } = await ctx.db
    .from("spends")
    .select(`${FIELDS}, days!inner(date)`)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .gte("days.date", from)
    .lte("days.date", to)
    .order("spent_at")
    .limit(1000);
  if (error) return dbFail(error, "Could not load spends.");
  const spends = ((data ?? []) as unknown as (RawSpend & { days: { date: string } })[]).map((s) => ({
    ...toRow(s, profile.timezone),
    date: s.days.date,
  }));
  return ok({ from, to, totalPaise: spends.reduce((t, s) => t + s.amountPaise, 0), spends });
}

/** Category of the most recent spend: the spend sheet preselects it so a repeat spend is amount + Save. */
export async function lastSpendCategoryId(ctx: ServiceContext): Promise<string | null> {
  const { data, error } = await ctx.db
    .from("spends")
    .select("category_id")
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .not("category_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new ServiceError("Could not load spends", error.code);
  return data?.category_id ?? null;
}

// ---------------------------------------------------------------------------------------------- writes

async function checkCategory(ctx: ServiceContext, categoryId: string | null): Promise<Result<null>> {
  if (!categoryId) return ok(null);
  const { data, error } = await ctx.db
    .from("spend_categories")
    .select("id")
    .eq("id", categoryId)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) return dbFail(error);
  if (!data) return fail("That category no longer exists.", { category_id: "Pick another category" });
  return ok(null);
}

/**
 * Logs a spend (FR-SPEND-1). Default: on today's day, spent now (the day comes from the 04:00 rollover like
 * every other log). `opts.date` back-fills an earlier day (agents); `opts.at` is the offline op time.
 */
export async function createSpend(
  ctx: ServiceContext,
  input: unknown,
  opts: { date?: string; id?: string; at?: Date } = {},
): Promise<Result<Spend>> {
  const parsed = createSpendSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { amount_paise, category_id, note, time } = parsed.data;
  const category = await checkCategory(ctx, category_id);
  if (!category.ok) return category;

  let day: Day;
  let profile: Profile;
  if (opts.date) {
    const resolved = await ensureLoggableDay(ctx, opts.date);
    if (!resolved.ok) return resolved;
    day = resolved.data;
    profile = await getProfile(ctx);
  } else {
    ({ day, profile } = await dayOfInstant(ctx, opts.at));
  }
  const now = opts.at ?? new Date();
  let spentAt: Date;
  if (time) spentAt = dayTimeToInstant(day.date, time, profile.timezone, profile.day_start_hour);
  else if (day.date === todayFor(profile, now)) spentAt = now;
  else spentAt = dayTimeToInstant(day.date, "12:00", profile.timezone, profile.day_start_hour);

  const { data, error } = await ctx.db
    .from("spends")
    .insert({
      ...(opts.id ? { id: opts.id } : {}),
      user_id: ctx.userId,
      day_id: day.id,
      amount_paise,
      category_id,
      note,
      spent_at: spentAt.toISOString(),
    })
    .select("*")
    .single();
  if (error || !data) return dbFail(error, "Could not save the spend.");
  await setDayStatusInProgress(ctx, day.id);
  return ok(data);
}

/** Edits amount, category, note and time; the spend stays on its day. */
export async function updateSpend(ctx: ServiceContext, id: unknown, input: unknown): Promise<Result<Spend>> {
  const spendId = parseId(id);
  if (!spendId) return fail("Unknown spend");
  const parsed = updateSpendSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const category = await checkCategory(ctx, parsed.data.category_id);
  if (!category.ok) return category;
  const [profile, current] = await Promise.all([
    getProfile(ctx),
    ctx.db
      .from("spends")
      .select("id, days!inner(date)")
      .eq("id", spendId)
      .eq("user_id", ctx.userId)
      .is("deleted_at", null)
      .maybeSingle(),
  ]);
  if (current.error) return dbFail(current.error);
  if (!current.data) return fail("That spend no longer exists.");
  const date = (current.data as unknown as { days: { date: string } }).days.date;
  const spentAt = dayTimeToInstant(date, parsed.data.time, profile.timezone, profile.day_start_hour);
  const { data, error } = await ctx.db
    .from("spends")
    .update({
      amount_paise: parsed.data.amount_paise,
      category_id: parsed.data.category_id,
      note: parsed.data.note,
      spent_at: spentAt.toISOString(),
    })
    .eq("id", spendId)
    .eq("user_id", ctx.userId)
    .select("*")
    .single();
  if (error || !data) return dbFail(error, "Could not save the spend.");
  return ok(data);
}

async function setSpendDeleted(ctx: ServiceContext, id: unknown, deleted: boolean): Promise<Result<{ id: string }>> {
  const spendId = parseId(id);
  if (!spendId) return fail("Unknown spend");
  const { data, error } = await ctx.db
    .from("spends")
    .update({ deleted_at: deleted ? new Date().toISOString() : null })
    .eq("id", spendId)
    .eq("user_id", ctx.userId)
    .select("id")
    .maybeSingle();
  if (error) return dbFail(error);
  if (!data) return fail("That spend no longer exists.");
  return ok({ id: spendId });
}

export const softDeleteSpend = (ctx: ServiceContext, id: unknown) => setSpendDeleted(ctx, id, true);
export const restoreSpend = (ctx: ServiceContext, id: unknown) => setSpendDeleted(ctx, id, false);
