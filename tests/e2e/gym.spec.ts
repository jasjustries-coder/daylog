import { createClient } from "@supabase/supabase-js";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_OWNER_EMAIL, localSupabase } from "./local-env";
import { nextServerAction } from "./server-actions";

/**
 * Gym attendance and workout logging (FR-GYM-1/2/3/4/8). Other specs and viewports write to the same test
 * owner's day concurrently, so every check relies on uniquely named data, toasts or this test's own workout.
 */

test.beforeAll(async () => {
  // The kcal estimate needs a body weight; give the test owner one if the profile has none.
  const sb = localSupabase();
  const admin = createClient(sb.apiUrl, sb.secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const owner = data.users.find((u) => u.email === E2E_OWNER_EMAIL);
  if (!owner) throw new Error("test owner missing");
  await admin.from("profiles").update({ weight_kg: 70 }).eq("id", owner.id).is("weight_kg", null);
});

const gymCard = (page: Page) => page.getByRole("region", { name: "Gym" });
const uuidUrl = /\/workout\/[0-9a-f-]{36}$/;

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(0);
}

/** Clicks something that runs a server action and waits until the action's response has fully arrived. */
async function clickAndSettle(page: Page, target: Locator) {
  const settled = nextServerAction(page);
  await target.click();
  await settled;
}

/** Every set row's edit button is enabled only once that set is saved (optimistic rows stay disabled). */
async function expectSetsSaved(card: Locator, count: number) {
  for (let n = 1; n <= count; n++) {
    await expect(card.getByRole("button", { name: new RegExp(`^Edit set ${n}:`) })).toBeEnabled();
  }
}

/** Clears the status first when this page already shows it as active (tapping the active one clears it). */
async function clearIfActive(page: Page, label: string) {
  const button = gymCard(page).getByRole("button", { name: label, exact: true });
  if ((await button.getAttribute("aria-pressed")) === "true") {
    await button.click();
    await expect(page.getByText("Gym status cleared").first()).toBeVisible();
  }
  return button;
}

async function addNewExercise(page: Page, name: string, muscle?: string) {
  await page.getByRole("button", { name: "Add exercise" }).click();
  const picker = page.getByRole("dialog", { name: "Add exercise" });
  await picker.getByLabel("Search exercises").fill(name);
  await picker.getByRole("button", { name: /^New exercise/ }).click();
  await expect(picker.getByLabel("Name", { exact: true })).toHaveValue(name);
  if (muscle) await picker.getByLabel("Muscle group (optional)").fill(muscle);
  await picker.getByRole("button", { name: "Save exercise" }).click();
  await expect(picker).toBeHidden();
  const card = page.getByRole("region", { name, exact: true });
  await expect(card).toBeVisible();
  return card;
}

test("gym status: went and rest day, one tap each", async ({ page }) => {
  await page.goto("/");
  await expect(gymCard(page)).toBeVisible();
  await expectNoHorizontalScroll(page);

  const rest = await clearIfActive(page, "Rest day");
  await rest.click();
  await expect(rest).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Marked as rest day").first()).toBeVisible();

  const went = await clearIfActive(page, "Went");
  await went.click();
  await expect(went).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Marked as went").first()).toBeVisible();
});

test("gym status: skipped asks for a reason", async ({ page }, info) => {
  const reason = `E2E reason ${info.project.name} ${Date.now()}`;
  await page.goto("/");
  const skipped = await clearIfActive(page, "Skipped");
  await skipped.click();
  const sheet = page.getByRole("dialog", { name: "Why skip today?" });
  await expect(sheet).toBeVisible();
  // A reason is required.
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByRole("alert")).toHaveText("Add a reason");
  await sheet.getByLabel("Reason").fill(reason);
  await expectNoHorizontalScroll(page);
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText("Marked as skipped").first()).toBeVisible();
});

