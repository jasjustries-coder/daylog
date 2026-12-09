import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { completionRate, gymStreaks, movingAverage, usableFactors, type FactorStat } from "@/lib/insights";
import { insightsRangeSchema } from "@/lib/schemas/insights";
import type { ServiceContext } from "./context";
import { ServiceError } from "./result";

/**
 * Insights (FR-ANL-2..5). One RPC to the security-invoker `get_insights` SQL function returns every
 * aggregate; this service only renames fields and adds the small derived series (moving average, streaks,
 * factor filtering). Returns numbers, not chart config, so the MCP `get_insights` tool can reuse it.
 */

const num = z.coerce.number();
const numOrNull = z.union([z.number(), z.string().transform(Number)]).nullable();

const rowSchema = z.object({
  from: z.string(),
  to: z.string(),
  targets: z.object({ kcal: numOrNull, protein_g: numOrNull }),
  days: z.array(
    z.object({
      date: z.string(),
      logged: z.boolean(),
      score: numOrNull,
      mood: numOrNull,
      gym_status: z.string().nullable(),
      gym_went: z.boolean(),
      tasks_total: num,
      tasks_done: num,
      tasks_skipped: num,
      kcal_in: numOrNull,
      kcal_out: numOrNull,
      protein_g: numOrNull,
      minutes_tracked: num,
      weight_kg: numOrNull,
      sleep_hours: numOrNull,
    }),
  ),
  gym_weeks: z.array(z.object({ week: z.string(), gym_days: num })),
  categories: z.array(
    z.object({ category_id: z.string().nullable(), name: z.string(), color: z.string().nullable(), minutes: num }),
  ),
  volume: z.array(z.object({ week: z.string(), muscle_group: z.string(), volume: num })),
  prs: z.array(
    z.object({
      date: z.string(),
      exercise: z.string(),
      weight_kg: num,
      reps: num,
      e1rm_kg: num,
      weight_pr: z.boolean(),
      e1rm_pr: z.boolean(),
    }),
  ),
  factors: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      kind: z.string(),
      with_days: num,
      without_days: num,
      score_with: numOrNull,
      score_without: numOrNull,
      mood_with: numOrNull,
      mood_without: numOrNull,
    }),
  ),
  skipped_tasks: z.array(z.object({ title: z.string(), count: num })),
  skip_reasons: z.array(z.object({ reason: z.string(), count: num })),
});

export type InsightsDay = {
  date: string;
  logged: boolean;
  score: number | null;
  mood: number | null;
  gymStatus: string | null;
  gymWent: boolean;
  tasksTotal: number;
  tasksDone: number;
  tasksSkipped: number;
  /** done ÷ all tasks, 0–100; null without tasks. */
  completionRate: number | null;
  kcalIn: number | null;
  /** kcal burned in logged workouts (estimate). */
  kcalOut: number | null;
  proteinG: number | null;
  minutesTracked: number;
  weightKg: number | null;
  /** 7-day trailing average of weightKg. */
  weightAvg7: number | null;
  /** Sleep logged on this day (the night before it). */
  sleepHours: number | null;
};

export type Insights = {
  from: string;
  to: string;
  loggedDays: number;
  targets: { kcal: number | null; proteinG: number | null };
  days: InsightsDay[];
  averages: {
    score: number | null;
    completionRate: number | null;
    kcalIn: number | null;
    proteinG: number | null;
  };
  hoursByCategory: { categoryId: string | null; name: string; color: string | null; hours: number }[];
  gym: { weeks: { week: string; gymDays: number }[]; totalDays: number; currentStreak: number; longestStreak: number };
  volumeByMuscleGroup: { week: string; muscleGroup: string; volumeKg: number }[];
  prs: {
    date: string;
    exercise: string;
    weightKg: number;
    reps: number;
    e1rmKg: number;
    weightPr: boolean;
    e1rmPr: boolean;
  }[];
  sleepVsMood: { date: string; sleepHours: number; mood: number }[];
  /** "What works": only factors with ≥ 5 days on each side. Correlation, not cause. */
  whatWorks: FactorStat[];
  /** Every factor before the ≥ 5-day filter, for agents that want the raw counts. */
  allFactors: FactorStat[];
  skippedTasks: { title: string; count: number }[];
  skipReasons: { reason: string; count: number }[];
};

