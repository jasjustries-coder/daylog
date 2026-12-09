import { mkdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { addDays, todayFor } from "../../lib/day";
import { WEEKDAYS, weekdayOf } from "../../lib/recurrence";
import { E2E_OWNER_EMAIL, localSupabase } from "./local-env";
import { nextServerAction } from "./server-actions";

/**
 * Planning (FR-PLAN-3/4/5/6, FR-TASK-5). Every viewport and other specs share one test owner, one today and
 * one tomorrow, so data is uniquely named and tests that change day-wide state (tomorrow's workout plan, the
 * one running timer, meal totals) take the same cross-worker lock as the daily-loop spec.
 */

async function withDayLock<T>(fn: () => Promise<T>): Promise<T> {
  const root = join(tmpdir(), "daylog-e2e-locks");
  mkdirSync(root, { recursive: true });
  const dir = join(root, "day-state");
  const deadline = Date.now() + 200_000;
  for (;;) {
    try {
      mkdirSync(dir);
      break;
    } catch {
      try {
        if (Date.now() - statSync(dir).mtimeMs > 120_000) rmSync(dir, { recursive: true, force: true });
      } catch {}
      if (Date.now() > deadline) throw new Error("Timed out waiting for the day-state lock");
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  try {
    return await fn();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test.describe.configure({ timeout: 240_000 });

function admin() {
  const sb = localSupabase();
  return createClient(sb.apiUrl, sb.secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function owner() {
  const db = admin();
  const { data } = await db.auth.admin.listUsers({ perPage: 1000 });
  const user = data.users.find((u) => u.email === E2E_OWNER_EMAIL);
  if (!user) throw new Error("test owner missing");
  const { data: profile, error } = await db
    .from("profiles")
    .select("timezone, day_start_hour")
    .eq("id", user.id)
    .single();
  if (error) throw error;
  const today = todayFor(profile);
  return { db, userId: user.id, today, tomorrow: addDays(today, 1) };
}

async function dayRow(date: string) {
  const { db, userId } = await owner();
  const { data, error } = await db
    .from("days")
    .select("id, gym_status")
    .eq("user_id", userId)
    .eq("date", date)
    .single();
  if (error) throw error;
  return data;
}

const unique = (info: TestInfo, label: string) => `${label} ${info.project.name} ${Date.now()}`;
const dialog = (page: Page) => page.getByRole("dialog");

/**
 * Waits for a server action's response. Pages also run background actions (e.g. on load), so pass `match`, a
 * string from the action's arguments, to wait for the right one.
 */
async function serverAction(page: Page, match?: string) {
  return nextServerAction(page, match);
}

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(0);
}

test("recurring task: weekly rule in Settings appears once in tomorrow's plan", async ({ page }, info) => {
  const title = unique(info, "Recurring");
  const { db, userId, tomorrow } = await owner();
  const weekday = WEEKDAYS.find((w) => w.dow === weekdayOf(tomorrow))!;

  await page.goto("/settings");
  await page.getByRole("link", { name: /Recurring tasks/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Recurring tasks" })).toBeVisible();
  await page.getByRole("button", { name: "Add recurring task" }).click();
  await dialog(page).getByLabel("Task", { exact: true }).fill(title);
  await dialog(page).getByRole("radio", { name: "Weekly" }).click();
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("Pick at least one day");
  await dialog(page).getByRole("button", { name: weekday.long }).click();
  await dialog(page).getByLabel("Start (optional)").fill("0715");
  await dialog(page).getByLabel("Est. min").fill("20");
  const saved = serverAction(page);
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await saved;
  const ruleItem = page.getByRole("listitem").filter({ hasText: title });
  await expect(ruleItem).toContainText(weekday.short);
  await expect(ruleItem).toContainText("07:15");
  await expectNoHorizontalScroll(page);

  await page.goto("/plan");
  const tomorrowRegion = page.getByRole("region", { name: /^Tomorrow/ });
  await expect(tomorrowRegion.getByRole("listitem").filter({ hasText: title })).toHaveCount(1);
  await expect(tomorrowRegion.getByRole("listitem").filter({ hasText: title })).toContainText("07:15");
  await page.reload();
  await expect(tomorrowRegion.getByRole("listitem").filter({ hasText: title })).toHaveCount(1);

  // Clean up: delete the rule in Settings, and the generated task.
  await page.goto("/settings/recurring");
  const del = serverAction(page);
  await page
    .getByRole("listitem")
    .filter({ hasText: title })
    .getByRole("button", { name: "Delete recurring task" })
    .click();
  await del;
  await expect(page.getByRole("listitem").filter({ hasText: title })).toHaveCount(0);
  await db.from("tasks").update({ deleted_at: new Date().toISOString() }).eq("user_id", userId).eq("title", title);
});

test("plan tomorrow's workout: template, rest day, clear", async ({ page }, info) => {
  const name = unique(info, "Template");
  const { db, userId, tomorrow } = await owner();
  const { data: tpl, error } = await db
    .from("workout_templates")
    .insert({ user_id: userId, name })
    .select("id")
    .single();
  if (error) throw error;

  await withDayLock(async () => {
    await page.goto("/plan");
    const region = page.getByRole("region", { name: "Workout" });
    const option = region.getByRole("button", { name, exact: true });
    let saved = serverAction(page, tpl.id);
    await option.click();
    await saved;
    await expect(option).toHaveAttribute("aria-pressed", "true");
    await expect(region.getByTestId("planned-workout")).toHaveText(`Planned: ${name}`);
    await page.reload();
    await expect(region.getByTestId("planned-workout")).toHaveText(`Planned: ${name}`);
    const day = await dayRow(tomorrow);
    const planned = await db
      .from("workouts")
      .select("template_id, is_planned")
      .eq("day_id", day.id)
      .eq("is_planned", true)
      .is("deleted_at", null);
    expect(planned.data).toEqual([{ template_id: tpl.id, is_planned: true }]);

    saved = serverAction(page, '"rest"');
    await region.getByRole("button", { name: "Rest day", exact: true }).click();
    await saved;
    await expect(region.getByTestId("planned-workout")).toHaveText("Planned: rest day");
    expect((await dayRow(tomorrow)).gym_status).toBe("rest_day");

    saved = serverAction(page, '"none"');
    await region.getByRole("button", { name: "Clear plan" }).click();
    await saved;
    await expect(region.getByTestId("planned-workout")).toHaveText("No workout planned.");
    expect((await dayRow(tomorrow)).gym_status).toBeNull();
    await expectNoHorizontalScroll(page);
  });
  await db.from("workout_templates").update({ deleted_at: new Date().toISOString() }).eq("id", tpl.id);
});

test("a planned workout started on its day becomes the real workout", async ({ page }, info) => {
  const name = unique(info, "Planned session");
  await page.goto("/"); // creates today's day
  const { db, userId, today } = await owner();
  const day = await dayRow(today);
  const { data: tpl } = await db.from("workout_templates").insert({ user_id: userId, name }).select("id").single();
  const { data: workout, error } = await db
    .from("workouts")
    .insert({ user_id: userId, day_id: day.id, template_id: tpl!.id, is_planned: true })
    .select("id")
    .single();
  if (error) throw error;

  await withDayLock(async () => {
    await page.reload();
    const gym = page.getByRole("region", { name: "Gym" });
    await expect(gym.getByRole("list", { name: "Planned workout" })).toContainText(name);
    await gym.getByRole("button", { name: `Start planned ${name}` }).click();
    await page.waitForURL(`**/workout/${workout.id}`);
    // Let the client navigation finish before leaving, or it can interrupt the next page.goto.
    await expect(page.getByRole("button", { name: "Delete workout" })).toBeVisible();
    const { data: row } = await db.from("workouts").select("is_planned, started_at").eq("id", workout.id).single();
    expect(row!.is_planned).toBe(false);
    expect(row!.started_at).not.toBeNull();
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Gym" }).getByRole("list", { name: "Planned workout" })).toHaveCount(
      0,
    );
  });
  const now = new Date().toISOString();
  await db.from("workouts").update({ deleted_at: now }).eq("id", workout.id);
  await db.from("workout_templates").update({ deleted_at: now }).eq("id", tpl!.id);
});

test("plan meals from My Foods: totals against targets, never counted as eaten", async ({ page }, info) => {
  const food = unique(info, "Planned oats");
  const { db, userId, tomorrow } = await owner();
  const { data: f, error } = await db
    .from("foods")
    .insert({ user_id: userId, name: food, kcal: 432, protein_g: 21 })
    .select("id")
    .single();
  if (error) throw error;

  await withDayLock(async () => {
    await page.goto("/plan");
    const region = page.getByRole("region", { name: "Meals" });
    const kcal = region.getByTestId("planned-calories");
    const before = Number(await kcal.textContent());

    await region.getByRole("button", { name: "Plan a meal" }).click();
    await dialog(page).getByRole("radio", { name: "Lunch" }).click();
    await dialog(page).getByLabel("Search My Foods").fill(food);
    const saved = serverAction(page);
    await dialog(page)
      .getByRole("button", { name: `Add ${food}` })
      .click();
    await saved;
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);

    const item = region.getByRole("list", { name: "Planned lunch" }).getByRole("listitem").filter({ hasText: food });
    await expect(item).toContainText("432 kcal");
    await expect(kcal).toHaveText(String(before + 432));
    await expectNoHorizontalScroll(page);

    // Planned food is not eaten: tomorrow's summary has no kcal in.
    const day = await dayRow(tomorrow);
    const { data: summary } = await db.from("daily_summary").select("kcal_in").eq("day_id", day.id).single();
    expect(Number(summary!.kcal_in)).toBe(0);

    // Remove with undo, then remove for good.
    let action = serverAction(page);
    await item.getByRole("button", { name: `Remove ${food}` }).click();
    await action;
    await expect(item).toHaveCount(0);
    action = serverAction(page);
    await page.getByRole("button", { name: "Undo" }).click();
    await action;
    await expect(item).toBeVisible();
    action = serverAction(page);
    await item.getByRole("button", { name: `Remove ${food}` }).click();
    await action;
    await expect(kcal).toHaveText(String(before));
  });
  await db.from("foods").update({ deleted_at: new Date().toISOString() }).eq("id", f.id);
});

test("time-block view: tap to edit on phones, drag to move and resize on desktop", async ({ page }, info) => {
  const title = unique(info, "Block");
  await page.goto("/plan");
  await page.getByRole("button", { name: "Add task", exact: true }).first().click();
  await dialog(page).getByLabel("Task", { exact: true }).fill(title);
  await dialog(page).getByLabel("Start", { exact: true }).fill("0900");
  await dialog(page).getByLabel("End", { exact: true }).fill("1000");
  let saved = serverAction(page);
  await dialog(page).getByRole("button", { name: "Add task" }).click();
  await saved;
  await expect(dialog(page)).toHaveCount(0);

  const timeline = page.getByRole("region", { name: "Timeline" });
  const block = (range: string) => timeline.getByRole("button", { name: `${title}, ${range}` });
  await expect(block("09:00–10:00")).toBeVisible();
  await expectNoHorizontalScroll(page);

  // Rows are 44 px on touch screens (tap targets, PRD §6) and 32 px with a mouse; a free slot is one row and the
  // one-hour block two rows.
  const coarse = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
  const row = coarse ? 44 : 32;
  const slotBox = (await timeline
    .getByRole("button", { name: /^Free slot / })
    .first()
    .boundingBox())!;
  expect(Math.round(slotBox.height)).toBe(row);
  expect(Math.round((await block("09:00–10:00").boundingBox())!.height)).toBe(2 * row);

  const desktop = (page.viewportSize()?.width ?? 0) >= 1024;
  if (desktop) {
    // 32 px per 30 minutes: drag the block down one hour, then its bottom edge down 30 minutes.
    const b = block("09:00–10:00");
    await b.evaluate((el) => el.scrollIntoView({ block: "center" }));
    let box = (await b.boundingBox())!;
    let x = box.x + box.width / 2;
    let y = box.y + 8;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x, y + (64 * i) / 8);
    saved = serverAction(page);
    await page.mouse.up();
    await saved;
    await expect(block("10:00–11:00")).toBeVisible();

    const handle = page.locator(`li:has(> button[aria-label="${title}, 10:00–11:00"]) [data-resize-handle]`);
    box = (await handle.boundingBox())!;
    x = box.x + box.width / 2;
    y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x, y + (32 * i) / 8);
    saved = serverAction(page);
    await page.mouse.up();
    await saved;
    await expect(block("10:00–11:30")).toBeVisible();
    await page.reload();
    await expect(block("10:00–11:30")).toBeVisible();
  } else {
    await block("09:00–10:00").click();
    await expect(dialog(page)).toHaveAccessibleName("Edit time block");
    await dialog(page).getByLabel("Start", { exact: true }).fill("13:00");
    await dialog(page).getByLabel("End", { exact: true }).fill("1430");
    saved = serverAction(page);
    await dialog(page).getByRole("button", { name: "Save changes" }).click();
    await saved;
    await expect(block("13:00–14:30")).toBeVisible();
  }

  // Clean up.
  const tomorrowRegion = page.getByRole("region", { name: /^Tomorrow/ });
  saved = serverAction(page);
  await tomorrowRegion.getByRole("button", { name: `Delete ${title}` }).click();
  await saved;
  await expect(timeline.getByRole("button", { name: new RegExp(`^${title}`) })).toHaveCount(0);
});

test("add for tomorrow: empty-state or list button with the next free slot, a tapped slot, or no time", async ({
  page,
}, info) => {
  const title = unique(info, "Default slot");
  const slotTitle = unique(info, "Slot");
  const keyTitle = unique(info, "Key slot");
  const untimed = unique(info, "Untimed");
  const { db, userId } = await owner();
  await page.goto("/plan");
  const tomorrow = page.getByRole("region", { name: /^Tomorrow/ });
  const timeline = page.getByRole("region", { name: "Timeline" });
  const start = dialog(page).getByLabel("Start", { exact: true });
  const end = dialog(page).getByLabel("End", { exact: true });
  const est = dialog(page).getByLabel("Est. min");

  // 1. Empty plan: the card itself says what to do and its button opens the add sheet at 09:00–09:30.
  //    (Other viewports share tomorrow; when it already has tasks, the button under the list is used.)
  const empty = tomorrow.getByTestId("plan-empty");
  // Both the empty card and the list have an "Add task" button: wait for the plan to render first.
  await expect(tomorrow.getByRole("button", { name: "Add task", exact: true }).first()).toBeVisible();
  const wasEmpty = await empty.isVisible();
  info.annotations.push({ type: "plan", description: wasEmpty ? "empty state" : "list button" });
  if (wasEmpty) {
    await expect(empty).toContainText("Nothing planned for tomorrow yet");
    await empty.getByRole("button", { name: "Add task", exact: true }).click();
    await expect(start).toHaveValue("09:00");
    await expect(end).toHaveValue("09:30");
  } else {
    await tomorrow.getByRole("button", { name: "Add task", exact: true }).first().click();
    await expect(start).toHaveValue(/^([01]\d|2[0-3]):[03]0$/);
  }
  await expect(est).toHaveValue("30");
  const shownStart = await start.inputValue();
  const shownEnd = await end.inputValue();
  await dialog(page).getByLabel("Task", { exact: true }).fill(title);
  let saved = serverAction(page);
  await dialog(page).getByLabel("Task", { exact: true }).press("Enter"); // submit; a toast can cover the button
  await saved;
  await expect(dialog(page)).toHaveCount(0);
  await expect(tomorrow.getByRole("listitem").filter({ hasText: title })).toContainText(`${shownStart}–${shownEnd}`);
  const { data: rows } = await db
    .from("tasks")
    .select("planned_start, planned_end, est_minutes")
    .eq("user_id", userId)
    .eq("title", title)
    .is("deleted_at", null);
  expect(rows).toEqual([{ planned_start: `${shownStart}:00`, planned_end: `${shownEnd}:00`, est_minutes: 30 }]);

  // 2. Tap a free slot on the timeline: the sheet opens at that slot; a longer estimate moves the end.
  const slot = timeline.getByRole("button", { name: /^Free slot / }).first();
  const slotStart = (await slot.getAttribute("data-slot-start"))!;
  const startMin = Number(slotStart.slice(0, 2)) * 60 + Number(slotStart.slice(3));
  const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  if (info.project.use.hasTouch) await slot.tap();
  else await slot.click();
  await expect(dialog(page)).toHaveAccessibleName("Add a task for tomorrow");
  await expect(start).toHaveValue(slotStart);
  await expect(end).toHaveValue(hm(startMin + 30));
  await est.fill("45");
  await expect(end).toHaveValue(hm(startMin + 45));
  await dialog(page).getByLabel("Task", { exact: true }).fill(slotTitle);
  saved = serverAction(page);
  await dialog(page).getByLabel("Task", { exact: true }).press("Enter"); // submit; a toast can cover the button
  await saved;
  await expect(timeline.getByRole("button", { name: `${slotTitle}, ${slotStart}–${hm(startMin + 45)}` })).toBeVisible();

  // 3. Keyboard: the free slots are one tab stop; arrows move between them and Enter opens the sheet.
  const focusable = timeline.locator('[aria-label^="Free slot "][tabindex="0"]');
  await focusable.focus();
  const firstKey = (await focusable.getAttribute("data-slot-start"))!;
  await page.keyboard.press("ArrowDown");
  const next = timeline.locator('[aria-label^="Free slot "]:focus');
  const nextStart = (await next.getAttribute("data-slot-start"))!;
  expect(nextStart > firstKey).toBe(true);
  await page.keyboard.press("Enter");
  await expect(start).toHaveValue(nextStart);
  await dialog(page).getByLabel("Task", { exact: true }).fill(keyTitle);
  saved = serverAction(page);
  await dialog(page).getByLabel("Task", { exact: true }).press("Enter"); // submit; a toast can cover the button
  await saved;
  await expect(timeline.getByRole("button", { name: new RegExp(`^${keyTitle}, ${nextStart}–`) })).toBeVisible();

  // 4. "No time" clears the defaults for an untimed task. Let the "Task added" toasts close first.
  await page.mouse.move(0, 0);
  await expect(page.getByText("Task added")).toHaveCount(0, { timeout: 15_000 });
  await tomorrow.getByRole("button", { name: "Add task", exact: true }).first().click();
  await dialog(page).getByRole("button", { name: "No time" }).click();
  await expect(start).toHaveValue("");
  await expect(end).toHaveValue("");
  await expect(est).toHaveValue("");
  await dialog(page).getByLabel("Task", { exact: true }).fill(untimed);
  saved = serverAction(page);
  await dialog(page).getByLabel("Task", { exact: true }).press("Enter"); // submit; a toast can cover the button
  await saved;
  await expect(tomorrow.getByRole("listitem").filter({ hasText: untimed })).toBeVisible();
  const { data: untimedRow } = await db
    .from("tasks")
    .select("planned_start, planned_end, est_minutes")
    .eq("user_id", userId)
    .eq("title", untimed)
    .single();
  expect(untimedRow).toEqual({ planned_start: null, planned_end: null, est_minutes: null });
  await expectNoHorizontalScroll(page);

  await db
    .from("tasks")
    .update({ deleted_at: new Date().toISOString() })
    .eq("user_id", userId)
    .in("title", [title, slotTitle, keyTitle, untimed]);
});

test("plan vs actual on the task sheet and in the Day view", async ({ page }, info) => {
  const title = unique(info, "Compare");
  const { db, userId, today } = await owner();
  await page.goto("/");
  const tasks = page.getByRole("region", { name: "Tasks" });
  await tasks.getByRole("button", { name: "Add task" }).click();
  await dialog(page).getByLabel("Task", { exact: true }).fill(title);
  await dialog(page).getByLabel("Start", { exact: true }).fill("0900");
  await dialog(page).getByLabel("Est. min").fill("45");
  let saved = serverAction(page);
  await dialog(page).getByRole("button", { name: "Add task" }).click();
  await saved;
  await expect(dialog(page)).toHaveCount(0);
  const row = tasks.getByRole("listitem").filter({ hasText: title });

  await withDayLock(async () => {
    await row.getByRole("button", { name: `Open ${title}` }).click();
    const table = dialog(page).getByTestId("plan-vs-actual");
    await expect(table).toContainText("45m");
    await expect(table).toContainText("09:00");
    await expect(table.getByTestId("actual-start")).toHaveText("—");

    saved = serverAction(page);
    await dialog(page).getByRole("button", { name: "Timer", exact: true }).click();
    await saved;
    await expect(table.getByTestId("actual-minutes")).toContainText("running");
    saved = serverAction(page);
    await dialog(page).getByRole("button", { name: "Stop", exact: true }).click();
    await saved;
    await expect(table.getByTestId("actual-start")).toHaveText(/^\d{2}:\d{2} \((on time|.+ (late|early))\)$/);
    await expect(table.getByTestId("actual-minutes")).toContainText("0m");
    await page.keyboard.press("Escape");
  });

  await page.goto(`/day/${today}`);
  const dayRowItem = page
    .getByRole("region", { name: "Plan vs actual" })
    .getByRole("listitem")
    .filter({ hasText: title });
  await expect(dayRowItem.getByTestId("plan-vs-actual")).toContainText("45m");
  await expect(dayRowItem.getByTestId("actual-start")).toHaveText(/^\d{2}:\d{2}/);
  await expectNoHorizontalScroll(page);

  await db
    .from("tasks")
    .update({ status: "done", completed_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("title", title);
});

test("Plan and Recurring tasks fit a 360px phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  for (const route of ["/plan", "/settings/recurring"]) {
    await page.goto(route);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoHorizontalScroll(page);
  }
});
