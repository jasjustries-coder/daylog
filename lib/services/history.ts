import "server-only";

import { classifyDate, isIsoMonth, monthRange } from "@/lib/history";
import { planVsActual, type PlanVsActual } from "@/lib/plan-actual";
import { dayEditSchema } from "@/lib/schemas/day-entry";
import { isIsoDate, todayFor } from "@/lib/day";
import type { ServiceContext } from "./context";
import { ensureDay, getDailySummary, getDay, type DailySummary, type Day } from "./days";
import { listHabitChecks, type HabitCheck } from "./habit-logs";
import { listTagsFor, type Tag } from "./tags";
import { listTrackerValues, type TrackerWithValue } from "./trackers";
import { getDayMetrics, saveDayMetrics, type DayMetrics } from "./metrics";
import { listPhotos, signPhotos, type SignedPhoto } from "./photos";
import { listSpendsForDay, type SpendRow } from "./spends";
import { getProfile } from "./profile";
import { dbFail, fail, fromZodError, ok, ServiceError, type Result } from "./result";

/** History (FR-HIST-1/2): month calendar data and the full read-only view of one date. */

export type MonthDay = { date: string; score: number | null; status: string | null };

/** Score and status for every day row in a month (days without a row are simply absent). */
export async function getMonthSummaries(ctx: ServiceContext, month: string): Promise<MonthDay[]> {
  if (!isIsoMonth(month)) throw new ServiceError(`Invalid month: ${month}`);
  const { from, to } = monthRange(month);
  const { data, error } = await ctx.db
    .from("daily_summary")
    .select("date, score, status")
    .eq("user_id", ctx.userId)
    .gte("date", from)
    .lte("date", to)
    .order("date");
  if (error) throw new ServiceError("Could not load the month", error.code);
  return (data ?? []).flatMap((d) => (d.date ? [{ date: d.date, score: d.score, status: d.status }] : []));
}

export type DayTask = {
  id: string;
  title: string;
  status: string;
  skipReason: string | null;
  isUnplanned: boolean;
  carried: boolean;
  carryCount: number;
  category: { name: string; color: string | null } | null;
  plannedStart: string | null;
  /** FR-TASK-5: planned vs tracked minutes and planned vs actual start. */
  planVsActual: PlanVsActual;
  tags: Tag[];
};

export type DaySet = {
  id: string;
  setNo: number;
  exercise: string;
  exerciseType: string;
  reps: number | null;
  weightKg: number | null;
  durationS: number | null;
  distanceKm: number | null;
};

export type DayWorkout = {
  id: string;
  type: string;
  isPlanned: boolean;
  startedAt: string | null;
  endedAt: string | null;
  kcal: number | null;
  notes: string | null;
  sets: DaySet[];
};

export type DayMeal = {
  id: string;
  type: string;
  eatenAt: string | null;
  isPlanned: boolean;
  note: string | null;
  items: { id: string; name: string; quantity: number; kcal: number; proteinG: number }[];
  kcal: number;
  proteinG: number;
  thumbs: { id: string; url: string }[];
};

export type DayDetail = {
  kind: "day";
  date: string;
  today: string;
  isToday: boolean;
  timezone: string;
  day: Day;
  summary: DailySummary | null;
  tasks: DayTask[];
  minutesTotal: number;
  minutesByCategory: { name: string; color: string | null; minutes: number }[];
  workouts: DayWorkout[];
  meals: DayMeal[];
  /** Photos of the day with captions (FR-GYM-9), signed thumbnail and full-size URLs. */
  dayPhotos: SignedPhoto[];
  metrics: DayMetrics | null;
  habits: HabitCheck[];
  trackers: TrackerWithValue[];
  /** Spends (FR-SPEND-3), amounts in paise (₹ × 100). */
  spends: SpendRow[];
  spendTotalPaise: number;
  tags: Tag[];
  notes: { id: string; body: string; createdAt: string }[];
};

export type DayLookup =
  | DayDetail
  | { kind: "invalid"; date: string; today: string }
  | { kind: "future"; date: string; today: string }
  | { kind: "empty"; date: string; today: string; isToday: boolean };

const THUMB_TTL_SECONDS = 60 * 60;

