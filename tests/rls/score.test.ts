import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DB_URL, deleteUsers, makeUser, type TestUser } from "./local";

// Day score (FR-ANL-1), ensure_day (FR-DAY-1) and daily_summary against the real local database.
// Setup rows are written as postgres; the score triggers fire the same way as for browser writes.
const db = new Client({ connectionString: DB_URL });
let owner: TestUser;
let habitUser: TestUser;

async function ensureDay(user: TestUser, date: string): Promise<string> {
  const { data, error } = await user.client.rpc("ensure_day", { p_date: date });
  if (error || !data) throw error ?? new Error("ensure_day returned nothing");
  return data.id;
}

async function score(dayId: string): Promise<number | null> {
  const res = await db.query<{ score: number | null }>("select score from public.days where id = $1", [dayId]);
  return res.rows[0]!.score;
}

async function addTasks(user: TestUser, dayId: string, tasks: { status: string; skip_reason?: string }[]) {
  for (const t of tasks) {
    await db.query(
      "insert into public.tasks (user_id, day_id, title, status, skip_reason) values ($1, $2, 'task', $3, $4)",
      [user.id, dayId, t.status, t.skip_reason ?? null],
    );
  }
}

async function addMeal(user: TestUser, dayId: string, kcal: number, opts: { planned?: boolean } = {}) {
  const meal = await db.query<{ id: string }>(
    "insert into public.meals (user_id, day_id, type, is_planned) values ($1, $2, 'lunch', $3) returning id",
    [user.id, dayId, opts.planned ?? false],
  );
  await db.query(
    "insert into public.meal_items (user_id, meal_id, name, kcal, protein_g) values ($1, $2, 'food', $3, 20)",
    [user.id, meal.rows[0]!.id, kcal],
  );
  return meal.rows[0]!.id;
}

async function setGym(dayId: string, status: string | null) {
  await db.query("update public.days set gym_status = $2 where id = $1", [dayId, status]);
}

async function setWeights(user: TestUser, weights: Record<string, number | boolean>) {
  await db.query("update public.profiles set score_weights = $2 where id = $1", [user.id, JSON.stringify(weights)]);
}

const DEFAULT_WEIGHTS = { tasks: 40, gym: 20, calories: 20, habits: 20 };

beforeAll(async () => {
  await db.connect();
  owner = await makeUser("score");
  habitUser = await makeUser("habits");
  await db.query("update public.profiles set kcal_target = 2000 where id = any($1)", [[owner.id, habitUser.id]]);
});

afterAll(async () => {
  await deleteUsers(owner, habitUser);
  await db.end();
});

describe("ensure_day", () => {
  it("is idempotent and inserts recurring tasks only on first creation for matching weekdays", async () => {
    // 2021-01-04 is a Monday (dow 1).
    await db.query(
      `insert into public.recurring_rules (user_id, title, days_of_week, active, est_minutes) values
         ($1, 'Stretch', '{1,3,5}', true, 10),
         ($1, 'Weekend run', '{0,6}', true, null),
         ($1, 'Old habit', '{1}', false, null)`,
      [owner.id],
    );
    const first = await ensureDay(owner, "2021-01-04");
    const second = await ensureDay(owner, "2021-01-04");
    expect(second).toBe(first);

    const tasks = await db.query<{ title: string; recurring_rule_id: string | null; est_minutes: number | null }>(
      "select title, recurring_rule_id, est_minutes from public.tasks where day_id = $1",
      [first],
    );
    expect(tasks.rows.map((t) => t.title)).toEqual(["Stretch"]);
    expect(tasks.rows[0]!.recurring_rule_id).not.toBeNull();
    expect(tasks.rows[0]!.est_minutes).toBe(10);

    const sunday = await ensureDay(owner, "2021-01-03");
    const sundayTasks = await db.query("select title from public.tasks where day_id = $1", [sunday]);
    expect(sundayTasks.rows.map((t) => t.title)).toEqual(["Weekend run"]);

    await db.query("delete from public.recurring_rules where user_id = $1", [owner.id]);
  });

  it("requires a signed-in user", async () => {
    await expect(db.query("select public.ensure_day('2027-02-01')")).rejects.toThrow(/signed-in/);
  });
});

