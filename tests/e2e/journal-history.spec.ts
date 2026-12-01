import { expect, test, type Page, type TestInfo } from "@playwright/test";

/**
 * Journal, habits, trackers and History (FR-JRNL-3/4/5, FR-HAB-2/3, FR-HIST-3/4/5). Every viewport and other
 * slices share one test owner and one "today", so each test makes uniquely named data and never assumes counts.
 */

test.describe.configure({ timeout: 120_000 });

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(0);
}

/** Resolves when the next server action round trip (result plus refreshed page data) has finished. */
async function serverAction(page: Page) {
  const response = await page.waitForResponse(
    (r) => r.request().method() === "POST" && !!r.request().headers()["next-action"],
  );
  await response.finished();
  return response;
}

/** A search-friendly unique word (letters and digits only, so the 'simple' parser keeps it whole). */
function token(info: TestInfo, prefix: string) {
  return `${prefix}${info.project.name.replace(/[^a-z0-9]/gi, "")}${Date.now().toString(36)}`.toLowerCase();
}

const PROJECT_DAY: Record<string, string> = {
  "iphone-15": "2020-02-10",
  "pixel-7": "2020-02-11",
  ipad: "2020-02-12",
  desktop: "2020-02-13",
};

const dialog = (page: Page) => page.getByRole("dialog");

async function todayDate(page: Page) {
  await page.goto("/history");
  const href = await page.locator('a[aria-current="date"]').getAttribute("href");
  return href!.replace("/day/", "");
}

test("Tags on tasks and days, verdicts, search and filters", async ({ page }, info) => {
  const word = token(info, "zq");
  const verdictWord = token(info, "vw");
  const tag = `e2e-${token(info, "t")}`;
  const title = `Pack bags ${word}`;
  const past = PROJECT_DAY[info.project.name] ?? "2020-02-14";
  const today = await todayDate(page);

  // Today: add a task, then tag it in the task sheet (created on the fly).
  await page.goto("/");
  const tasks = page.getByRole("region", { name: "Tasks" });
  await tasks.getByRole("button", { name: "Add task" }).click();
  await dialog(page).getByLabel("Task", { exact: true }).fill(title);
  let saved = serverAction(page);
  await dialog(page).getByRole("button", { name: "Add task" }).click();
  await saved;
  await expect(dialog(page)).toHaveCount(0);
  const row = tasks.getByRole("listitem").filter({ hasText: title });
  await row.getByRole("button", { name: `Open ${title}` }).click();
  const tagInput = dialog(page).getByRole("combobox");
  await tagInput.fill(`#${tag}`);
  await expect(dialog(page).getByRole("option", { name: `Create #${tag}` })).toBeVisible();
  saved = serverAction(page);
  await tagInput.press("Enter");
  await saved;
  await expect(dialog(page).getByRole("button", { name: `Remove tag ${tag}` })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(row).toContainText(`#${tag}`);

  // Reflect: verdict fields exist; tag today with the same tag via autocomplete.
  await page.goto("/reflect");
  await expect(page.locator('form[data-hydrated="true"]')).toBeVisible();
  await expect(page.getByLabel("What worked")).toBeVisible();
  await expect(page.getByLabel("What didn’t", { exact: true })).toBeVisible();
  const dayTags = page.getByRole("region", { name: "Day tags" });
  await dayTags.getByRole("combobox").fill(tag.slice(0, -2));
  const suggestion = dayTags.getByRole("option", { name: `#${tag}` });
  await expect(suggestion).toBeVisible();
  saved = serverAction(page);
  await suggestion.click();
  await saved;
  await expect(dayTags.getByRole("button", { name: `Remove tag ${tag}` })).toBeVisible();
  await expectNoHorizontalScroll(page);

  // A past day: verdict with Markdown, saved through the Day view edit mode.
  await page.goto(`/day/${past}?edit=1`);
  // Wait for hydration: text typed into the controlled form before it would be replaced.
  await page.waitForLoadState("networkidle");
  await page.getByLabel("What worked").fill(`**Slept early** ${verdictWord}`);
  await expect(page.getByLabel("What worked")).toHaveValue(`**Slept early** ${verdictWord}`);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(new RegExp(`/day/${past}$`));
  const reflection = page.getByRole("region", { name: "Reflection & notes" });
  await expect(reflection.locator("strong", { hasText: "Slept early" })).toBeVisible();

  // History filter by tag: today matches (via the day tag and the task tag).
  await page.goto(`/history?tag=${tag}`);
  await expect(page.locator(`[data-date="${today}"]`)).toHaveAttribute("data-match", "true");
  await expect(page.getByRole("heading", { name: "1 matching day" })).toBeVisible();
  await expectNoHorizontalScroll(page);

  // Search: the task title, highlighted, grouped under today.
  await page.goto("/history");
  await page.getByRole("searchbox", { name: "Search history" }).fill(word);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`q=${word}`));
  const group = page.locator(`[data-result-date="${today}"]`);
  await expect(group.locator("mark", { hasText: word })).toBeVisible();
  await expect(group).toContainText("Task");

  // Search the verdict, narrowed by date range.
  await page.goto(`/history?q=${verdictWord}&from=${past}&to=${past}`);
  await expect(page.locator(`[data-result-date="${past}"]`).locator("mark", { hasText: verdictWord })).toBeVisible();
  await page.goto(`/history?q=${verdictWord}&from=${today}`);
  await expect(page.getByText(`Nothing found for “${verdictWord}”`)).toBeVisible();

  // Settings → Tags: two uses, rename, delete with undo toast.
  await page.goto("/settings/tags");
  const item = page.getByRole("listitem").filter({ hasText: `#${tag}` });
  await expect(item).toContainText("2 items");
  await item.getByRole("button", { name: "Edit tag" }).click();
  await dialog(page).getByLabel("Name").fill(`${tag}-renamed`);
  await dialog(page).getByRole("button", { name: "Save" }).click();
  const renamed = page.getByRole("listitem").filter({ hasText: `#${tag}-renamed` });
  await expect(renamed).toBeVisible();
  await renamed.getByRole("button", { name: "Delete tag" }).click();
  await expect(page.getByText("Tag deleted")).toBeVisible();
  await expect(renamed).toHaveCount(0);
});

