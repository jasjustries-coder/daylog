import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { MEAL_TYPES } from "@/lib/meals";
import { ensureDay } from "@/lib/services/days";
import { foods } from "@/lib/services/libraries";
import {
  addPlannedMealItem,
  listPlannedMeals,
  listPlannedWorkouts,
  listWorkoutTemplates,
  planWorkout,
} from "@/lib/services/planning";
import { createTask, type Task } from "@/lib/services/tasks";
import { dbFail, fail, ok, type Result } from "@/lib/services/result";
import { defineTool, type AgentContext } from "../registry";
import { dateField, resolveCategory, taskFields, taskPayload, today, tomorrow } from "./shared";

const plannedMeal = z
  .object({
    type: z.enum(MEAL_TYPES).describe("Meal: breakfast, lunch, dinner, snack or drink."),
    food: z.string().trim().min(1).max(80).optional().describe('A My Foods name, e.g. "Oats with milk".'),
    food_id: z.uuid().optional().describe("A My Foods id; alternative to `food`."),
  })
  .refine((m) => !!m.food || !!m.food_id, { message: "Give food (a My Foods name) or food_id", path: ["food"] });

type WorkoutChoice = { kind: "template"; template_id: string } | { kind: "rest" };

async function resolveWorkout(
  ctx: AgentContext,
  input: { workout_template?: string; workout_template_id?: string; rest_day?: boolean },
): Promise<Result<WorkoutChoice | null>> {
  if (input.rest_day) return ok({ kind: "rest" });
  if (!input.workout_template && !input.workout_template_id) return ok(null);
  const list = await listWorkoutTemplates(ctx);
  const wanted = input.workout_template?.trim().toLowerCase();
  const match = input.workout_template_id
    ? list.find((t) => t.id === input.workout_template_id)
    : list.find((t) => t.name.toLowerCase() === wanted);
  if (match) return ok({ kind: "template", template_id: match.id });
  if (input.workout_template_id) return fail("Unknown workout template");
  const names = list.map((t) => t.name).join(", ") || "(none; create one on the Gym screen)";
  return fail(`Unknown workout template "${input.workout_template}". Use one of: ${names}.`);
}

async function resolveFoods(
  ctx: AgentContext,
  meals: { food?: string; food_id?: string }[],
): Promise<Result<string[]>> {
  if (meals.length === 0) return ok([]);
  const list = await foods.list(ctx);
  const ids: string[] = [];
  for (const m of meals) {
    const wanted = m.food?.trim().toLowerCase();
    const match = m.food_id ? list.find((f) => f.id === m.food_id) : list.find((f) => f.name.toLowerCase() === wanted);
    if (!match) {
      if (m.food_id) return fail("Unknown food: that id is not in My Foods.");
      const names = list.slice(0, 30).map((f) => f.name);
      const more = list.length > names.length ? `, … (${list.length - names.length} more)` : "";
      return fail(
        `"${m.food}" is not in My Foods. Save it with save_food first, or use one of: ${names.join(", ")}${more}.`,
      );
    }
    ids.push(match.id);
  }
  return ok(ids);
}

/** Planned meal rows of a day, empty ones included (the service reuses them), for the audit trail. */
async function plannedMealIds(ctx: AgentContext, dayId: string): Promise<Result<Set<string>>> {
  const { data, error } = await ctx.db
    .from("meals")
    .select("id")
    .eq("user_id", ctx.userId)
    .eq("day_id", dayId)
    .eq("is_planned", true)
    .is("deleted_at", null);
  if (error) return dbFail(error);
  return ok(new Set((data ?? []).map((m) => m.id)));
}

