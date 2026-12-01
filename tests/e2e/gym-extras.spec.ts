import { expect, test, type Locator, type Page } from "@playwright/test";
import { nextServerAction } from "./server-actions";

/**
 * Workout templates (FR-GYM-5), rest timer (FR-GYM-6, FR-MOB-6) and personal records (FR-GYM-7). Every
 * viewport runs in parallel on the same test owner, so each test works on its own uniquely named exercise.
 */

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

async function startEmptyStrength(page: Page) {
  await page.goto("/");
  await gymCard(page).getByRole("button", { name: "Start workout" }).click();
  await page.getByRole("dialog", { name: "Start workout" }).getByRole("button", { name: "Strength" }).click();
  await page.waitForURL(uuidUrl);
}

async function addNewExercise(page: Page, name: string) {
  await page.getByRole("button", { name: "Add exercise" }).click();
  const picker = page.getByRole("dialog", { name: "Add exercise" });
  await picker.getByLabel("Search exercises").fill(name);
  await picker.getByRole("button", { name: /^New exercise/ }).click();
  await picker.getByRole("button", { name: "Save exercise" }).click();
  await expect(picker).toBeHidden();
  const card = page.getByRole("region", { name, exact: true });
  await expect(card).toBeVisible();
  return card;
}

test("templates in Settings: create, edit and delete with undo", async ({ page }, info) => {
  const exercise = `E2E Press ${info.project.name} ${Date.now()}`;
  const template = `E2E Tpl ${info.project.name} ${Date.now()}`;

  await page.goto("/settings/exercises");
  await page.getByRole("button", { name: "Add exercise" }).click();
  await page.getByLabel("Name").fill(exercise);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: exercise })).toBeVisible();

  await page.goto("/settings");
  await page.getByRole("link", { name: /^Templates/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Templates" })).toBeVisible();
  await expectNoHorizontalScroll(page);

  await page.getByRole("button", { name: "Add template" }).click();
  const sheet = page.getByRole("dialog", { name: "New template" });
  // Needs at least one exercise.
  await sheet.getByLabel("Name").fill(template);
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByRole("alert")).toHaveText("Add at least one exercise");
  await sheet.getByLabel("Add exercise").selectOption({ label: exercise });
  await sheet.getByLabel(`Sets for ${exercise}`).fill("4");
  await sheet.getByLabel(`Reps for ${exercise}`).fill("8");
  await expectNoHorizontalScroll(page);
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  const row = page.getByRole("listitem").filter({ hasText: template });
  await expect(row).toContainText(`1 exercise · ${exercise}`);

  // Rename.
  await row.getByRole("button", { name: "Edit template" }).click();
  const edit = page.getByRole("dialog", { name: "Edit template" });
  await expect(edit.getByLabel(`Sets for ${exercise}`)).toHaveValue("4");
  await edit.getByLabel("Name").fill(`${template} B`);
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toBeHidden();
  const renamed = page.getByRole("listitem").filter({ hasText: `${template} B` });
  await expect(renamed).toBeVisible();

  // Delete, then undo.
  await renamed.getByRole("button", { name: "Delete template" }).click();
  await expect(renamed).toBeHidden();
  await clickAndSettle(page, page.getByRole("button", { name: "Undo" }));
  await expect(renamed).toBeVisible();
  await page.reload();
  await expect(renamed).toBeVisible();
});

