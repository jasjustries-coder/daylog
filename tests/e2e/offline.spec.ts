import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { todayFor } from "../../lib/day";
import { E2E_OWNER_EMAIL, localSupabase } from "./local-env";

/**
 * Offline write queue (PRD §6 "Offline", FR-MOB-7): with the network off, mark a task done, add water, check a
 * habit and log a set; the changes stay visible as pending (also after an offline reload from the service worker's
 * cache), one badge counts them, and going online replays each exactly once. Other specs and viewports share the
 * test owner's day, so this test seeds its own uniquely named task, habit, exercise and workout.
 */

const sb = localSupabase();
const admin = createClient(sb.apiUrl, sb.secretKey, { auth: { persistSession: false, autoRefreshToken: false } });

type Seed = {
  tag: string;
  task: string;
  taskId: string;
  habit: string;
  habitId: string;
  exercise: string;
  workoutId: string;
  dayId: string;
};

async function seed(project: string): Promise<Seed> {
  const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const owner = users.users.find((u) => u.email === E2E_OWNER_EMAIL);
  if (!owner) throw new Error("test owner missing");
  const { data: profile, error: pe } = await admin
    .from("profiles")
    .select("timezone, day_start_hour")
    .eq("id", owner.id)
    .single();
  if (pe || !profile) throw pe ?? new Error("profile missing");
  const { data: day, error: de } = await admin.rpc("ensure_day_for", {
    p_user_id: owner.id,
    p_date: todayFor(profile),
  });
  if (de || !day) throw de ?? new Error("day missing");

  const tag = `${project}-${Date.now()}`;
  const insert = async (table: string, row: Record<string, unknown>) => {
    const { data, error } = await admin
      .from(table)
      .insert({ user_id: owner.id, ...row })
      .select("id")
      .single();
    if (error || !data) throw error ?? new Error(`${table} insert failed`);
    return (data as { id: string }).id;
  };
  const task = `Offline task ${tag}`;
  const habit = `Offline habit ${tag}`;
  const exercise = `Offline press ${tag}`;
  const taskId = await insert("tasks", { day_id: day.id, title: task, is_unplanned: true });
  const habitId = await insert("habits", { name: habit });
  const exerciseId = await insert("exercises", { name: exercise, type: "strength" });
  const workoutId = await insert("workouts", {
    day_id: day.id,
    type: "strength",
    started_at: new Date().toISOString(),
  });
  await insert("workout_sets", { workout_id: workoutId, exercise_id: exerciseId, set_no: 1, reps: 8, weight_kg: 40 });
  return { tag, task, taskId, habit, habitId, exercise, workoutId, dayId: day.id };
}

