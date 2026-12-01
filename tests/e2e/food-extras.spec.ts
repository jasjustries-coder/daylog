import { randomInt } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_OWNER_EMAIL, localSupabase } from "./local-env";

/**
 * Open Food Facts search (FR-FOOD-5) against the local fixture server (tests/e2e/off-fixture-server.mjs, via
 * OFF_BASE_URL), and the water tracker (FR-FOOD-6). Fixture names and barcodes are derived from each query, so
 * the viewports running in parallel never see each other's saved foods.
 */

test.beforeAll(async () => {
  const sb = localSupabase();
  const admin = createClient(sb.apiUrl, sb.secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const owner = data.users.find((u) => u.email === E2E_OWNER_EMAIL);
  if (!owner) throw new Error("test owner missing");
  await admin.from("profiles").update({ water_target_ml: 3000 }).eq("id", owner.id).is("water_target_ml", null);
});

const food = (page: Page) => page.getByRole("region", { name: "Food" });

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(0);
}

async function clickAndSettle(page: Page, target: Locator) {
  const response = page.waitForResponse((r) => r.request().method() === "POST");
  await target.click();
  await (await response).finished();
}

async function openSearch(page: Page) {
  await page.getByRole("button", { name: "Search foods or barcode" }).click();
  const sheet = page.getByRole("dialog", { name: "Search foods" });
  await expect(sheet).toBeVisible();
  return sheet;
}

test("Open Food Facts: search by name, add per 100 g, save per serving to My Foods, barcode lookup", async ({
  page,
}, info) => {
  test.slow();
  const query = `oats${info.project.name.replace(/\W/g, "")}${Date.now()}`;
  const barcode = `2${String(randomInt(0, 1e12)).padStart(12, "0")}`;

  await page.goto("/");
  await food(page).getByRole("button", { name: "Without photo" }).click();
  await page.waitForURL(/\/meal\/[0-9a-f-]{36}$/);

  // Name search: fixture products, values per 100 g or per serving.
  let sheet = await openSearch(page);
  await sheet.getByLabel("Name", { exact: true }).fill(query);
  await sheet.getByRole("button", { name: "Search by name" }).click();
  const results = sheet.getByTestId("food-result");
  await expect(results).toHaveCount(3);
  const oats = results.filter({ hasText: `${query} Rolled Oats (Daylog Mills)` });
  await expect(oats).toContainText("Per 100 g");
  await expect(oats).toContainText("379 kcal");
  const bar = results.filter({ hasText: `${query} Oat Protein Bar (Fixture Co)` });
  await expect(bar).toContainText("Per serving (60 g)");
  await expect(bar).toContainText("220 kcal");
  await expectNoHorizontalScroll(page);

  // Add the per-100 g result to the meal.
  await oats.getByRole("button", { name: "Add to meal" }).click();
  await expect(sheet).toBeHidden();
  const items = page.getByTestId("meal-item");
  await expect(items.filter({ hasText: "Rolled Oats" }).getByTestId("meal-item-kcal")).toHaveText("379");

  // Save the per-serving result to My Foods; searching again lists it under My Foods first.
  sheet = await openSearch(page);
  await sheet.getByLabel("Name", { exact: true }).fill(query);
  await sheet.getByRole("button", { name: "Search by name" }).click();
  await clickAndSettle(
    page,
    results.filter({ hasText: "Oat Protein Bar" }).getByRole("button", { name: "Save to My Foods" }),
  );
  await expect(page.getByText(/^Saved “.*Oat Protein Bar \(Fixture Co\)” to My Foods$/).first()).toBeVisible();
  await sheet.getByRole("button", { name: "Search by name" }).click();
  await expect(results).toHaveCount(3);
  await expect(results.first()).toContainText("My Foods");
  await expect(results.first()).toContainText("Oat Protein Bar");

  // Barcode lookup (typed number), added to the meal.
  await sheet.getByLabel("Barcode", { exact: true }).fill(barcode);
  await sheet.getByRole("button", { name: "Look up barcode" }).click();
  await expect(results).toHaveCount(1);
  await expect(results.first()).toContainText(`Bar ${barcode} (Fixture Co)`);
  await results.first().getByRole("button", { name: "Add to meal" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId("meal-total-kcal")).toHaveText("599");

  // Unknown barcode, a too-short barcode and an unreachable server are explained.
  sheet = await openSearch(page);
  await sheet.getByLabel("Barcode", { exact: true }).fill("00001234");
  await sheet.getByRole("button", { name: "Look up barcode" }).click();
  await expect(sheet.getByText("No product with that barcode. Add it as a custom item.")).toBeVisible();
  await sheet.getByLabel("Barcode", { exact: true }).fill("1234");
  await sheet.getByRole("button", { name: "Look up barcode" }).click();
  await expect(sheet.getByRole("alert")).toHaveText("A barcode has 8 to 14 digits");
  await sheet.getByLabel("Name", { exact: true }).fill(`offline ${query}`);
  await sheet.getByRole("button", { name: "Search by name" }).click();
  await expect(sheet.getByText("Nothing in My Foods, and Open Food Facts could not be reached.")).toBeVisible();
  await expect(page.getByText(/Open Food Facts is not answering right now/).first()).toBeVisible();
  await page.keyboard.press("Escape");

  // Clean up: the meal goes (the saved food stays in My Foods with its barcode).
  await page.getByRole("button", { name: "Delete meal" }).click();
  await page.waitForURL((url) => url.pathname === "/");
});

test("water: +250 ml and back on Today, and from quick add with undo", async ({ page }, info) => {
  await page.goto("/");
  const water = food(page).getByRole("group", { name: "Water" });
  await expect(water).toBeVisible();
  await expect(water.getByRole("button", { name: "Add 250 ml water" })).toBeVisible();
  await expectNoHorizontalScroll(page);
  // Water is one number per day shared by every viewport; only one project changes it so the sums are exact.
  if (info.project.name !== "pixel-7") return;

  const amount = water.getByTestId("water-ml");
  const start = Number(await amount.textContent());
  await clickAndSettle(page, water.getByRole("button", { name: "Add 250 ml water" }));
  await expect(amount).toHaveText(String(start + 250));
  await page.reload();
  await expect(amount).toHaveText(String(start + 250));
  await clickAndSettle(page, water.getByRole("button", { name: "Remove 250 ml water" }));
  await expect(amount).toHaveText(String(start));

  // Quick add → Water: two taps, with an Undo.
  await page.getByRole("button", { name: "Quick add" }).click();
  await clickAndSettle(page, page.getByRole("dialog", { name: "Quick add" }).locator('[data-quick-add="water"]'));
  await expect(page.getByText("Added 250 ml water").first()).toBeVisible();
  await expect(page.getByText(`${start + 250} / `).first()).toBeVisible();
  await clickAndSettle(page, page.getByRole("button", { name: "Undo" }));
  await page.reload();
  await expect(amount).toHaveText(String(start));
});
