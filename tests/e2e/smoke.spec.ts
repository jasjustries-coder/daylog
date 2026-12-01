import { expect, test, type Locator, type Page } from "@playwright/test";

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(0);
}

const nav = (page: Page) => page.getByRole("navigation", { name: "Main" });

test("Today renders, nav works, quick-add opens", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText(/^Today ·/)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Tasks" })).toBeVisible();
  await expectNoHorizontalScroll(page);

  const tabs: [string, string][] = [
    ["Plan", "Plan tomorrow"],
    ["History", "History"],
    ["Insights", "Insights"],
    ["More", "More"],
  ];
  for (const [tab, heading] of tabs) {
    await nav(page).getByRole("link", { name: tab }).click();
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(nav(page).getByRole("link", { name: tab })).toHaveAttribute("aria-current", "page");
    await expectNoHorizontalScroll(page);
  }

  await nav(page).getByRole("link", { name: "Today" }).click();
  await expect(page.getByText(/^Today ·/)).toBeVisible();

  await page.getByRole("button", { name: "Quick add" }).click();
  const sheet = page.getByRole("dialog", { name: "Quick add" });
  await expect(sheet).toBeVisible();
  for (const label of ["Task", "Meal", "Workout", "Note", "Metric"]) {
    await expect(sheet.locator(`[data-quick-add="${label.toLowerCase()}"]`)).toBeVisible();
  }
  await expectNoHorizontalScroll(page);
});

test("no horizontal scroll on any screen", async ({ page }) => {
  const routes = [
    "/reflect",
    "/day/2026-11-30",
    "/settings/profile",
    "/settings/categories",
    "/settings/exercises",
    "/settings/foods",
    "/settings/habits",
    "/settings/install",
  ];
  for (const route of routes) {
    await page.goto(route);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoHorizontalScroll(page);
  }
});

test("default categories are listed in settings", async ({ page }) => {
  await page.goto("/settings/categories");
  for (const name of ["Work", "Health", "Learning", "Personal", "Errands"]) {
    await expect(page.getByText(name, { exact: true })).toBeVisible();
  }
});

test("PWA files load without a session", async ({ request }) => {
  const manifest = await request.get("/manifest.webmanifest", { headers: { cookie: "" } });
  expect(manifest.ok()).toBe(true);
  expect((await manifest.json()).display).toBe("standalone");
  for (const path of ["/sw.js", "/icons/192", "/icons/512", "/icons/maskable-512", "/offline"]) {
    const res = await request.get(path, { headers: { cookie: "" }, maxRedirects: 0 });
    expect(res.status(), path).toBe(200);
  }
});

test("settings library: add, delete with undo", async ({ page }, info) => {
  const name = `E2E habit ${info.project.name} ${Date.now()}`;
  await page.goto("/settings/habits");
  await page.getByRole("button", { name: "Add habit" }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Save" }).click();
  const row = page.getByRole("listitem").filter({ hasText: name });
  await expect(row).toBeVisible();

  // Let the delete finish first, so the Undo response awaited below is the restore's, not the delete's.
  await clickAndSettle(page, row.getByRole("button", { name: "Delete habit" }));
  await expect(row).toHaveCount(0);
  await clickAndSettle(page, page.getByRole("button", { name: "Undo" }));
  await expect(row).toBeVisible();

  // Undo persisted: the habit is still there after a reload.
  await page.reload();
  await expect(row).toBeVisible();

  // Clean up and prove the soft delete persisted too.
  await clickAndSettle(page, row.getByRole("button", { name: "Delete habit" }));
  await expect(page.getByText("Habit deleted")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Habits" })).toBeVisible();
  await expect(row).toHaveCount(0);
});

/** Clicks something that runs a server action and waits until the action's response has fully arrived. */
async function clickAndSettle(page: Page, target: Locator) {
  const response = page.waitForResponse((r) => r.request().method() === "POST");
  await target.click();
  await (await response).finished();
}