/** Everything logged on a date (FR-HIST-2). Never creates the day; invalid or future dates return a kind. */
export async function getDayDetail(ctx: ServiceContext, date: string): Promise<DayLookup> {
  const profile = await getProfile(ctx);
  const today = todayFor(profile);
  const kind = classifyDate(date, today);
  if (kind === "invalid" || kind === "future") return { kind, date, today };

  const day = await getDay(ctx, date);
  if (!day) return { kind: "empty", date, today, isToday: kind === "today" };

  const [summary, tasks, categories, workouts, meals, metrics, habits, notes, entries, trackers, dayTags, spends] =
    await Promise.all([
      getDailySummary(ctx, day.id),
      ctx.db
        .from("tasks")
        .select(
          "id, title, status, skip_reason, is_unplanned, carried_from_task_id, carry_count, planned_start, planned_end, est_minutes, sort_order, categories(name, color)",
        )
        .eq("user_id", ctx.userId)
        .eq("day_id", day.id)
        .is("deleted_at", null)
        .order("sort_order")
        .order("created_at"),
      ctx.db.from("categories").select("id, name, color").eq("user_id", ctx.userId),
      ctx.db
        .from("workouts")
        .select(
          "id, type, is_planned, started_at, ended_at, kcal_estimate, kcal_override, notes, created_at, workout_sets(id, set_no, reps, weight_kg, duration_s, distance_km, deleted_at, created_at, exercises(name, type))",
        )
        .eq("user_id", ctx.userId)
        .eq("day_id", day.id)
        .is("deleted_at", null)
        .order("created_at"),
      ctx.db
        .from("meals")
        .select(
          "id, type, eaten_at, is_planned, note, created_at, meal_items(id, name, quantity, kcal, protein_g, deleted_at)",
        )
        .eq("user_id", ctx.userId)
        .eq("day_id", day.id)
        .is("deleted_at", null)
        .order("eaten_at", { nullsFirst: false })
        .order("created_at"),
      getDayMetrics(ctx, day.id),
      listHabitChecks(ctx, day.id),
      ctx.db
        .from("notes")
        .select("id, body_md, created_at")
        .eq("user_id", ctx.userId)
        .eq("entity_type", "day")
        .eq("entity_id", day.id)
        .is("deleted_at", null)
        .order("created_at"),
      ctx.db
        .from("time_entries")
        .select("task_id, started_at, ended_at")
        .eq("user_id", ctx.userId)
        .eq("day_id", day.id)
        .is("deleted_at", null),
      listTrackerValues(ctx, day.id),
      listTagsFor(ctx, "day", [day.id]),
      listSpendsForDay(ctx, day.id, profile.timezone),
    ]);
  for (const r of [tasks, categories, workouts, meals, notes, entries]) {
    if (r.error) throw new ServiceError("Could not load the day", r.error.code);
  }

  const categoryById = new Map((categories.data ?? []).map((c) => [c.id, c]));
  const byCategory = Object.entries((summary?.minutes_by_category ?? {}) as Record<string, number>)
    .map(([key, minutes]) => {
      const c = categoryById.get(key);
      return { name: c?.name ?? "No category", color: c?.color ?? null, minutes: Number(minutes) || 0 };
    })
    .filter((c) => c.minutes > 0)
    .sort((a, b) => b.minutes - a.minutes);

  const mealRows = meals.data ?? [];
  const taskRows = tasks.data ?? [];
  const [thumbs, taskTags, dayPhotoRows] = await Promise.all([
    mealThumbs(
      ctx,
      mealRows.map((m) => m.id),
    ),
    listTagsFor(
      ctx,
      "task",
      taskRows.map((t) => t.id),
    ),
    listPhotos(ctx, "day", [day.id]),
  ]);
  const dayPhotos = await signPhotos(ctx, dayPhotoRows, true);

  return {
    kind: "day",
    date,
    today,
    isToday: kind === "today",
    timezone: profile.timezone,
    day,
    summary,
    tasks: taskRows.map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      skipReason: t.skip_reason,
      isUnplanned: t.is_unplanned,
      carried: t.carried_from_task_id !== null || t.carry_count > 0,
      carryCount: t.carry_count,
      category: t.categories ? { name: t.categories.name, color: t.categories.color } : null,
      plannedStart: t.planned_start,
      planVsActual: planVsActual(t, entries.data ?? [], profile.timezone),
      tags: taskTags[t.id] ?? [],
    })),
    minutesTotal: summary?.minutes_tracked ?? 0,
    minutesByCategory: byCategory,
    workouts: (workouts.data ?? []).map((w) => ({
      id: w.id,
      type: w.type,
      isPlanned: w.is_planned,
      startedAt: w.started_at,
      endedAt: w.ended_at,
      kcal: w.kcal_override ?? w.kcal_estimate,
      notes: w.notes,
      sets: (w.workout_sets ?? [])
        .filter((s) => s.deleted_at === null)
        .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.set_no - b.set_no)
        .map((s) => ({
          id: s.id,
          setNo: s.set_no,
          exercise: s.exercises?.name ?? "Exercise",
          exerciseType: s.exercises?.type ?? w.type,
          reps: s.reps,
          weightKg: s.weight_kg === null ? null : Number(s.weight_kg),
          durationS: s.duration_s,
          distanceKm: s.distance_km === null ? null : Number(s.distance_km),
        })),
    })),
    meals: mealRows.map((m) => {
      const items = (m.meal_items ?? [])
        .filter((i) => i.deleted_at === null)
        .map((i) => ({
          id: i.id,
          name: i.name,
          quantity: Number(i.quantity),
          kcal: Number(i.kcal),
          proteinG: Number(i.protein_g),
        }));
      return {
        id: m.id,
        type: m.type,
        eatenAt: m.eaten_at,
        isPlanned: m.is_planned,
        note: m.note,
        items,
        kcal: items.reduce((s, i) => s + i.kcal, 0),
        proteinG: items.reduce((s, i) => s + i.proteinG, 0),
        thumbs: thumbs.get(m.id) ?? [],
      };
    }),
    dayPhotos,
    metrics,
    habits,
    trackers,
    spends,
    spendTotalPaise: spends.reduce((t, s) => t + s.amountPaise, 0),
    tags: dayTags[day.id] ?? [],
    notes: (notes.data ?? []).map((n) => ({ id: n.id, body: n.body_md, createdAt: n.created_at })),
  };
}