test("strength workout: new exercise inline, 3 sets with prefill, finish with RPE and kcal estimate", async ({
  page,
}, info) => {
  test.slow(); // two workouts, a reload and two Today renders
  const name = `E2E Bench ${info.project.name} ${Date.now()}`;
  await page.goto("/");
  await gymCard(page).getByRole("button", { name: "Start workout" }).click();
  await page.getByRole("dialog", { name: "Start workout" }).getByRole("button", { name: "Strength" }).click();
  await page.waitForURL(uuidUrl);
  await expect(page.getByRole("heading", { level: 1, name: "Strength workout" })).toBeVisible();
  const workoutUrl = page.url();

  const card = await addNewExercise(page, name, "Chest");
  const reps = card.getByLabel("Reps", { exact: true });
  const weight = card.getByLabel("Weight (kg)", { exact: true });
  const rows = card.getByTestId("set-summary");
  await expect(reps).toHaveValue("10");

  // Set 1: typed weight.
  await weight.fill("60");
  await card.getByRole("button", { name: "Add set" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0)).toHaveText("10 × 60 kg");

  // Set 2: pre-filled from set 1.
  await expect(reps).toHaveValue("10");
  await expect(weight).toHaveValue("60");
  await card.getByRole("button", { name: "Add set" }).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toHaveText("10 × 60 kg");

  // Set 3: steppers (+2.5 kg, -1 rep).
  await card.getByRole("button", { name: "More weight" }).click();
  await card.getByRole("button", { name: "Fewer reps" }).click();
  await expect(weight).toHaveValue("62.5");
  await expect(reps).toHaveValue("9");
  await card.getByRole("button", { name: "Add set" }).click();
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(2)).toHaveText("9 × 62.5 kg");
  await expectNoHorizontalScroll(page);
  // Optimistic sets keep their edit button disabled until the server has saved them; wait for all three.
  await expectSetsSaved(card, 3);

  // Saved: still there after a reload.
  await page.reload();
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(2)).toHaveText("9 × 62.5 kg");

  // Finish: move the start back an hour so the estimate is meaningful, session RPE 8.
  await page.getByRole("button", { name: "Finish workout" }).click();
  const finish = page.getByRole("dialog", { name: "Finish workout" });
  const start = finish.getByLabel("Start", { exact: true });
  const value = await start.inputValue();
  const earlier = new Date(new Date(`${value}:00Z`).getTime() - 60 * 60_000).toISOString().slice(0, 16);
  await start.fill(earlier);
  await finish.getByRole("button", { name: "RPE 8", exact: true }).click();
  await expectNoHorizontalScroll(page);
  await finish.getByRole("button", { name: "Finish workout" }).click();
  await expect(finish).toBeHidden();
  await expect(page.getByText("Workout finished").first()).toBeVisible();

  const summary = page.getByRole("region", { name: "Workout summary" });
  await expect(summary).toBeVisible();
  await expect(summary.getByTestId("kcal-estimate")).toHaveText(/^~\d+ kcal burned \(estimate\)$/);
  await expect(summary).toContainText(/6[012] min/);
  await expect(page.getByText("Finished", { exact: true })).toBeVisible();

  // Today lists it with duration and the labelled estimate.
  await page.goto("/");
  const row = gymCard(page).locator(`a[href="${new URL(workoutUrl).pathname}"]`);
  await expect(row).toContainText("(estimate)");
  await expect(row).toContainText(/6[012] min/);

  // The next workout with this exercise pre-fills from the last time it was logged.
  await gymCard(page).getByRole("button", { name: "Start workout" }).click();
  await page.getByRole("dialog", { name: "Start workout" }).getByRole("button", { name: "Strength" }).click();
  await page.waitForURL(uuidUrl);
  await page.getByRole("button", { name: "Add exercise" }).click();
  const picker = page.getByRole("dialog", { name: "Add exercise" });
  await picker.getByLabel("Search exercises").fill(name);
  await picker.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  const again = page.getByRole("region", { name, exact: true });
  await expect(again.getByLabel("Reps", { exact: true })).toHaveValue("9");
  await expect(again.getByLabel("Weight (kg)", { exact: true })).toHaveValue("62.5");
  await page.getByRole("button", { name: "Delete workout" }).click();
  await page.waitForURL((url) => url.pathname === "/");
});

test("cardio workout from quick add: time, distance, heart rate; delete set with undo; delete workout", async ({
  page,
}, info) => {
  const name = `E2E Run ${info.project.name} ${Date.now()}`;
  await page.goto("/");
  await page.getByRole("button", { name: "Quick add" }).click();
  await page.getByRole("dialog", { name: "Quick add" }).locator('[data-quick-add="workout"]').click();
  await page.waitForURL("**/workout/new");
  await page.getByRole("button", { name: "Cardio" }).click();
  await page.waitForURL(uuidUrl);
  await expect(page.getByRole("heading", { level: 1, name: "Cardio workout" })).toBeVisible();

  const card = await addNewExercise(page, name);
  await card.getByLabel("Min", { exact: true }).fill("25");
  await card.getByLabel("Sec", { exact: true }).fill("0");
  await card.getByLabel("Km", { exact: true }).fill("5");
  await card.getByLabel("Avg HR", { exact: true }).fill("140");
  await card.getByRole("button", { name: "Add set" }).click();
  const rows = card.getByTestId("set-summary");
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0)).toHaveText("25:00 · 5 km · 140 bpm");
  await expectNoHorizontalScroll(page);

  // Edit sheet → delete → undo.
  await card.getByRole("button", { name: /^Edit set 1/ }).click();
  const edit = page.getByRole("dialog", { name: `${name} · set 1` });
  await edit.getByRole("button", { name: "Delete set" }).click();
  await expect(rows).toHaveCount(0);
  await clickAndSettle(page, page.getByRole("button", { name: "Undo" }));
  await expect(rows).toHaveCount(1);
  await page.reload();
  await expect(rows).toHaveCount(1);

  // Delete the workout: back on Today with an undo toast.
  await page.getByRole("button", { name: "Delete workout" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await expect(page.getByText("Workout deleted").first()).toBeVisible();
});