test("save a workout as template, start from it with last weights, rest timer and a PR", async ({ page }, info) => {
  test.slow();
  const exercise = `E2E Squat ${info.project.name} ${Date.now()}`;
  const template = `E2E Legs ${info.project.name} ${Date.now()}`;

  // Workout 1: two sets of 10 × 60 kg, saved as a template.
  await startEmptyStrength(page);
  const card = await addNewExercise(page, exercise);
  await card.getByLabel("Weight (kg)", { exact: true }).fill("60");
  await card.getByRole("button", { name: "Add set" }).click();
  await expect(card.getByTestId("set-summary")).toHaveCount(1);

  // The rest timer starts after the set (90 s by default) and can be lengthened by 15 s.
  const timer = page.getByTestId("rest-timer");
  await expect(timer).toHaveText(/^Rest 1:[23]\d$/);
  await page.getByRole("button", { name: "15 seconds more rest" }).click();
  await expect(timer).toHaveText(/^Rest 1:[45]\d$/);
  await expectNoHorizontalScroll(page);
  await page.getByRole("button", { name: "Dismiss rest timer" }).click();
  await expect(timer).toBeHidden();

  await clickAndSettle(page, card.getByRole("button", { name: "Add set" }));
  await expect(card.getByTestId("set-summary")).toHaveCount(2);
  // Optimistic rows keep their edit button disabled until saved; the template must see both sets.
  await expect(card.getByRole("button", { name: /^Edit set \d/, disabled: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Save as template" }).click();
  const save = page.getByRole("dialog", { name: "Save as template" });
  await save.getByLabel("Template name").fill(template);
  await save.getByRole("button", { name: "Save template" }).click();
  await expect(save).toBeHidden();
  await expect(page.getByText(`Saved template “${template}”`).first()).toBeVisible();

  // Workout 2 from the template (Today → Start workout → template): planned sets pre-filled from workout 1.
  await page.goto("/");
  await gymCard(page).getByRole("button", { name: "Start workout" }).click();
  await page
    .getByRole("dialog", { name: "Start workout" })
    .getByRole("button", { name: `Start ${template}` })
    .click();
  await page.waitForURL(uuidUrl);
  const planned = page.getByRole("region", { name: exercise, exact: true });
  await expect(planned.getByTestId("planned-set")).toHaveText(["10 × 60 kg", "10 × 60 kg"]);
  await expect(planned.getByLabel("Weight (kg)", { exact: true })).toHaveValue("60");
  await expect(planned.getByTestId("exercise-record")).toContainText("Best 60 kg");
  await expectNoHorizontalScroll(page);

  // One tap logs a planned set; the rest length (105 s) was remembered on this device.
  await planned.getByRole("button", { name: "Log set 1: 10 × 60 kg" }).click();
  await expect(planned.getByTestId("set-summary")).toHaveText(["10 × 60 kg"]);
  await expect(planned.getByTestId("planned-set")).toHaveCount(1);
  await expect(timer).toHaveText(/^Rest 1:[34]\d$/);

  // Heavier than ever: a PR toast, then a PR badge on the set and a new best.
  await planned.getByLabel("Weight (kg)", { exact: true }).fill("62.5");
  await clickAndSettle(page, planned.getByRole("button", { name: "Add set" }));
  await expect(page.getByText(`New PR: ${exercise}`).first()).toBeVisible();
  await expect(planned.getByRole("button", { name: /^Edit set \d/, disabled: true })).toHaveCount(0);
  await page.reload();
  const rows = planned.getByTestId("set-summary");
  await expect(rows).toHaveText(["10 × 60 kg", "10 × 62.5 kg"]);
  await expect(planned.getByRole("listitem").filter({ has: page.getByTestId("pr-badge") })).toHaveCount(1);
  await expect(planned.getByRole("listitem").nth(1).getByTestId("pr-badge")).toBeVisible();
  await expect(planned.getByTestId("exercise-record")).toContainText("Best 62.5 kg · e1RM 83.3 kg");

  // The records list in Settings → Exercises.
  await page.goto("/settings/exercises");
  const record = page.getByRole("listitem", { name: exercise, exact: true });
  await expect(record.getByTestId("record-weight")).toContainText("Heaviest 62.5 kg × 10");
  await expect(record.getByTestId("record-e1rm")).toContainText("e1RM 83.3 kg");
  await expectNoHorizontalScroll(page);
});

test("rest timer ends with a vibration and 'Rest over'", async ({ page }, info) => {
  const exercise = `E2E Curl ${info.project.name} ${Date.now()}`;
  await page.addInitScript(() => {
    const w = window as unknown as { __vibrations: unknown[] };
    w.__vibrations = [];
    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      value: (pattern: unknown) => {
        w.__vibrations.push(pattern);
        return true;
      },
    });
  });
  await page.clock.install();
  await startEmptyStrength(page);
  const card = await addNewExercise(page, exercise);
  await card.getByLabel("Weight (kg)", { exact: true }).fill("12");
  await clickAndSettle(page, card.getByRole("button", { name: "Add set" }));
  const timer = page.getByTestId("rest-timer");
  await expect(timer).toHaveText(/^Rest \d:\d\d$/);
  await page.clock.fastForward("10:30");
  await expect(timer).toHaveText("Rest over");
  expect(await page.evaluate(() => (window as unknown as { __vibrations: unknown[] }).__vibrations.length)).toBe(1);

  await page.getByRole("button", { name: "Delete workout" }).click();
  await page.waitForURL((url) => url.pathname === "/");
});