describe("recompute_day_score", () => {
  it("is null when no component has data", async () => {
    const day = await ensureDay(owner, "2021-03-01");
    expect(await score(day)).toBeNull();
  });

  it("scores tasks alone, renormalised to 100", async () => {
    const day = await ensureDay(owner, "2021-03-02");
    await addTasks(owner, day, [{ status: "done" }, { status: "todo" }, { status: "todo" }, { status: "skipped" }]);
    expect(await score(day)).toBe(25);
  });

  it("ignores soft-deleted tasks", async () => {
    const day = await ensureDay(owner, "2021-03-03");
    await addTasks(owner, day, [{ status: "done" }, { status: "todo" }]);
    expect(await score(day)).toBe(50);
    await db.query("update public.tasks set deleted_at = now() where day_id = $1 and status = 'todo'", [day]);
    expect(await score(day)).toBe(100);
  });

  it("adds gym: went and rest_day count fully, skipped counts zero", async () => {
    const day = await ensureDay(owner, "2021-03-04");
    await addTasks(owner, day, [{ status: "done" }, { status: "todo" }, { status: "todo" }, { status: "todo" }]);
    await setGym(day, "went");
    // (40 × 0.25 + 20 × 1) / 60 = 50
    expect(await score(day)).toBe(50);
    await setGym(day, "rest_day");
    expect(await score(day)).toBe(50);
    await setGym(day, "skipped");
    // (10 + 0) / 60 = 16.7
    expect(await score(day)).toBe(17);
    await setGym(day, null);
    expect(await score(day)).toBe(25);
  });

  it("scores calories in bands: ±10 % full, linear to zero at ±50 %", async () => {
    const day = await ensureDay(owner, "2021-03-05");
    const meal = await addMeal(owner, day, 2000);
    expect(await score(day)).toBe(100);

    const setKcal = (kcal: number) =>
      db.query("update public.meal_items set kcal = $2 where meal_id = $1", [meal, kcal]);
    await setKcal(1800); // -10 %
    expect(await score(day)).toBe(100);
    await setKcal(2600); // +30 % → 0.5
    expect(await score(day)).toBe(50);
    await setKcal(1200); // -40 % → 0.25
    expect(await score(day)).toBe(25);
    await setKcal(3000); // +50 % → 0
    expect(await score(day)).toBe(0);
    await setKcal(5000);
    expect(await score(day)).toBe(0);
  });

  it("excludes calories without a target, planned meals, and soft-deleted meals", async () => {
    const day = await ensureDay(owner, "2021-03-06");
    await addTasks(owner, day, [{ status: "done" }]);
    const planned = await addMeal(owner, day, 5000, { planned: true });
    expect(await score(day)).toBe(100);

    const eaten = await addMeal(owner, day, 5000);
    expect(await score(day)).toBe(67); // (40 + 0) / 60
    await db.query("update public.meals set deleted_at = now() where id = $1", [eaten]);
    expect(await score(day)).toBe(100);

    await db.query("update public.meals set is_planned = false where id = $1", [planned]);
    expect(await score(day)).toBe(67);
    await db.query("update public.profiles set kcal_target = null where id = $1", [owner.id]);
    expect(await owner.client.rpc("recompute_day_score", { p_day_id: day }).then((r) => r.data)).toBe(100);
    await db.query("update public.profiles set kcal_target = 2000 where id = $1", [owner.id]);
  });

  it("excludes skipped-with-reason tasks only when the owner opts in", async () => {
    const day = await ensureDay(owner, "2021-03-07");
    await addTasks(owner, day, [
      { status: "done" },
      { status: "todo" },
      { status: "skipped", skip_reason: "meeting overran" },
      { status: "skipped" },
    ]);
    expect(await score(day)).toBe(25);

    await setWeights(owner, { ...DEFAULT_WEIGHTS, exclude_skipped_with_reason: true });
    const { data } = await owner.client.rpc("recompute_day_score", { p_day_id: day });
    expect(data).toBe(33); // 1 ÷ 3: the reasoned skip leaves the denominator, the bare skip stays
    expect(await score(day)).toBe(33);
    await setWeights(owner, DEFAULT_WEIGHTS);
  });

  it("uses edited weights and drops zero-weight components", async () => {
    const day = await ensureDay(owner, "2021-03-08");
    await addTasks(owner, day, [{ status: "done" }, { status: "todo" }]);
    await setGym(day, "went");
    await setWeights(owner, { tasks: 50, gym: 0, calories: 25, habits: 25 });
    expect((await owner.client.rpc("recompute_day_score", { p_day_id: day })).data).toBe(50);
    await setWeights(owner, { tasks: 10, gym: 30, calories: 30, habits: 30 });
    expect((await owner.client.rpc("recompute_day_score", { p_day_id: day })).data).toBe(88); // (5 + 30) / 40
    await setWeights(owner, DEFAULT_WEIGHTS);
  });

  it("scores habits as done ÷ active habits and renormalises all four components", async () => {
    const habits = await db.query<{ id: string }>(
      `insert into public.habits (user_id, name, active) values
         ($1, 'Read', true), ($1, 'No sugar', true), ($1, 'Retired', false) returning id`,
      [habitUser.id],
    );
    const [read, , retired] = habits.rows.map((r) => r.id);
    const day = await ensureDay(habitUser, "2021-03-09");
    await db.query("insert into public.habit_logs (user_id, habit_id, day_id, done) values ($1, $2, $3, true)", [
      habitUser.id,
      retired,
      day,
    ]);
    expect(await score(day)).toBe(0); // inactive habit does not count; 0 of 2 active done

    await db.query("insert into public.habit_logs (user_id, habit_id, day_id, done) values ($1, $2, $3, true)", [
      habitUser.id,
      read,
      day,
    ]);
    expect(await score(day)).toBe(50);

    await addTasks(habitUser, day, [{ status: "done" }, { status: "done" }, { status: "todo" }, { status: "todo" }]);
    await setGym(day, "went");
    await addMeal(habitUser, day, 2600);
    // tasks 40 × 0.5 + gym 20 × 1 + calories 20 × 0.5 + habits 20 × 0.5 = 60
    expect(await score(day)).toBe(60);
  });
});