test("Custom trackers and a numeric habit on Today and the Day view", async ({ page }, info) => {
  const id = token(info, "");
  const yesNo = `Meditated ${id}`;
  const water = `Water ${id}`;
  const habit = `Read ${id}`;

  await page.goto("/settings/trackers");
  for (const [name, type, unit] of [
    [yesNo, "yes_no", null],
    [water, "number", "L"],
  ] as const) {
    await page.getByRole("button", { name: "Add tracker" }).click();
    await dialog(page).getByLabel("Name").fill(name);
    await dialog(page).getByLabel("Type").selectOption(type);
    if (unit) await dialog(page).getByLabel("Unit (optional)").fill(unit);
    await dialog(page).getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: name })).toBeVisible();
  }
  await expectNoHorizontalScroll(page);

  await page.goto("/settings/habits");
  await page.getByRole("button", { name: "Add habit" }).click();
  await dialog(page).getByLabel("Name").fill(habit);
  await dialog(page).getByLabel("Daily target (optional)").fill("20 min");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: habit })).toBeVisible();

  // Today: set tracker values (optimistic) and log the habit amount.
  await page.goto("/");
  const trackers = page.getByRole("region", { name: "Trackers" });
  const yes = trackers.getByRole("radio", { name: `${yesNo}: yes` });
  let saved = serverAction(page);
  await yes.click();
  await expect(yes).toHaveAttribute("aria-checked", "true");
  await saved;
  const waterInput = trackers.getByLabel(water, { exact: true });
  await waterInput.fill("2.5");
  saved = serverAction(page);
  await waterInput.press("Enter");
  await saved;

  const chip = page.getByRole("region", { name: "Habits" }).getByRole("button", { name: new RegExp(habit) });
  await expect(chip).toHaveAttribute("aria-pressed", "false");
  await chip.click();
  await dialog(page).getByLabel("Amount (min)").fill("25");
  saved = serverAction(page);
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await saved;
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await expect(chip).toContainText("25 / 20 min");
  await expectNoHorizontalScroll(page);

  await page.reload();
  await expect(trackers.getByRole("radio", { name: `${yesNo}: yes` })).toHaveAttribute("aria-checked", "true");
  await expect(trackers.getByLabel(water, { exact: true })).toHaveValue("2.5");
  await expect(chip).toHaveAttribute("aria-pressed", "true");

  // Day view shows the values.
  const today = await todayDate(page);
  await page.goto(`/day/${today}`);
  const dayTrackers = page.getByRole("region", { name: "Trackers" });
  await expect(dayTrackers.locator(`[data-tracker="${water}"] dd`)).toHaveText("2.5 L");
  await expect(dayTrackers.locator(`[data-tracker="${yesNo}"] dd`)).toHaveText("Yes");
  await expect(page.getByRole("region", { name: "Mood & habits" })).toContainText("25 / 20 min");

  // Clean up: tap Yes again to clear, then delete the trackers and the habit.
  await page.goto("/");
  saved = serverAction(page);
  await trackers.getByRole("radio", { name: `${yesNo}: yes` }).click();
  await saved;
  await expect(trackers.getByRole("radio", { name: `${yesNo}: yes` })).toHaveAttribute("aria-checked", "false");
  await page.goto("/settings/trackers");
  for (const name of [yesNo, water]) {
    await page.getByRole("listitem").filter({ hasText: name }).getByRole("button", { name: "Delete tracker" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: name })).toHaveCount(0);
  }
  await page.goto("/settings/habits");
  await page.getByRole("listitem").filter({ hasText: habit }).getByRole("button", { name: "Delete habit" }).click();
  await expect(page.getByText("Habit deleted")).toBeVisible();
});

test("Meal photo gallery and filters fit a 360px phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/history/photos");
  await expect(page.getByRole("heading", { level: 1, name: "Meal photos" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Next month" })).toHaveAttribute("aria-disabled", "true");
  await expectNoHorizontalScroll(page);
  await page.getByRole("link", { name: "Previous month" }).click();
  await expect(page).toHaveURL(/\/history\/photos\?month=\d{4}-\d{2}$/);
  await expect(page.getByRole("link", { name: "Next month" })).toBeVisible();
  await expectNoHorizontalScroll(page);

  await page.goto("/history?gym=yes&moodMin=4");
  await expect(page.getByText("Gym days · Mood 4–5")).toBeVisible();
  await expect(page.locator('select[name="gym"]')).toHaveValue("yes");
  await expectNoHorizontalScroll(page);
  // Month navigation keeps the filters.
  await page.getByRole("link", { name: "Previous month" }).click();
  await expect(page).toHaveURL(/gym=yes&moodMin=4&month=\d{4}-\d{2}/);
});
