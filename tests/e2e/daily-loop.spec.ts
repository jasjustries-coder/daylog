import { mkdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { nextServerAction } from "./server-actions";

/**
 * Daily loop (FR-PLAN-1/2, FR-TASK-1–4, FR-JRNL-1–3, FR-DAY-3, FR-MOB-4). Every viewport and other slices share
 * one test owner and one "today", so each test makes uniquely named tasks and never assumes counts. Tests that
 * touch day-wide state (the one running timer, reflection, closing the day) take a cross-worker lock.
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

// Locked sections wait for other viewports, so allow more than the default 30 s.
test.describe.configure({ timeout: 240_000 });

const unique = (info: TestInfo, label: string) => `${label} ${info.project.name} ${Date.now()}`;

/** Resolves when the next server action round trip (result plus refreshed page data) has finished. */
async function serverAction(page: Page) {
  return nextServerAction(page);
}

/** Opens Reflect and waits for hydration, so typed text is not replaced by the server-rendered value. */
async function gotoReflect(page: Page) {
  await page.goto("/reflect");
  await expect(page.locator('form[data-hydrated="true"]')).toBeVisible();
}

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(0);
}

const tasksRegion = (page: Page) => page.getByRole("region", { name: "Tasks" });
const taskRow = (page: Page, title: string) => tasksRegion(page).getByRole("listitem").filter({ hasText: title });
const dialog = (page: Page) => page.getByRole("dialog");

async function addTodayTask(page: Page, title: string, opts: { start?: string; unplanned?: boolean } = {}) {
  await tasksRegion(page).getByRole("button", { name: "Add task" }).click();
  await dialog(page).getByLabel("Task", { exact: true }).fill(title);
  if (opts.start) await dialog(page).getByLabel("Start", { exact: true }).fill(opts.start);
  if (opts.unplanned === false) await dialog(page).getByRole("switch").click();
  const saved = serverAction(page);
  await dialog(page).getByRole("button", { name: "Add task" }).click();
  await saved;
  await expect(taskRow(page, title)).toBeVisible();
  // The closing sheet's backdrop would swallow raw pointer input (swipes) until it is gone.
  await expect(dialog(page)).toHaveCount(0);
  return taskRow(page, title);
}

async function swipe(page: Page, row: Locator, dx: number) {
  // Centre the row so neither the edge of the screen nor the floating + button is under the pointer.
  await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = (await row.boundingBox())!;
  const y = box.y + box.height / 2;
  const x = box.x + box.width / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(x + (dx * i) / 8, y);
  await page.mouse.up();
}

test("quick-add Task in three taps adds an unplanned task", async ({ page }, info) => {
  const title = unique(info, "Quick task");
  await page.goto("/");
  await page.getByRole("button", { name: "Quick add" }).click(); // tap 1
  await page.locator('[data-quick-add="task"]').click(); // tap 2
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByLabel("Task", { exact: true }).fill(title);
  const saved = serverAction(page);
  await dialog(page).getByRole("button", { name: "Add task" }).click(); // tap 3
  await saved;
  const row = taskRow(page, title);
  await expect(row).toContainText("Unplanned");
  await expect(page).toHaveURL(/\/$/);

  // Clean up: finish it so it never shows in carry-over.
  const done = serverAction(page);
  await row.getByRole("button", { name: `Mark ${title} as done` }).click();
  await done;
});