export const planDay = defineTool({
  name: "plan_day",
  title: "Plan a day",
  description:
    "Plans today or a future date (default: tomorrow), like the Plan tomorrow screen. Give any of: tasks (appended; " +
    "existing tasks stay; times 24-hour HH:MM local time, estimates in minutes, priority 1 high to 3 low), a workout " +
    "(`workout_template` by name or `workout_template_id`, replacing an earlier planned workout; or `rest_day: true`), " +
    "and planned meals (one serving of a My Foods item per entry, by name or id; kcal and protein are copied from My " +
    "Foods). Planned workouts and meals do not count as done or eaten. Recurring tasks for that weekday are added " +
    "automatically when the day is first created.",
  scope: "write",
  input: z
    .object({
      date: dateField.optional().describe("Local date YYYY-MM-DD, today or later. Default: tomorrow."),
      tasks: z.array(z.object(taskFields)).min(1).max(50).optional().describe("Tasks to add, in order."),
      workout_template: z
        .string()
        .trim()
        .min(1)
        .max(80)
        .optional()
        .describe('Plan this workout template by name, e.g. "Push day" (case-insensitive).'),
      workout_template_id: z.uuid().optional().describe("Workout template id; alternative to `workout_template`."),
      rest_day: z.literal(true).optional().describe("true: plan a rest day (no workout)."),
      meals: z.array(plannedMeal).min(1).max(30).optional().describe("Planned meal items, one serving each."),
    })
    .refine((v) => v.tasks || v.workout_template || v.workout_template_id || v.rest_day || v.meals, {
      message: "Give tasks, a workout (template or rest_day) or meals",
      path: ["tasks"],
    })
    .refine((v) => [v.workout_template, v.workout_template_id, v.rest_day].filter(Boolean).length <= 1, {
      message: "Give one of workout_template, workout_template_id or rest_day",
      path: ["workout_template"],
    }),
  example: {
    date: "2026-12-02",
    tasks: [
      { title: "Write weekly report", category: "Work", planned_start: "09:30", planned_end: "11:00", priority: 1 },
    ],
    workout_template: "Push day",
    meals: [
      { type: "breakfast", food: "Oats with milk" },
      { type: "lunch", food: "Dal and rice" },
    ],
  },
  handler: async (ctx, input, audit) => {
    const { today: todayDate } = await today(ctx);
    const date = input.date ?? (await tomorrow(ctx));
    if (date < todayDate) return fail("plan_day plans today or a future date. Use add_task for past days.");

    // Resolve every name first so a typo fails before anything is written.
    const categoryIds: (string | null)[] = [];
    for (const t of input.tasks ?? []) {
      const category = await resolveCategory(ctx, t);
      if (!category.ok) return { ...category, error: `Task "${t.title}": ${category.error}` };
      categoryIds.push(category.data);
    }
    const workout = await resolveWorkout(ctx, input);
    if (!workout.ok) return workout;
    const foodIds = await resolveFoods(ctx, input.meals ?? []);
    if (!foodIds.ok) return foodIds;

    const day = await ensureDay(ctx, date);
    const created: Task[] = [];
    for (const [i, t] of (input.tasks ?? []).entries()) {
      const result = await createTask(ctx, day.id, taskPayload(t, categoryIds[i] ?? null), { unplanned: false });
      if (!result.ok) return { ...result, error: `Task "${t.title}": ${result.error}` };
      audit.created("tasks", result.data.id);
      created.push(result.data);
    }

    if (workout.data) {
      await audit.snapshot("days", day.id);
      const before = await listPlannedWorkouts(ctx, day.id);
      for (const w of before) await audit.snapshot("workouts", w.id);
      const result = await planWorkout(ctx, { day_id: day.id, choice: workout.data });
      if (!result.ok) return result;
      const seen = new Set(before.map((w) => w.id));
      for (const w of await listPlannedWorkouts(ctx, day.id)) if (!seen.has(w.id)) audit.created("workouts", w.id);
    }

    if (input.meals) {
      const before = await plannedMealIds(ctx, day.id);
      if (!before.ok) return before;
      for (const [i, m] of input.meals.entries()) {
        const result = await addPlannedMealItem(ctx, { day_id: day.id, type: m.type, food_id: foodIds.data[i] });
        if (!result.ok) return result;
        const after = await plannedMealIds(ctx, day.id);
        if (after.ok) {
          for (const id of after.data) {
            if (!before.data.has(id)) {
              audit.created("meals", id);
              before.data.add(id);
            }
          }
        }
        audit.created("meal_items", result.data.id);
      }
    }

    const [plannedWorkouts, plannedMeals] = await Promise.all([
      workout.data ? listPlannedWorkouts(ctx, day.id) : Promise.resolve(undefined),
      input.meals ? listPlannedMeals(ctx, day.id) : Promise.resolve(undefined),
    ]);
    return ok({
      date,
      day_id: day.id,
      tasks: created,
      ...(workout.data ? { rest_day: workout.data.kind === "rest", planned_workouts: plannedWorkouts } : {}),
      ...(plannedMeals ? { planned_meals: plannedMeals } : {}),
    });
  },
});
