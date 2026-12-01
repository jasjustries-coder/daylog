import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER_EMAIL, localSupabase } from "./local-env";

// Insights (FR-ANL-2..5). Each viewport seeds two weeks of data for the shared test owner in its own
// window far in the past, so other specs (and the other viewports) never see it, then removes it.

const WINDOW_START: Record<string, string> = {
  "iphone-15": "2018-02-05",
  "pixel-7": "2018-05-07",
  ipad: "2018-08-06",
  desktop: "2018-11-05",
};
const DAYS = 14;

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(0);
}

type Seed = {
  admin: SupabaseClient;
  uid: string;
  from: string;
  to: string;
  exercise: string;
  tag: string;
  task: string;
};

async function cleanup(s: Seed) {
  await s.admin.from("days").delete().eq("user_id", s.uid).gte("date", s.from).lte("date", s.to);
  await s.admin.from("exercises").delete().eq("user_id", s.uid).eq("name", s.exercise);
  await s.admin.from("tags").delete().eq("user_id", s.uid).eq("name", s.tag);
}

async function must<T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
}

async function seed(project: string): Promise<Seed> {
  const sb = localSupabase();
  const admin = createClient(sb.apiUrl, sb.secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: list, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  const uid = list.users.find((u) => u.email === E2E_OWNER_EMAIL)!.id;
  const from = WINDOW_START[project] ?? "2017-01-02";
  const s: Seed = {
    admin,
    uid,
    from,
    to: addDays(from, DAYS - 1),
    exercise: `E2E Squat ${project}`,
    tag: `e2e-insights-${project}`,
    task: `E2E skipped ${project}`,
  };
  await cleanup(s);

  const exercise = await must<{ id: string }>(
    admin
      .from("exercises")
      .insert({ user_id: uid, name: s.exercise, muscle_group: "Legs", type: "strength" })
      .select("id")
      .single(),
  );
  const tag = await must<{ id: string }>(
    admin.from("tags").insert({ user_id: uid, name: s.tag }).select("id").single(),
  );

  const dates = Array.from({ length: DAYS }, (_, i) => addDays(from, i));
  const days = await must(
    admin
      .from("days")
      .insert(
        dates.map((date, i) => ({
          user_id: uid,
          date,
          status: "closed",
          mood: i % 2 === 0 ? 4 : 3,
          gym_status: i % 2 === 0 ? "went" : "skipped",
        })),
      )
      .select("id, date")
      .order("date"),
  );
  const dayIds = (days as { id: string; date: string }[]).map((d) => d.id);

  await must(
    admin.from("tasks").insert(
      dayIds.flatMap((day_id, i) => [
        { user_id: uid, day_id, title: "E2E write", status: "done" },
        {
          user_id: uid,
          day_id,
          title: s.task,
          status: i % 3 === 0 ? "skipped" : "done",
          skip_reason: i % 3 === 0 ? "Too tired" : null,
        },
      ]),
    ),
  );
  await must(
    admin
      .from("day_metrics")
      .insert(
        dayIds.map((day_id, i) => ({ user_id: uid, day_id, weight_kg: 72 + (i % 4) * 0.3, sleep_hours: 6 + (i % 3) })),
      ),
  );
  const meals = await must(
    admin
      .from("meals")
      .insert(dayIds.map((day_id) => ({ user_id: uid, day_id, type: "lunch" })))
      .select("id"),
  );
  await must(
    admin.from("meal_items").insert(
      (meals as { id: string }[]).map((m, i) => ({
        user_id: uid,
        meal_id: m.id,
        name: "E2E thali",
        kcal: 1800 + i * 20,
        protein_g: 90 + i,
      })),
    ),
  );
  const gymDays = dayIds.filter((_, i) => i % 2 === 0);
  const workouts = await must(
    admin
      .from("workouts")
      .insert(gymDays.map((day_id) => ({ user_id: uid, day_id, type: "strength", kcal_override: 300 })))
      .select("id, day_id"),
  );
  const order = new Map(gymDays.map((id, i) => [id, i]));
  await must(
    admin.from("workout_sets").insert(
      (workouts as { id: string; day_id: string }[]).map((w) => ({
        user_id: uid,
        workout_id: w.id,
        exercise_id: (exercise as { id: string }).id,
        set_no: 1,
        reps: 5,
        weight_kg: 60 + (order.get(w.day_id) ?? 0) * 5,
      })),
    ),
  );
  await must(
    admin
      .from("taggings")
      .insert(
        dayIds
          .slice(0, 7)
          .map((entity_id) => ({ user_id: uid, tag_id: (tag as { id: string }).id, entity_type: "day", entity_id })),
      ),
  );
  return s;
}

test("Insights: charts, what works, PRs and skips for a custom range", async ({ page }, info) => {
  const s = await seed(info.project.name);
  try {
    await checkSeededRange(page, s);
  } finally {
    await cleanup(s);
  }
});

async function checkSeededRange(page: Page, s: Seed) {
  await page.goto(`/insights?range=custom&from=${s.from}&to=${s.to}`);
  await expect(page.getByRole("heading", { level: 1, name: "Insights" })).toBeVisible();
  await expect(page.getByTestId("range-label")).toContainText("14 logged days");

  for (const title of [
    "Day score",
    "Task completion",
    "Hours tracked by category",
    "Gym days per week",
    "Volume per muscle group",
    "Calories in vs out",
    "Protein vs target",
    "Weight trend",
    "Sleep vs next-day mood",
  ]) {
    await expect(page.getByRole("region", { name: title, exact: true })).toBeVisible();
  }
  // Charts render as SVG once the lazily loaded chart bundle arrives.
  await expect(page.locator('[data-chart-card="score"] svg.recharts-surface').first()).toBeVisible();
  await expect(page.getByRole("region", { name: "Gym days per week" })).toContainText("7 gym days");

  const works = page.getByRole("region", { name: "What works" });
  await expect(works).toContainText("Correlation, not cause.");
  await expect(works.locator('[data-factor="gym"]')).toContainText("7 days with · 7 without");
  await expect(works).toContainText(`#${s.tag}`);

  const prs = page.getByRole("region", { name: "Personal records" });
  await expect(prs).toContainText(s.exercise);
  await expect(prs).toContainText("90 kg × 5");

  const skips = page.getByRole("region", { name: "Most skipped" });
  await expect(skips).toContainText(s.task);
  await expect(skips).toContainText("Too tired");
  await expectNoHorizontalScroll(page);

  // Custom form keeps the range in the URL.
  const custom = page.getByRole("button", { name: "Custom" });
  await expect(custom).toHaveAttribute("aria-expanded", "true");
  await page.getByLabel("From").fill(addDays(s.from, 7));
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page).toHaveURL(new RegExp(`from=${addDays(s.from, 7)}&to=${s.to}`));
  await expect(page.getByTestId("range-label")).toContainText("7 logged days");
}

test("Insights: presets and the empty state", async ({ page }) => {
  await page.goto("/insights?range=custom&from=2001-01-01&to=2001-01-07");
  await expect(page.getByText("Log a few days to see trends")).toBeVisible();
  await expectNoHorizontalScroll(page);

  await page.locator('a[href="/insights?range=7d"]').click();
  await expect(page).toHaveURL(/range=7d$/);
  await expect(page.locator('a[href="/insights?range=7d"]')).toHaveAttribute("aria-current", "page");
  await page.locator('a[href="/insights?range=1y"]').click();
  await expect(page).toHaveURL(/range=1y$/);
  await expect(page.getByTestId("range-label")).toBeVisible();
  await expectNoHorizontalScroll(page);
});