test("mark done and back, skip with a reason", async ({ page }, info) => {
  const doneTitle = unique(info, "Done task");
  const skipTitle = unique(info, "Skip task");
  await page.goto("/");
  const doneRow = await addTodayTask(page, doneTitle);
  const skipRow = await addTodayTask(page, skipTitle);

  let saved = serverAction(page);
  await doneRow.getByRole("button", { name: `Mark ${doneTitle} as done` }).click();
  await saved;
  await expect(taskRow(page, doneTitle)).toHaveAttribute("data-status", "done");

  saved = serverAction(page);
  await skipRow.getByRole("button", { name: `Skip ${skipTitle}` }).click();
  await dialog(page).getByLabel("Reason (optional)").fill("too tired");
  await dialog(page).getByRole("button", { name: "Skip task" }).click();
  await saved;
  await expect(taskRow(page, skipTitle)).toContainText("Skipped: too tired");

  await page.reload();
  await expect(taskRow(page, doneTitle)).toHaveAttribute("data-status", "done");
  await expect(taskRow(page, skipTitle)).toHaveAttribute("data-status", "skipped");
  await expect(taskRow(page, skipTitle)).toContainText("Skipped: too tired");

  // Tap again: done → todo, then done again.
  saved = serverAction(page);
  await taskRow(page, doneTitle)
    .getByRole("button", { name: `Mark ${doneTitle} as not done` })
    .click();
  await saved;
  await expect(taskRow(page, doneTitle)).toHaveAttribute("data-status", "todo");
  saved = serverAction(page);
  await taskRow(page, doneTitle)
    .getByRole("button", { name: `Mark ${doneTitle} as done` })
    .click();
  await saved;
  await expectNoHorizontalScroll(page);
});

test("swipe right marks done, swipe left asks to skip", async ({ page }, info) => {
  const rightTitle = unique(info, "Swipe right");
  const leftTitle = unique(info, "Swipe left");
  await page.goto("/");
  await addTodayTask(page, rightTitle);
  await addTodayTask(page, leftTitle);

  const saved = serverAction(page);
  await swipe(page, taskRow(page, rightTitle), 150);
  await saved;
  await expect(taskRow(page, rightTitle)).toHaveAttribute("data-status", "done");

  await swipe(page, taskRow(page, leftTitle), -150);
  await expect(dialog(page).getByLabel("Reason (optional)")).toBeVisible();
  const skipped = serverAction(page);
  await dialog(page).getByRole("button", { name: "Skip task" }).click();
  await skipped;
  await expect(taskRow(page, leftTitle)).toHaveAttribute("data-status", "skipped");
});

test("timer runs on one task at a time and shows on every screen", async ({ page }, info) => {
  const first = unique(info, "Timer one");
  const second = unique(info, "Timer two");
  await page.goto("/");
  await addTodayTask(page, first);
  await addTodayTask(page, second);
  const bar = page.getByRole("region", { name: "Running timer" });

  await withDayLock(async () => {
    let saved = serverAction(page);
    await taskRow(page, first)
      .getByRole("button", { name: `Start timer for ${first}` })
      .click();
    await saved;
    await expect(bar).toContainText(first);
    await expect(taskRow(page, first)).toHaveAttribute("data-status", "doing");

    // Starting another stops the first.
    saved = serverAction(page);
    await taskRow(page, second)
      .getByRole("button", { name: `Start timer for ${second}` })
      .click();
    await saved;
    await expect(bar).toContainText(second);
    await expect(taskRow(page, first).getByRole("button", { name: `Start timer for ${first}` })).toBeVisible();

    await page.goto("/plan");
    await expect(page.getByRole("heading", { level: 1, name: "Plan tomorrow" })).toBeVisible();
    await expect(bar).toContainText(second);
    await expectNoHorizontalScroll(page);

    saved = serverAction(page);
    await bar.getByRole("button", { name: "Stop timer" }).click();
    await saved;
    await expect(bar).toHaveCount(0);
  });

  // Both tasks have a time entry now.
  await page.goto("/");
  await taskRow(page, first)
    .getByRole("button", { name: `Open ${first}` })
    .click();
  await expect(dialog(page).getByRole("list", { name: "Time entries" }).getByRole("listitem")).toHaveCount(1);
});

