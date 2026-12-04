import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays, todayFor } from "@/lib/day";
import { API_URL, DB_URL, deleteUsers, makeUser, PUBLISHABLE, SECRET, type TestUser } from "./local";

// Plan fixes against the local stack: a day that has not happened yet scores null (FR-ANL-1), and starting a
// planned workout or a template twice never creates two workouts (FR-PLAN-3, FR-GYM-5).
vi.mock("server-only", () => ({}));
process.env.NEXT_PUBLIC_SUPABASE_URL = API_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = PUBLISHABLE;
process.env.SUPABASE_SERVICE_ROLE_KEY = SECRET;

const planning = await import("@/lib/services/planning");
const workouts = await import("@/lib/services/workouts");

const db = new Client({ connectionString: DB_URL });
let owner: TestUser;
let today: string;

async function dayId(date: string): Promise<string> {
  const { data, error } = await owner.client.rpc("ensure_day", { p_date: date });
  if (error || !data) throw error ?? new Error("ensure_day returned nothing");
  return data.id;
}

async function score(id: string): Promise<number | null> {
  const res = await db.query<{ score: number | null }>("select score from public.days where id = $1", [id]);
  return res.rows[0]!.score;
}

async function addTasks(id: string, statuses: string[]) {
  for (const status of statuses) {
    await db.query("insert into public.tasks (user_id, day_id, title, status) values ($1, $2, 'task', $3)", [
      owner.id,
      id,
      status,
    ]);
  }
}

beforeAll(async () => {
  await db.connect();
  owner = await makeUser("plan-fixes");
  await db.query("insert into public.habits (user_id, name) values ($1, 'Read'), ($1, 'Walk'), ($1, 'Stretch')", [
    owner.id,
  ]);
  const profile = await db.query<{ timezone: string; day_start_hour: number }>(
    "select timezone, day_start_hour from public.profiles where id = $1",
    [owner.id],
  );
  today = todayFor(profile.rows[0]!);
});

afterAll(async () => {
  await deleteUsers(owner);
  await db.end();
});

describe("score of days that have not happened yet", () => {
  it("is null for tomorrow, even with planned tasks and habits", async () => {
    const tomorrow = await dayId(addDays(today, 1));
    await addTasks(tomorrow, ["todo", "todo", "todo"]);
    expect(await score(tomorrow)).toBeNull();
    // Whatever is logged ahead of time, a future day has no score yet.
    await addTasks(tomorrow, ["done"]);
    expect(await score(tomorrow)).toBeNull();
  });

  it("is null for a planned day with no activity, and scores once something happens", async () => {
    const past = await dayId(addDays(today, -40));
    await addTasks(past, ["todo", "todo", "todo"]);
    expect(await score(past)).toBeNull();
    await db.query(
      "update public.tasks set status = 'done' where id = (select id from public.tasks where day_id = $1 limit 1)",
      [past],
    );
    // 1 of 3 tasks done (weight 40) and 0 of 3 habits (weight 20): 40 / 3 / 60 = 22.2.
    expect(await score(past)).toBe(22);
  });

  it("scores today once it is in progress, including 0 of 3", async () => {
    const id = await dayId(today);
    await addTasks(id, ["todo", "todo", "todo"]);
    expect(await score(id)).toBeNull();
    await db.query("update public.days set status = 'in_progress' where id = $1", [id]);
    expect(await score(id)).toBe(0);
  });

  it("keeps scoring closed days as before", async () => {
    const id = await dayId(addDays(today, -41));
    await db.query("update public.days set status = 'closed', closed_at = now() where id = $1", [id]);
    await addTasks(id, ["todo", "todo"]);
    expect(await score(id)).toBe(0);
    await addTasks(id, ["done", "done"]);
    // 2 of 4 tasks (40 × 0.5) and 0 of 3 habits (20 × 0): 20 / 60 = 33.
    expect(await score(id)).toBe(33);
  });
});

describe("starting a workout twice", () => {
  const ctx = () => ({ db: owner.client, userId: owner.id });

  async function workoutCount(templateId: string): Promise<number> {
    const res = await db.query<{ n: number }>(
      "select count(*)::int as n from public.workouts where template_id = $1 and deleted_at is null",
      [templateId],
    );
    return res.rows[0]!.n;
  }

  async function template(name: string): Promise<string> {
    const res = await db.query<{ id: string }>(
      "insert into public.workout_templates (user_id, name) values ($1, $2) returning id",
      [owner.id, name],
    );
    return res.rows[0]!.id;
  }

  it("converts a planned workout once; repeat and concurrent calls return the same workout", async () => {
    const id = await dayId(today);
    const tpl = await template("Push day");
    const planned = await db.query<{ id: string }>(
      "insert into public.workouts (user_id, day_id, template_id, is_planned) values ($1, $2, $3, true) returning id",
      [owner.id, id, tpl],
    );
    const plannedId = planned.rows[0]!.id;

    const [a, b] = await Promise.all([
      planning.startPlannedWorkout(ctx(), plannedId),
      planning.startPlannedWorkout(ctx(), plannedId),
    ]);
    const again = await planning.startPlannedWorkout(ctx(), plannedId);
    for (const r of [a, b, again]) expect(r).toEqual({ ok: true, data: { id: plannedId } });
    expect(await workoutCount(tpl)).toBe(1);
    const row = await db.query<{ is_planned: boolean; started_at: string | null }>(
      "select is_planned, started_at from public.workouts where id = $1",
      [plannedId],
    );
    expect(row.rows[0]).toMatchObject({ is_planned: false });
    expect(row.rows[0]!.started_at).not.toBeNull();

    // Starting the same template while that workout is in progress opens it instead of a duplicate.
    const fromTemplate = await workouts.startWorkout(ctx(), { type: "strength", template_id: tpl });
    expect(fromTemplate).toEqual({ ok: true, data: { id: plannedId } });
    expect(await workoutCount(tpl)).toBe(1);

    // Once finished, the template starts a new workout.
    await db.query("update public.workouts set ended_at = now() where id = $1", [plannedId]);
    const next = await workouts.startWorkout(ctx(), { type: "strength", template_id: tpl });
    expect(next.ok && next.data.id).not.toBe(plannedId);
    expect(await workoutCount(tpl)).toBe(2);
  });

  it("still refuses a workout that is not on today's plan", async () => {
    const tomorrow = await dayId(addDays(today, 1));
    const planned = await db.query<{ id: string }>(
      "insert into public.workouts (user_id, day_id, is_planned) values ($1, $2, true) returning id",
      [owner.id, tomorrow],
    );
    const result = await planning.startPlannedWorkout(ctx(), planned.rows[0]!.id);
    expect(result.ok).toBe(false);
  });
});