export type GalleryKind = "all" | "meal" | "day";
export type GalleryPhoto = {
  id: string;
  kind: "meal" | "day";
  /** The meal for meal photos; null for day photos (they open the Day view). */
  mealId: string | null;
  mealType: string | null;
  caption: string | null;
  url: string;
  eatenAt: string | null;
};
export type GalleryMonth = { month: string; days: { date: string; photos: GalleryPhoto[] }[]; total: number };

type PhotoRow = {
  id: string;
  entity_id: string;
  thumb_path: string | null;
  storage_path: string;
  created_at: string;
  caption: string | null;
};

async function photosOf(ctx: ServiceContext, entityType: "meal" | "day", ids: string[]): Promise<PhotoRow[]> {
  const rows: PhotoRow[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await ctx.db
      .from("photos")
      .select("id, entity_id, thumb_path, storage_path, created_at, caption")
      .eq("user_id", ctx.userId)
      .eq("entity_type", entityType)
      .in("entity_id", ids.slice(i, i + 100))
      .is("deleted_at", null);
    if (error) throw new ServiceError("Could not load photos", error.code);
    rows.push(...(data ?? []));
  }
  return rows;
}

/**
 * Meal photos and day photos (FR-HIST-5, FR-GYM-9) of one month grouped by date, newest first, with signed
 * thumbnail URLs. `kind` filters to meal photos or day photos. Within a date, day photos come first.
 */
export async function getPhotoMonth(
  ctx: ServiceContext,
  month: string,
  kind: GalleryKind = "all",
): Promise<GalleryMonth> {
  if (!isIsoMonth(month)) throw new ServiceError(`Invalid month: ${month}`);
  const { from, to } = monthRange(month);
  const days = await ctx.db
    .from("days")
    .select("id, date, meals(id, type, eaten_at, created_at, deleted_at)")
    .eq("user_id", ctx.userId)
    .gte("date", from)
    .lte("date", to)
    .is("deleted_at", null);
  if (days.error) throw new ServiceError("Could not load photos", days.error.code);
  const dateByDay = new Map<string, string>();
  const meals = new Map<string, { date: string; type: string; eatenAt: string | null; createdAt: string }>();
  for (const d of days.data ?? []) {
    dateByDay.set(d.id, d.date);
    for (const m of d.meals ?? []) {
      if (m.deleted_at === null)
        meals.set(m.id, { date: d.date, type: m.type, eatenAt: m.eaten_at, createdAt: m.created_at });
    }
  }
  const empty: GalleryMonth = { month, days: [], total: 0 };
  const [mealRows, dayRows] = await Promise.all([
    kind === "day" ? [] : photosOf(ctx, "meal", [...meals.keys()]),
    kind === "meal" ? [] : photosOf(ctx, "day", [...dateByDay.keys()]),
  ]);
  if (mealRows.length + dayRows.length === 0) return empty;

  const paths = [...mealRows, ...dayRows].map((p) => p.thumb_path ?? p.storage_path);
  const signed = await ctx.db.storage.from("photos").createSignedUrls(paths, THUMB_TTL_SECONDS);
  const urlByPath = new Map((signed.data ?? []).flatMap((s) => (s.signedUrl && s.path ? [[s.path, s.signedUrl]] : [])));

  const byDate = new Map<string, (GalleryPhoto & { sortKey: string })[]>();
  const push = (date: string, photo: GalleryPhoto & { sortKey: string }) => {
    const list = byDate.get(date) ?? [];
    list.push(photo);
    byDate.set(date, list);
  };
  for (const p of mealRows) {
    const meal = meals.get(p.entity_id);
    const url = urlByPath.get(p.thumb_path ?? p.storage_path);
    if (!meal || !url) continue;
    push(meal.date, {
      id: p.id,
      kind: "meal",
      mealId: p.entity_id,
      mealType: meal.type,
      caption: null,
      url,
      eatenAt: meal.eatenAt,
      sortKey: `1|${meal.eatenAt ?? meal.createdAt}|${p.created_at}`,
    });
  }
  for (const p of dayRows) {
    const date = dateByDay.get(p.entity_id);
    const url = urlByPath.get(p.thumb_path ?? p.storage_path);
    if (!date || !url) continue;
    push(date, {
      id: p.id,
      kind: "day",
      mealId: null,
      mealType: null,
      caption: p.caption,
      url,
      eatenAt: null,
      sortKey: `0|${p.created_at}`,
    });
  }
  const grouped = [...byDate.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, list]) => ({
      date,
      photos: list
        .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
        .map((p): GalleryPhoto => ({
          id: p.id,
          kind: p.kind,
          mealId: p.mealId,
          mealType: p.mealType,
          caption: p.caption,
          url: p.url,
          eatenAt: p.eatenAt,
        })),
    }));
  return { month, days: grouped, total: grouped.reduce((n, d) => n + d.photos.length, 0) };
}