test("manual time entries: add, edit, delete with undo, and time without a task", async ({ page }, info) => {
  const title = unique(info, "Manual time");
  await page.goto("/");
  await addTodayTask(page, title);
  await taskRow(page, title)
    .getByRole("button", { name: `Open ${title}` })
    .click();
  const sheet = dialog(page);
  const entries = sheet.getByRole("list", { name: "Time entries" }).getByRole("listitem");

  // 04:00 is the day start, so it is always in the past during the day.
  await sheet.getByLabel("From").fill("0400");
  await sheet.getByLabel("To").fill("04:30");
  let saved = serverAction(page);
  await sheet.getByRole("button", { name: "Add entry" }).click();
  await saved;
  await expect(entries).toHaveCount(1);
  await expect(entries.first()).toContainText("04:00–04:30");
  await expect(entries.first()).toContainText("30m");

  await entries.first().getByRole("button", { name: "Edit entry 04:00" }).click();
  await sheet.getByLabel("To").fill("05:15");
  saved = serverAction(page);
  await sheet.getByRole("button", { name: "Save entry" }).click();
  await saved;
  await expect(entries.first()).toContainText("04:00–05:15");
  await expect(entries.first()).toContainText("1h 15m");

  saved = serverAction(page);
  await entries.first().getByRole("button", { name: "Delete entry 04:00" }).click();
  await saved;
  await expect(entries).toHaveCount(0);
  saved = serverAction(page);
  await page.getByRole("button", { name: "Undo" }).click();
  await saved;
  await expect(entries).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);

  // Time with no task, from the day's time log.
  await tasksRegion(page).getByRole("button", { name: "Log time" }).click();
  const log = dialog(page);
  await log.getByLabel("From").fill("04:05");
  await log.getByLabel("To").fill("04:10");
  await expect(log.getByLabel("Task")).toHaveValue("");
  saved = serverAction(page);
  await log.getByRole("button", { name: "Add entry" }).click();
  await saved;
  const noTask = log.getByRole("listitem").filter({ hasText: "No task" }).filter({ hasText: "04:05–04:10" });
  await expect(noTask.first()).toBeVisible();
  saved = serverAction(page);
  await noTask.first().getByRole("button", { name: "Delete entry 04:05" }).click();
  await saved;
});

test("plan tomorrow: carry over, add, edit, delete with undo", async ({ page }, info) => {
  const carried = unique(info, "Carry me");
  const planned = unique(info, "Planned");
  await page.goto("/");
  await addTodayTask(page, carried);

  await page.goto("/plan");
  const carryRegion = page.getByRole("region", { name: "Carry over from today" });
  const tomorrow = page.getByRole("region", { name: /^Tomorrow/ });
  await carryRegion.getByRole("button", { name: "Select none" }).click();
  await carryRegion.getByRole("checkbox", { name: carried }).check();
  let saved = serverAction(page);
  await carryRegion.getByRole("button", { name: "Carry over 1" }).click();
  await saved;
  const carriedRow = tomorrow.getByRole("listitem").filter({ hasText: carried });
  await expect(carriedRow).toContainText("Carried ×1");
  await expect(carryRegion.getByRole("checkbox", { name: carried })).toHaveCount(0);

  // On phones the "Carried" toast can sit over the Add task button, and a pointer resting on a toast pauses its
  // timer, so move the pointer away and let it close before clicking.
  await page.mouse.move(0, 0);
  await expect(page.getByText("Carried 1 task to tomorrow")).toBeHidden({ timeout: 10_000 });
  // The button under the list or in its empty state (phones also have the floating one).
  await page.getByRole("button", { name: "Add task", exact: true }).first().click();
  await dialog(page).getByLabel("Task", { exact: true }).fill(planned);
  await dialog(page).getByRole("radio", { name: "P1" }).click();
  await dialog(page).getByLabel("Start", { exact: true }).fill("0900");
  await dialog(page).getByLabel("End", { exact: true }).fill("10:00");
  await dialog(page).getByLabel("Est. min").fill("60");
  saved = serverAction(page);
  await dialog(page).getByRole("button", { name: "Add task" }).click();
  await saved;
  const plannedRow = tomorrow.getByRole("listitem").filter({ hasText: planned });
  await expect(plannedRow).toContainText("09:00–10:00");
  await expect(plannedRow).toContainText("P1");
  await expectNoHorizontalScroll(page);

  await plannedRow.getByRole("button", { name: `Edit ${planned}` }).click();
  await dialog(page).getByLabel("Task", { exact: true }).fill(`${planned} edited`);
  saved = serverAction(page);
  await dialog(page).getByRole("button", { name: "Save changes" }).click();
  await saved;
  const editedRow = tomorrow.getByRole("listitem").filter({ hasText: `${planned} edited` });
  await expect(editedRow).toBeVisible();

  saved = serverAction(page);
  await editedRow.getByRole("button", { name: `Delete ${planned} edited` }).click();
  await saved;
  await expect(editedRow).toHaveCount(0);
  saved = serverAction(page);
  await page.getByRole("button", { name: "Undo" }).click();
  await saved;
  await expect(editedRow).toBeVisible();
  await page.reload();
  await expect(editedRow).toBeVisible();
  await expect(carriedRow).toContainText("Carried ×1");

  // Clean up tomorrow so reruns stay small.
  for (const row of [editedRow, carriedRow]) {
    saved = serverAction(page);
    await row.getByRole("button", { name: /^Delete / }).click();
    await saved;
  }
});

