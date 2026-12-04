import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anon, DB_URL, deleteUsers, makeUser, type TestUser } from "./local";

// get_insights (FR-ANL-2..5) against the real local database: aggregates, factors, PRs and isolation.
const db = new Client({ connectionString: DB_URL });
let owner: TestUser;
let other: TestUser;

type Insights = {
  days: { date: string; logged: boolean; score: number | null; mood: number | null; kcal_in: number | null }[];
  factors: { key: string; with_days: number; without_days: number; mood_with: number; mood_without: number }[];
  prs: { date: string; exercise: string; weight_kg: number; reps: number; e1rm_kg: number; weight_pr: boolean }[];
  volume: { week: string; muscle_group: string; volume: number }[];
  gym_weeks: { week: string; gym_days: number }[];
  categories: { name: string; minutes: number }[];
  skipped_tasks: { title: string; count: number }[];
  skip_reasons: { reason: string; count: number }[];
  targets: { kcal: number | null; protein_g: number | null };
};

const FROM = "2025-03-03"; // a Monday
const TO = "2025-03-14";

beforeAll(async () => {
  await db.connect();
  owner = await makeUser("insights");
  other = await makeUser("insights-other");
  const uid = owner.id;
  await db.query("update public.profiles set kcal_target = 2000, protein_target_g = 100 where id = $1", [uid]);

  const ex = await db.query<{ id: string }>(
    "insert into public.exercises (user_id, name, muscle_group) values ($1, 'Squat', 'Legs') returning id",
    [uid],
  );
  const tag = await db.query<{ id: string }>(
    "insert into public.tags (user_id, name) values ($1, 'deep-work') returning id",
    [uid],
  );
  const cat = await db.query<{ id: string }>(
    "insert into public.categories (user_id, name, color) values ($1, 'Focus', '#000000') returning id",
    [uid],
  );

  // 12 days: even days are gym days with mood 4, odd days rest-less non-gym days with mood 2.
  for (let i = 0; i < 12; i++) {
    const date = new Date(Date.UTC(2025, 2, 3 + i)).toISOString().slice(0, 10);
    const gym = i % 2 === 0;
    const day = await db.query<{ id: string }>(
      "insert into public.days (user_id, date, mood, gym_status) values ($1, $2, $3, $4) returning id",
      [uid, date, gym ? 4 : 2, gym ? "went" : "skipped"],
    );
    const dayId = day.rows[0]!.id;
    const task = await db.query<{ id: string }>(
      "insert into public.tasks (user_id, day_id, title, status, skip_reason, category_id) values ($1, $2, $3, $4, $5, $6) returning id",
      [uid, dayId, i < 3 ? "Read" : "Write", i < 3 ? "skipped" : "done", i < 3 ? "tired" : null, cat.rows[0]!.id],
    );
    await db.query(
      "insert into public.time_entries (user_id, day_id, task_id, started_at, ended_at) values ($1, $2, $3, $4::timestamptz, $4::timestamptz + interval '30 minutes')",
      [uid, dayId, task.rows[0]!.id, `${date}T05:00:00Z`],
    );
    if (gym) {
      const w = await db.query<{ id: string }>(
        "insert into public.workouts (user_id, day_id, type) values ($1, $2, 'strength') returning id",
        [uid, dayId],
      );
      await db.query(
        "insert into public.workout_sets (user_id, workout_id, exercise_id, set_no, reps, weight_kg) values ($1, $2, $3, 1, 5, $4)",
        [uid, w.rows[0]!.id, ex.rows[0]!.id, 60 + i * 2.5],
      );
    }
    if (i < 6) {
      await db.query(
        "insert into public.taggings (user_id, tag_id, entity_type, entity_id) values ($1, $2, 'day', $3)",
        [uid, tag.rows[0]!.id, dayId],
      );
    }
    const meal = await db.query<{ id: string }>(
      "insert into public.meals (user_id, day_id, type) values ($1, $2, 'lunch') returning id",
      [uid, dayId],
    );
    await db.query(
      "insert into public.meal_items (user_id, meal_id, name, kcal, protein_g) values ($1, $2, 'food', 1900, $3)",
      [uid, meal.rows[0]!.id, gym ? 120 : 80],
    );
  }
});