function mean(values: (number | null)[], digits = 0): number | null {
  const v = values.filter((x): x is number => x !== null);
  if (v.length === 0) return null;
  const f = 10 ** digits;
  return Math.round((v.reduce((a, b) => a + b, 0) / v.length) * f) / f;
}

/** All Insights numbers for an inclusive local-date range (FR-ANL-2..5). Throws ServiceError on bad input. */
export async function getInsights(ctx: ServiceContext, input: { from: string; to: string }): Promise<Insights> {
  const parsed = insightsRangeSchema.safeParse(input);
  if (!parsed.success) throw new ServiceError(parsed.error.issues[0]?.message ?? "Invalid range", "invalid_range");
  const { from, to } = parsed.data;

  const { data, error } = await ctx.db.rpc("get_insights", { p_user_id: ctx.userId, p_from: from, p_to: to });
  if (error) throw new ServiceError("Could not load insights", error.code);
  const row = rowSchema.safeParse(data);
  if (!row.success) throw new ServiceError("Insights came back in an unexpected shape");
  const r = row.data;

  const weightAvg = movingAverage(r.days.map((d) => d.weight_kg));
  const days: InsightsDay[] = r.days.map((d, i) => ({
    date: d.date,
    logged: d.logged,
    score: d.score,
    mood: d.mood,
    gymStatus: d.gym_status,
    gymWent: d.gym_went,
    tasksTotal: d.tasks_total,
    tasksDone: d.tasks_done,
    tasksSkipped: d.tasks_skipped,
    completionRate: completionRate(d.tasks_done, d.tasks_total),
    kcalIn: d.kcal_in,
    kcalOut: d.kcal_out,
    proteinG: d.protein_g,
    minutesTracked: d.minutes_tracked,
    weightKg: d.weight_kg,
    weightAvg7: weightAvg[i] ?? null,
    sleepHours: d.sleep_hours,
  }));

  const allFactors: FactorStat[] = r.factors.map((f) => ({
    key: f.key,
    label: f.label,
    kind: f.kind,
    withDays: f.with_days,
    withoutDays: f.without_days,
    scoreWith: f.score_with,
    scoreWithout: f.score_without,
    moodWith: f.mood_with,
    moodWithout: f.mood_without,
  }));

  const streaks = gymStreaks(days);
  const totalTasks = days.reduce((s, d) => s + d.tasksTotal, 0);
  const doneTasks = days.reduce((s, d) => s + d.tasksDone, 0);

  return {
    from: r.from,
    to: r.to,
    loggedDays: days.filter((d) => d.logged).length,
    targets: { kcal: r.targets.kcal, proteinG: r.targets.protein_g },
    days,
    averages: {
      score: mean(days.map((d) => d.score)),
      completionRate: completionRate(doneTasks, totalTasks),
      kcalIn: mean(days.map((d) => d.kcalIn)),
      proteinG: mean(
        days.map((d) => d.proteinG),
        1,
      ),
    },
    hoursByCategory: r.categories.map((c) => ({
      categoryId: c.category_id,
      name: c.name,
      color: c.color,
      hours: Math.round((c.minutes / 60) * 10) / 10,
    })),
    gym: {
      weeks: r.gym_weeks.map((w) => ({ week: w.week, gymDays: w.gym_days })),
      totalDays: days.filter((d) => d.gymWent).length,
      currentStreak: streaks.current,
      longestStreak: streaks.longest,
    },
    volumeByMuscleGroup: r.volume.map((v) => ({ week: v.week, muscleGroup: v.muscle_group, volumeKg: v.volume })),
    prs: r.prs.map((p) => ({
      date: p.date,
      exercise: p.exercise,
      weightKg: p.weight_kg,
      reps: p.reps,
      e1rmKg: p.e1rm_kg,
      weightPr: p.weight_pr,
      e1rmPr: p.e1rm_pr,
    })),
    sleepVsMood: days.flatMap((d) =>
      d.sleepHours !== null && d.mood !== null ? [{ date: d.date, sleepHours: d.sleepHours, mood: d.mood }] : [],
    ),
    whatWorks: usableFactors(allFactors),
    allFactors,
    skippedTasks: r.skipped_tasks,
    skipReasons: r.skip_reasons,
  };
}