test("reflection, mood, energy and a Markdown day note", async ({ page }, info) => {
  const well = unique(info, "Went well");
  const note = unique(info, "Note");
  await withDayLock(async () => {
    await gotoReflect(page);
    await page.getByLabel("What went well?").fill(well);
    await page.getByLabel("What didn’t?").fill("Too many meetings");
    await page.getByLabel("What will I change tomorrow?").fill("Block the morning");
    let saved = serverAction(page);
    await page.getByRole("button", { name: "Save reflection" }).click();
    await saved;

    const moodRegion = page.getByRole("region", { name: "Mood & energy" });
    saved = serverAction(page);
    await moodRegion.getByRole("radio", { name: "Mood 4 of 5" }).click();
    await saved;
    saved = serverAction(page);
    await moodRegion.getByRole("radio", { name: "Energy 2 of 5" }).click();
    await saved;

    await page.reload();
    await expect(page.locator('form[data-hydrated="true"]')).toBeVisible();
    await expect(page.getByLabel("What went well?")).toHaveValue(well);
    await expect(moodRegion.getByRole("radio", { name: "Mood 4 of 5" })).toHaveAttribute("aria-checked", "true");
    await expect(moodRegion.getByRole("radio", { name: "Energy 2 of 5" })).toHaveAttribute("aria-checked", "true");

    // Today shows the same mood.
    await page.goto("/");
    await expect(
      page.getByRole("region", { name: "Mood & energy" }).getByRole("radio", { name: "Mood 4 of 5" }),
    ).toHaveAttribute("aria-checked", "true");
  });

  // Quick-add Note lands on the day notes with the composer focused; HTML is shown as text.
  await page.getByRole("button", { name: "Quick add" }).click();
  await page.locator('[data-quick-add="note"]').click();
  await expect(page.getByLabel("New note")).toBeFocused();
  await page.getByLabel("New note").fill(`**${note}** and <b>raw</b>`);
  const saved = serverAction(page);
  await page.getByRole("button", { name: "Add note" }).click();
  await saved;
  const notes = page.getByRole("list", { name: "Day notes" });
  await expect(notes.locator("strong", { hasText: note })).toBeVisible();
  const item = notes.getByRole("listitem").filter({ hasText: note });
  await expect(item).toContainText("<b>raw</b>");
  await expectNoHorizontalScroll(page);

  const deleted = serverAction(page);
  await item.getByRole("button", { name: "Delete note" }).click();
  await deleted;
  await expect(item).toHaveCount(0);
});