afterAll(async () => {
  await deleteUsers(owner, other);
  await db.end();
});

async function insights(user: TestUser, uid = user.id): Promise<Insights> {
  const { data, error } = await user.client.rpc("get_insights", { p_user_id: uid, p_from: FROM, p_to: TO });
  expect(error).toBeNull();
  return data as unknown as Insights;
}

describe("get_insights", () => {
  it("returns one entry per date with daily numbers", async () => {
    const r = await insights(owner);
    expect(r.days).toHaveLength(12);
    expect(r.days.every((d) => d.logged)).toBe(true);
    expect(r.days[0]).toMatchObject({ date: FROM, mood: 4, kcal_in: 1900 });
    expect(r.targets).toEqual({ kcal: 2000, protein_g: 100 });
  });

  it("compares factors with and without, with sample sizes", async () => {
    const r = await insights(owner);
    const gym = r.factors.find((f) => f.key === "gym")!;
    expect(gym).toMatchObject({ with_days: 6, without_days: 6 });
    expect(Number(gym.mood_with)).toBe(4);
    expect(Number(gym.mood_without)).toBe(2);
    const protein = r.factors.find((f) => f.key === "protein_target")!;
    expect(protein).toMatchObject({ with_days: 6, without_days: 6 });
    const tag = r.factors.find((f) => f.key.startsWith("tag:"))!;
    expect(tag).toMatchObject({ with_days: 6, without_days: 6 });
    // No sleep was logged, so there is no sleep factor at all.
    expect(r.factors.find((f) => f.key === "sleep_7h")).toBeUndefined();
  });

  it("finds PRs after the first session, with Epley 1RM", async () => {
    const r = await insights(owner);
    expect(r.prs).toHaveLength(5);
    const latest = r.prs[0]!;
    expect(latest).toMatchObject({ date: "2025-03-13", exercise: "Squat", reps: 5, weight_pr: true });
    expect(Number(latest.weight_kg)).toBe(85);
    expect(Number(latest.e1rm_kg)).toBeCloseTo(85 * (1 + 5 / 30), 1);
  });

  it("aggregates volume, gym weeks, hours and skips", async () => {
    const r = await insights(owner);
    // Week of 3 Mar: sets on 3, 5, 7, 9 Mar → (60 + 65 + 70 + 75) × 5.
    expect(r.volume).toContainEqual({ week: "2025-03-03", muscle_group: "Legs", volume: 1350 });
    expect(r.gym_weeks).toEqual([
      { week: "2025-03-03", gym_days: 4 },
      { week: "2025-03-10", gym_days: 2 },
    ]);
    expect(r.categories).toEqual([expect.objectContaining({ name: "Focus", minutes: 360 })]);
    expect(r.skipped_tasks).toEqual([{ title: "Read", count: 3 }]);
    expect(r.skip_reasons).toEqual([{ reason: "tired", count: 3 }]);
  });

  it("treats a day without gym status or workout as a non-gym day", async () => {
    await db.query("insert into public.days (user_id, date, mood) values ($1, '2025-03-20', 3)", [owner.id]);
    const { data, error } = await owner.client.rpc("get_insights", {
      p_user_id: owner.id,
      p_from: "2025-03-20",
      p_to: "2025-03-20",
    });
    expect(error).toBeNull();
    const r = data as unknown as Insights & { days: { gym_went: boolean }[] };
    expect(r.days[0]!.gym_went).toBe(false);
    expect(r.factors.find((f) => f.key === "gym")).toMatchObject({ with_days: 0, without_days: 1 });
  });

  it("returns nothing of the owner's to another user", async () => {
    const r = await insights(other, owner.id);
    expect(r.days.every((d) => !d.logged)).toBe(true);
    expect(r.factors).toEqual([]);
    expect(r.prs).toEqual([]);
    expect(r.targets).toEqual({ kcal: null, protein_g: null });
  });

  it("is not callable by anon", async () => {
    const { error } = await anon.rpc("get_insights", { p_user_id: owner.id, p_from: FROM, p_to: TO });
    expect(error).not.toBeNull();
  });
});
