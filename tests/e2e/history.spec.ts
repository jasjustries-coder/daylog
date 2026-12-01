import { expect, test, type Page } from "@playwright/test";
import { nextServerAction } from "./server-actions";

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(0);
}

const PROJECT_DAY: Record<string, string> = {
  "iphone-15": "2020-01-13",
  "pixel-7": "2020-01-14",
  ipad: "2020-01-15",
  desktop: "2020-01-16",
};

test("Today: metrics via quick-add, habit toggle, score ring", async ({ page }, info) => {
  test.slow(); // several Today renders and reloads; the shared owner's today grows with every run
  const habit = `E2E hist ${info.project.name} ${Date.now()}`;
  await page.goto("/settings/habits");
  await page.getByRole("button", { name: "Add habit" }).click();
  await page.getByLabel("Name").fill(habit);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: habit })).toBeVisible();

  await page.goto("/");
  await expect(page.getByRole("img", { name: /^Day score/ })).toBeVisible();

  // Quick-add → Metric opens the body metrics sheet.
  await page.getByRole("button", { name: "Quick add" }).click();
  await page.locator('[data-quick-add="metric"]').click();
  const sheet = page.getByRole("dialog", { name: "Body metrics" });
  // The quick-add link navigates to Today with ?log=metric, which re-renders the page before the sheet opens.
  await expect(sheet).toBeVisible({ timeout: 15_000 });
  // Every viewport runs this at once against the same day, so all write the same values.
  const steps = "8123";
  await sheet.getByLabel("Weight (kg)").fill("72.4");
  await sheet.getByLabel("Steps").fill(steps);
  await sheet.getByLabel("Sleep (hours)").fill("7.5");
  await sheet.getByLabel("Sleep quality").selectOption("4");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  const body = page.getByRole("region", { name: "Body" });
  await expect(body).toContainText("72.4 kg");
  await expect(body).toContainText(Number(steps).toLocaleString("en-IN"));
  await expectNoHorizontalScroll(page);

  // Habit chip toggles instantly and persists.
  const chip = page.getByRole("region", { name: "Habits" }).getByRole("button", { name: habit });
  await expect(chip).toHaveAttribute("aria-pressed", "false");
  let toggled = nextServerAction(page);
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await toggled;
  // The quick-add link opened the sheet with ?log=metric; reloading before the app drops it reopens the sheet.
  await expect(page).not.toHaveURL(/[?&]log=metric/, { timeout: 15_000 });
  await page.reload();
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("img", { name: /^Day score \d+ out of 100$/ })).toBeVisible();

  // Clean up: uncheck and delete the habit.
  toggled = nextServerAction(page);
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "false");
  await toggled;
  await page.goto("/settings/habits");
  await page.getByRole("listitem").filter({ hasText: habit }).getByRole("button", { name: "Delete habit" }).click();
  await expect(page.getByText("Habit deleted")).toBeVisible();
});

test("History: current month with today marked, day view, previous month", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText(/^Today ·/)).toBeVisible();

  await page.goto("/history");
  await expect(page.getByRole("heading", { level: 1, name: "History" })).toBeVisible();
  const monthTitle = page.locator("#month-title");
  const current = (await monthTitle.textContent())?.trim() ?? "";
  expect(current).toMatch(/^[A-Z][a-z]+ \d{4}$/);
  const todayCell = page.locator('a[aria-current="date"]');
  await expect(todayCell).toHaveCount(1);
  await expect(todayCell).toHaveAttribute("aria-label", /, today$/);
  await expect(page.getByRole("link", { name: "Next month" })).toHaveAttribute("aria-disabled", "true");
  await expectNoHorizontalScroll(page);

  await todayCell.click();
  await expect(page).toHaveURL(/\/day\/\d{4}-\d{2}-\d{2}$/);
  // The day view streams in; with every viewport running at once it can take longer than the default 5 s.
  await expect(page.getByRole("region", { name: "Plan vs actual" })).toBeVisible({ timeout: 15_000 });
  for (const name of [
    "Plan vs actual",
    "Time worked",
    "Workout",
    "Meals",
    "Body",
    "Mood & habits",
    "Reflection & notes",
  ]) {
    await expect(page.getByRole("region", { name })).toBeVisible();
  }
  await expect(page.getByRole("link", { name: "Edit" })).toHaveAttribute("href", "/");
  await expectNoHorizontalScroll(page);

  await page.goto("/history");
  await page.getByRole("link", { name: "Previous month" }).click();
  await expect(monthTitle).not.toHaveText(current);
  await expect(page).toHaveURL(/month=\d{4}-\d{2}/);
  await expect(page.locator('a[aria-current="date"]')).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Next month" })).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test("Day view: edit a past day, future and invalid dates", async ({ page }, info) => {
  const date = PROJECT_DAY[info.project.name] ?? "2020-01-17";
  const mood = String(1 + (Date.now() % 5));
  await page.goto(`/day/${date}?edit=1`);
  await expect(page.getByRole("form", { name: "Edit day" })).toBeVisible();
  await page.getByLabel("Mood").selectOption(mood);
  await page.getByLabel("Sleep (hours)").fill("6.25");
  await page.getByLabel("What went well").fill(`Line one\nLine two ${info.project.name}`);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(new RegExp(`/day/${date}$`));
  await expect(page.getByRole("region", { name: "Mood & habits" })).toContainText(`${mood}/5`);
  await expect(page.getByRole("region", { name: "Body" })).toContainText("6.25 h");
  await expect(page.getByRole("region", { name: "Reflection & notes" })).toContainText(`Line two ${info.project.name}`);
  await expect(page.getByRole("link", { name: "Edit" })).toHaveAttribute("href", `/day/${date}?edit=1`);
  await expectNoHorizontalScroll(page);

  await page.goto("/day/2099-01-01");
  await expect(page.getByText("This day hasn't happened yet")).toBeVisible();
  await page.goto("/day/2026-02-30");
  await expect(page.getByText("That isn't a date")).toBeVisible();
});

test("History and Day view fit a 360px phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/history");
  await expect(page.locator('a[aria-current="date"]')).toBeVisible();
  const box = await page.locator('a[aria-current="date"]').boundingBox();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
  await expectNoHorizontalScroll(page);
  await page.locator('a[aria-current="date"]').click();
  await expect(page.getByRole("region", { name: "Plan vs actual" })).toBeVisible({ timeout: 15_000 });
  await expectNoHorizontalScroll(page);
});