test("close the day routes to reflect when empty, and reopens", async ({ page }) => {
  await withDayLock(async () => {
    // Empty the reflection first so closing routes to /reflect (and reopen a day left closed by a failed run).
    await gotoReflect(page);
    const reopen = page.getByRole("button", { name: "Reopen day" });
    await expect(page.getByRole("button", { name: /Reopen day|Close day/ })).toBeVisible();
    if (await reopen.isVisible()) {
      const reopened = serverAction(page);
      await reopen.click();
      await reopened;
    }
    for (const label of ["What went well?", "What didn’t?", "What will I change tomorrow?"]) {
      await page.getByLabel(label).fill("");
    }
    let saved = serverAction(page);
    await page.getByRole("button", { name: "Save reflection" }).click();
    await saved;

    await page.goto("/");
    // Before 18:00 the button sits behind "Day options"; from 18:00 it is shown directly.
    const closeButton = page.getByRole("button", { name: "Close day" });
    await expect(async () => {
      const options = page.getByRole("button", { name: "Day options" });
      if ((await options.isVisible()) && (await options.getAttribute("aria-expanded")) !== "true") {
        await options.click();
      }
      await expect(closeButton).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 15_000 });
    saved = serverAction(page);
    await closeButton.click();
    await saved;
    await page.waitForURL(/\/reflect$/);
    await expect(page.getByText("Day closed. Plan tomorrow when you are ready.")).toBeVisible();

    await page.goto("/");
    await expect(page.locator('[data-day-status="closed"]')).toBeVisible();
    saved = serverAction(page);
    await page.getByRole("button", { name: "Reopen day" }).click();
    await saved;
    await expect(page.locator('[data-day-status="in_progress"]')).toBeVisible();
  });
});

test("P0 flow: plan → do → log → reflect", async ({ page }, info) => {
  const title = unique(info, "P0 task");
  await page.goto("/");
  // Plan: a scheduled task in today's plan (not unplanned).
  const row = await addTodayTask(page, title, { start: "0430", unplanned: false });
  await expect(row).toContainText("04:30");
  await expect(row).not.toContainText("Unplanned");

  await withDayLock(async () => {
    // Do: run the timer, then stop it.
    let saved = serverAction(page);
    await row.getByRole("button", { name: `Start timer for ${title}` }).click();
    await saved;
    await expect(page.getByRole("region", { name: "Running timer" })).toContainText(title);
    saved = serverAction(page);
    await page.getByRole("region", { name: "Running timer" }).getByRole("button", { name: "Stop timer" }).click();
    await saved;

    // Log: a manual entry and done.
    await row.getByRole("button", { name: `Open ${title}` }).click();
    await dialog(page).getByLabel("From").fill("04:30");
    await dialog(page).getByLabel("To").fill("05:00");
    saved = serverAction(page);
    await dialog(page).getByRole("button", { name: "Add entry" }).click();
    await saved;
    await expect(dialog(page).getByRole("list", { name: "Time entries" }).getByRole("listitem")).toHaveCount(2);
    saved = serverAction(page);
    await dialog(page).getByRole("button", { name: "Done", exact: true }).click();
    await saved;
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await expect(taskRow(page, title)).toHaveAttribute("data-status", "done");
    await expect(taskRow(page, title)).toContainText("30m");

    // Reflect.
    await gotoReflect(page);
    await page.getByLabel("What went well?").fill(`Finished ${title}`);
    saved = serverAction(page);
    await page.getByRole("button", { name: "Save reflection" }).click();
    await saved;
    await page.reload();
    await expect(page.locator('form[data-hydrated="true"]')).toBeVisible();
    await expect(page.getByLabel("What went well?")).toHaveValue(`Finished ${title}`);
  });
});