/** Waits until the service worker controls the page and has cached `path` and every asset it references. */
async function waitForCached(page: Page, path: string) {
  await page.waitForFunction(
    async (p) => {
      if (!navigator.serviceWorker?.controller) return false;
      const cached = await caches.match(p, { ignoreSearch: true });
      if (!cached) return false;
      const assets = new Set((await cached.text()).match(/\/_next\/static\/[^"'\s\\)]+/g) ?? []);
      for (const e of performance.getEntriesByType("resource")) {
        if (e.name.startsWith(`${location.origin}/_next/static/`)) assets.add(e.name);
      }
      for (const a of assets) if (!(await caches.match(new URL(a, location.origin).href))) return false;
      return true;
    },
    path,
    { timeout: 20_000 },
  );
}

let seeded: Seed | null = null;

const badge = (page: Page) => page.getByTestId("pending-changes");

test("logging offline queues, shows pending, and syncs once when back online", async ({ page, context }, info) => {
  test.setTimeout(120_000);
  const s = await seed(info.project.name);
  seeded = s;

  // Online first: open the workout and Today so the service worker caches both pages and the app's assets.
  await page.goto(`/workout/${s.workoutId}`);
  const card = page.getByRole("region", { name: s.exercise, exact: true });
  await expect(card.getByTestId("set-summary")).toHaveCount(1);
  await waitForCached(page, `/workout/${s.workoutId}`);
  await page.goto("/");
  const doneButton = page.getByRole("button", { name: `Mark ${s.task} as done` });
  await expect(doneButton).toBeVisible();
  await waitForCached(page, "/");
  const habitChip = page.getByRole("button", { name: s.habit });
  await expect(habitChip).toHaveAttribute("aria-pressed", "false");
  const waterBefore = Number(await page.getByTestId("water-ml").textContent());

  // Offline: three logging taps on Today.
  await context.setOffline(true);
  await doneButton.click();
  await expect(page.getByRole("button", { name: `Mark ${s.task} as not done` })).toBeVisible();
  await page.getByRole("button", { name: "Add 250 ml water" }).click();
  await habitChip.click();
  await expect(badge(page)).toContainText("3 changes waiting");
  await expect(page.getByTestId("water-ml")).toHaveText(String(waterBefore + 250));
  await expect(habitChip).toHaveAttribute("aria-pressed", "true");

  // Still offline: the page reloads from the cache and the queued changes still show as pending.
  await page.reload();
  await expect(page.getByRole("button", { name: `Mark ${s.task} as not done` })).toBeVisible();
  await expect(page.getByTestId("waiting-to-sync").first()).toBeVisible();
  await expect(page.getByRole("button", { name: s.habit })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("water-ml")).toHaveText(String(waterBefore + 250));
  await expect(badge(page)).toContainText("3 changes waiting");

  // Still offline: log a set on the cached workout page.
  await page.goto(`/workout/${s.workoutId}`);
  const offlineCard = page.getByRole("region", { name: s.exercise, exact: true });
  await offlineCard.getByRole("button", { name: "Add set" }).click();
  await expect(offlineCard.getByTestId("set-summary")).toHaveCount(2);
  await expect(offlineCard.getByTestId("waiting-to-sync")).toHaveCount(1);
  await expect(badge(page)).toContainText("4 changes waiting");

  // Back online: everything syncs and the badge goes away.
  await context.setOffline(false);
  await expect(badge(page)).toBeHidden({ timeout: 30_000 });

  // Persisted exactly once.
  await page.reload();
  const reloaded = page.getByRole("region", { name: s.exercise, exact: true });
  await expect(reloaded.getByTestId("set-summary")).toHaveCount(2);
  await expect(reloaded.getByTestId("waiting-to-sync")).toHaveCount(0);
  await page.goto("/");
  await expect(page.getByRole("button", { name: `Mark ${s.task} as not done` })).toBeVisible();
  await expect(page.getByRole("button", { name: s.habit })).toHaveAttribute("aria-pressed", "true");
  expect(Number(await page.getByTestId("water-ml").textContent())).toBeGreaterThanOrEqual(waterBefore + 250);

  const [sets, task, logs] = await Promise.all([
    admin.from("workout_sets").select("set_no").eq("workout_id", s.workoutId).is("deleted_at", null),
    admin.from("tasks").select("status, completed_at").eq("id", s.taskId).single(),
    admin.from("habit_logs").select("done").eq("habit_id", s.habitId).eq("day_id", s.dayId),
  ]);
  expect(sets.data?.map((r) => r.set_no).sort()).toEqual([1, 2]);
  expect(task.data?.status).toBe("done");
  expect(task.data?.completed_at).not.toBeNull();
  expect(logs.data).toEqual([{ done: true }]);
});

// Soft-delete the seeded habit and exercise (pass or fail) so the owner's habit chips and library stay short.
test.afterEach(async () => {
  if (!seeded) return;
  const now = new Date().toISOString();
  await admin.from("habits").update({ deleted_at: now }).eq("id", seeded.habitId);
  await admin.from("exercises").update({ deleted_at: now }).eq("name", seeded.exercise);
  seeded = null;
});