/** Signed thumbnail URLs (private bucket) for meal photos, grouped by meal id. */
async function mealThumbs(ctx: ServiceContext, mealIds: string[]): Promise<Map<string, { id: string; url: string }[]>> {
  const result = new Map<string, { id: string; url: string }[]>();
  if (mealIds.length === 0) return result;
  const { data, error } = await ctx.db
    .from("photos")
    .select("id, entity_id, thumb_path, storage_path, created_at")
    .eq("user_id", ctx.userId)
    .eq("entity_type", "meal")
    .in("entity_id", mealIds)
    .is("deleted_at", null)
    .order("created_at");
  if (error) throw new ServiceError("Could not load photos", error.code);
  const photos = (data ?? []).map((p) => ({ ...p, path: p.thumb_path ?? p.storage_path }));
  if (photos.length === 0) return result;

  const signed = await ctx.db.storage.from("photos").createSignedUrls(
    photos.map((p) => p.path),
    THUMB_TTL_SECONDS,
  );
  // A missing object should not break the day view; it just shows no thumbnail.
  const urlByPath = new Map((signed.data ?? []).flatMap((s) => (s.signedUrl && s.path ? [[s.path, s.signedUrl]] : [])));
  for (const p of photos) {
    const url = urlByPath.get(p.path);
    if (!url) continue;
    const list = result.get(p.entity_id) ?? [];
    list.push({ id: p.id, url });
    result.set(p.entity_id, list);
  }
  return result;
}

/**
 * Edit mode of the Day view: mood, energy, reflection and metrics for today or a past date.
 * A past date without a day row gets one (closed, no recurring tasks), so history can be back-filled.
 */
export async function updateDayEntry(
  ctx: ServiceContext,
  date: unknown,
  input: unknown,
): Promise<Result<{ date: string }>> {
  if (typeof date !== "string" || !isIsoDate(date)) return fail("Unknown date");
  const parsed = dayEditSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);

  const profile = await getProfile(ctx);
  const today = todayFor(profile);
  const kind = classifyDate(date, today);
  if (kind === "future") return fail("You can't log a day that hasn't started yet.");

  let day = await getDay(ctx, date);
  if (!day) {
    if (kind === "today") {
      day = await ensureDay(ctx, date);
    } else {
      const created = await ctx.db
        .from("days")
        .upsert(
          { user_id: ctx.userId, date, status: "closed", closed_at: new Date().toISOString() },
          { onConflict: "user_id,date", ignoreDuplicates: true },
        )
        .select("*")
        .maybeSingle();
      if (created.error) return dbFail(created.error, "Could not open the day.");
      day = created.data ?? (await getDay(ctx, date));
      if (!day) return fail("Could not open the day.");
    }
  }

  const { metrics, ...fields } = parsed.data;
  const { error } = await ctx.db.from("days").update(fields).eq("id", day.id).eq("user_id", ctx.userId);
  if (error) return dbFail(error, "Could not save the day.");

  const hasMetrics = Object.values(metrics).some((v) => v !== null);
  const existing = await getDayMetrics(ctx, day.id);
  if (hasMetrics || existing) {
    const saved = await saveDayMetrics(ctx, day.id, metrics, { markInProgress: kind === "today" });
    if (!saved.ok) return saved;
  }
  return ok({ date });
}