describe("daily_summary", () => {
  it("sums food, burn, tasks, time and habits for the day, ignoring deleted and planned rows", async () => {
    const day = await ensureDay(owner, "2021-04-01");
    await addTasks(owner, day, [{ status: "done" }, { status: "skipped" }, { status: "todo" }]);
    const cat = await db.query<{ id: string }>(
      "select id from public.categories where user_id = $1 and name = 'Work'",
      [owner.id],
    );
    const task = await db.query<{ id: string }>(
      "insert into public.tasks (user_id, day_id, title, category_id, is_unplanned) values ($1, $2, 'deep work', $3, true) returning id",
      [owner.id, day, cat.rows[0]!.id],
    );
    await db.query(
      `insert into public.time_entries (user_id, day_id, task_id, started_at, ended_at) values
         ($1, $2, $3, '2021-04-01 04:00Z', '2021-04-01 05:30Z'),
         ($1, $2, null, '2021-04-01 06:00Z', '2021-04-01 06:20Z')`,
      [owner.id, day, task.rows[0]!.id],
    );
    await addMeal(owner, day, 700);
    await addMeal(owner, day, 900, { planned: true });
    await db.query(
      `insert into public.workouts (user_id, day_id, kcal_estimate, kcal_override) values
         ($1, $2, 300, null), ($1, $2, 300, 450), ($1, $2, 999, null)`,
      [owner.id, day],
    );
    await db.query("update public.workouts set deleted_at = now() where day_id = $1 and kcal_estimate = 999", [day]);
    await setGym(day, "went");

    const { data, error } = await owner.client.from("daily_summary").select("*").eq("day_id", day).single();
    expect(error).toBeNull();
    expect(data).toMatchObject({
      date: "2021-04-01",
      status: "planned",
      kcal_in: 700,
      protein_g: 20,
      kcal_burned: 750,
      net_kcal: -50,
      tasks_planned: 4,
      tasks_unplanned: 1,
      tasks_done: 1,
      tasks_skipped: 1,
      minutes_tracked: 110,
      minutes_by_category: { [cat.rows[0]!.id]: 90, none: 20 },
      gym_status: "went",
      habits_done: 0,
      habits_total: 0,
    });
    expect(data?.score).toBe(await score(day));
  });
});

describe("default categories", () => {
  it("gives every new user the five default categories with distinct colours", async () => {
    const { data } = await owner.client.from("categories").select("name, color, sort_order").order("sort_order");
    expect(data?.map((c) => c.name)).toEqual(["Work", "Health", "Learning", "Personal", "Errands"]);
    expect(new Set(data?.map((c) => c.color)).size).toBe(5);
  });

  it("backfill is idempotent for users who already have categories", async () => {
    await db.query("select private.seed_default_categories($1)", [owner.id]);
    const res = await db.query("select count(*)::int as n from public.categories where user_id = $1", [owner.id]);
    expect(res.rows[0]!.n).toBe(5);
  });

  it("deleting a user cascades through the score triggers without errors", async () => {
    const temp = await makeUser("cascade");
    const day = await ensureDay(temp, "2021-05-01");
    await addTasks(temp, day, [{ status: "done" }]);
    await addMeal(temp, day, 1000);
    await db.query("delete from public.days where id = $1", [day]);
    const kept = await ensureDay(temp, "2021-05-02");
    await addTasks(temp, kept, [{ status: "todo" }]);
    await addMeal(temp, kept, 1000);
    await deleteUsers(temp);
    const res = await db.query("select count(*)::int as n from public.profiles where id = $1", [temp.id]);
    expect(res.rows[0]!.n).toBe(0);
  });
});
