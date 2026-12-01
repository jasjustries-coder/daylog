import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { localSupabase } from "./local-env";
import { nextServerAction } from "./server-actions";

const PHOTO = join(__dirname, "fixtures", "meal.jpg");

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(0);
}

/** Service-role client on the LOCAL stack, only to check storage cleanup from outside the app. */
function admin() {
  const sb = localSupabase();
  return createClient(sb.apiUrl, sb.secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

const food = (page: Page) => page.getByRole("region", { name: "Food" });

test("meal with photo, My Foods item scaled ×1.5, totals, delete with undo", async ({ page }, info) => {
  test.slow();
  const name = `E2E rice ${info.project.name} ${Date.now()}`;

  // 1. A food in My Foods (FR-FOOD-3).
  await page.goto("/settings/foods");
  await page.getByRole("button", { name: "Add food" }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("kcal").fill("200");
  await page.getByLabel("Protein (g)").fill("10");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: name })).toBeVisible();

  // 2. Camera first from the quick-add sheet (FR-FOOD-4): pick a photo, land on the new meal.
  await page.goto("/");
  await page.getByRole("button", { name: "Quick add" }).click();
  await page
    .getByRole("dialog", { name: "Quick add" })
    .locator('[data-quick-add="meal"] input[type="file"]')
    .setInputFiles(PHOTO);
  await page.waitForURL(/\/meal\/[0-9a-f-]{36}$/);
  const mealPath = new URL(page.url()).pathname;

  // The photo compresses and uploads in the background, then the server copy replaces the local preview.
  await expect(page.getByRole("button", { name: "Open photo" })).toBeVisible({ timeout: 30_000 });
  await expectNoHorizontalScroll(page);

  // 3. One tap from My Foods, then scale ×1.5.
  await page.getByRole("button", { name: "My Foods" }).click();
  const picker = page.getByRole("dialog", { name: "My Foods" });
  await picker.getByLabel("Search My Foods").fill(name);
  await picker.getByRole("button", { name: new RegExp(name) }).click();
  const item = page.getByTestId("meal-item").filter({ hasText: name });
  await expect(item.getByTestId("meal-item-kcal")).toHaveText("200");
  await expect(item.getByRole("button", { name: "×1", exact: true })).toBeEnabled();
  // Wait for the scale server action itself (its arguments carry 1.5), not just any request.
  const scaled = nextServerAction(page, "1.5");
  await item.getByRole("button", { name: "×1.5" }).click();
  await expect(item.getByTestId("meal-item-kcal")).toHaveText("300");
  await expect(page.getByTestId("meal-total-kcal")).toHaveText("300");
  await expect(page.getByTestId("meal-total-protein")).toHaveText("15");

  // Persisted: the copied, scaled values survive a reload.
  await scaled;
  await page.reload();
  await expect(item.getByTestId("meal-item-kcal")).toHaveText("300");
  await expect(item.getByRole("button", { name: "×1.5" })).toHaveAttribute("aria-pressed", "true");

  // 4. Today: the meal row has the thumbnail and 300 kcal; the day total includes it (FR-FOOD-7).
  await page.goto("/");
  const row = food(page).locator(`a[href="${mealPath}"]`);
  await expect(row.locator("img")).toBeVisible();
  await expect(row).toContainText("300");
  await expect(food(page).getByText("Burned (estimate)")).toBeVisible();
  // Other runs log meals at the same time, and the day total and the meal rows are read by separate queries, so
  // one render can straddle another run's write. Compare them within a render, reloading until a quiet moment.
  await expect(async () => {
    const { total, rows } = await page.evaluate(() => {
      const region = document.querySelector('[aria-labelledby="food-title"]')!;
      const total = Number(region.querySelector('[data-testid="food-calories"]')!.textContent);
      const rows = [...region.querySelectorAll('ul[aria-label="Meals today"] a')].map((a) =>
        Number(a.querySelector('[data-testid="meal-row-kcal"]')!.textContent),
      );
      return { total, rows };
    });
    try {
      expect(total).toBeGreaterThanOrEqual(300);
      expect(Math.abs(total - rows.reduce((a, b) => a + b, 0))).toBeLessThanOrEqual(rows.length);
    } catch (error) {
      await page.reload();
      await expect(food(page).getByText("Burned (estimate)")).toBeVisible();
      throw error;
    }
  }).toPass({ timeout: 20_000 });
  await expectNoHorizontalScroll(page);

  // 5. Delete with undo, then delete for good.
  await row.click();
  await page.waitForURL(mealPath);
  await page.getByRole("button", { name: "Delete meal" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await expect(row).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Meal restored")).toBeVisible();
  await expect(row).toBeVisible();

  // Delete for good: once the undo window passes, the photo files and rows are removed (PRD §5 Storage).
  const mealId = mealPath.split("/").pop()!;
  const db = admin();
  const { data: stored } = await db.from("photos").select("storage_path, thumb_path").eq("entity_id", mealId);
  expect(stored).toHaveLength(1);
  const { storage_path: full, thumb_path: thumb } = stored![0]!;
  expect(full).toMatch(/^[0-9a-f-]{36}\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.(webp|jpg)$/);
  expect(thumb).toBe(full.replace(/\.(webp|jpg)$/, "_thumb.$1"));

  await row.click();
  await page.waitForURL(mealPath);
  await page.getByRole("button", { name: "Delete meal" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await expect(row).toHaveCount(0);
  await expect
    .poll(async () => (await db.from("photos").select("id").eq("entity_id", mealId)).data?.length, {
      timeout: 15_000,
    })
    .toBe(0);
  const folder = full.slice(0, full.lastIndexOf("/"));
  const { data: files } = await db.storage.from("photos").list(folder, { limit: 1000 });
  const names = (files ?? []).map((f) => `${folder}/${f.name}`);
  expect(names).not.toContain(full);
  expect(names).not.toContain(thumb);
});

test("a meal without a photo, custom item and details", async ({ page }) => {
  await page.goto("/");
  await food(page).getByRole("button", { name: "Without photo" }).click();
  await page.waitForURL(/\/meal\/[0-9a-f-]{36}$/);

  await page.getByRole("button", { name: "Custom item" }).click();
  const sheet = page.getByRole("dialog", { name: "Custom item" });
  await sheet.getByLabel("Name").fill("Banana");
  await sheet.getByLabel("kcal").fill("105");
  await sheet.getByLabel("Protein (g)").fill("1.3");
  await sheet.getByRole("button", { name: "Add item" }).click();
  await expect(page.getByTestId("meal-item").filter({ hasText: "Banana" })).toBeVisible();
  await expect(page.getByTestId("meal-total-kcal")).toHaveText("105");

  await page.getByLabel("Meal", { exact: true }).selectOption("snack");
  await page.getByLabel("Time (24 h)").fill("1630");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("Meal saved")).toBeVisible();
  await expect(page.getByLabel("Time (24 h)")).toHaveValue("16:30");
  await expect(page.getByRole("heading", { level: 1, name: "Snack" })).toBeVisible();
  await expectNoHorizontalScroll(page);

  // Clean up.
  await page.getByRole("button", { name: "Delete meal" }).click();
  await page.waitForURL((url) => url.pathname === "/");
});
