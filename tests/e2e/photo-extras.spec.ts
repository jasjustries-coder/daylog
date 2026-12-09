import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { localSupabase } from "./local-env";

const PHOTO = join(__dirname, "fixtures", "meal.jpg");

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(0);
}

/** Service-role client on the LOCAL stack, only to find this run's photo and check storage cleanup. */
function admin() {
  const sb = localSupabase();
  return createClient(sb.apiUrl, sb.secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * A PNG with dimensions unique to this run. Runs on other viewports add day photos to the same day at the same
 * time; the stored width × height (kept as is below 1600 px) tells this run's photo apart.
 */
async function uniquePng(page: Page, width: number, height: number): Promise<Buffer> {
  const dataUrl = await page.evaluate(
    ([w, h]) => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#f4a261";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#2a9d8f";
      ctx.fillRect(w / 4, h / 4, w / 2, h / 2);
      return canvas.toDataURL("image/png");
    },
    [width, height] as const,
  );
  return Buffer.from(dataUrl.split(",")[1]!, "base64");
}

test("photo of the day: quick add, caption, Day view, gallery filter, delete with undo", async ({ page }, info) => {
  test.slow();
  const db = admin();
  const width = 400 + Math.floor(Math.random() * 800);
  const height = 300 + (Date.now() % 500);
  const caption = `E2E sunset ${info.project.name} ${Date.now()}`;

  // 1. Camera first from the quick-add sheet: the photo goes to today's day.
  await page.goto("/");
  const png = await uniquePng(page, width, height);
  await page.getByRole("button", { name: "Quick add" }).click();
  await page
    .getByRole("dialog", { name: "Quick add" })
    .locator('[data-quick-add="photo"] input[type="file"]')
    .setInputFiles({ name: "moment.png", mimeType: "image/png", buffer: png });
  await expect(page.getByText("Photo of the day added")).toBeVisible();

  let photoId = "";
  await expect
    .poll(
      async () => {
        const { data } = await db
          .from("photos")
          .select("id")
          .eq("entity_type", "day")
          .eq("width", width)
          .eq("height", height)
          .is("deleted_at", null);
        photoId = data?.[0]?.id ?? "";
        return photoId;
      },
      { timeout: 30_000 },
    )
    .not.toBe("");

  // 2. It shows on Today's Day photo card; add a caption.
  const card = page.getByRole("region", { name: "Day photo" });
  const tile = card.locator(`[data-photo-id="${photoId}"]`);
  await expect(async () => {
    if (!(await tile.isVisible())) await page.reload();
    await expect(tile).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await expectNoHorizontalScroll(page);
  await tile.getByRole("button", { name: "Open photo" }).click();
  const sheet = page.getByRole("dialog", { name: "Day photo" });
  await expect(sheet.getByRole("img")).toBeVisible();
  await sheet.getByLabel("Caption (optional)").fill(caption);
  await sheet.getByRole("button", { name: "Save caption" }).click();
  await expect(page.getByText("Caption saved")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tile).toContainText(caption);

  // 3. Day view and the gallery (Day photos filter; not under Meals).
  const { data: row } = await db
    .from("photos")
    .select("entity_id, storage_path, thumb_path")
    .eq("id", photoId)
    .single();
  const { data: day } = await db.from("days").select("date").eq("id", row!.entity_id).single();
  await page.goto(`/day/${day!.date}`);
  await expect(page.getByRole("region", { name: "Day photos" }).locator(`[data-photo-id="${photoId}"]`)).toContainText(
    caption,
  );
  await page.goto(`/history/photos?month=${day!.date.slice(0, 7)}&kind=day`);
  await expect(page.getByRole("link", { name: "Day photos" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: new RegExp(caption) })).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.getByRole("link", { name: "Meals", exact: true }).click();
  await expect(page).toHaveURL(/kind=meal/);
  await expect(page.getByRole("link", { name: new RegExp(caption) })).toHaveCount(0);

  // 4. Delete with Undo, then for good: the row and both files go.
  await page.goto("/");
  await tile.getByRole("button", { name: "Delete photo" }).click();
  await expect(tile).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(tile).toBeVisible();
  await tile.getByRole("button", { name: "Delete photo" }).click();
  await expect(tile).toHaveCount(0);
  await expect
    .poll(async () => (await db.from("photos").select("id").eq("id", photoId)).data?.length, { timeout: 15_000 })
    .toBe(0);
  const folder = row!.storage_path.slice(0, row!.storage_path.lastIndexOf("/"));
  const { data: files } = await db.storage.from("photos").list(folder, { limit: 1000 });
  const names = (files ?? []).map((f) => `${folder}/${f.name}`);
  expect(names).not.toContain(row!.storage_path);
  expect(names).not.toContain(row!.thumb_path);
});

test("meal photo suggestions: review, edit, untick, add; nothing saved on dismiss", async ({ page }) => {
  test.slow();

  // Settings shows the privacy note and the switch (on, since the server has a key).
  await page.goto("/settings/profile");
  await expect(page.getByText("photos are sent to Google")).toBeVisible();
  await expect(page.getByRole("switch", { name: "Suggest items from meal photos" })).toBeChecked();

  // 1. Camera-first meal: once the photo is uploaded, suggestions arrive by themselves.
  await page.goto("/");
  await page.getByRole("button", { name: "Quick add" }).click();
  await page
    .getByRole("dialog", { name: "Quick add" })
    .locator('[data-quick-add="meal"] input[type="file"]')
    .setInputFiles(PHOTO);
  await page.waitForURL(/\/meal\/[0-9a-f-]{36}$/);
  const mealPath = new URL(page.url()).pathname;
  const rows = page.getByTestId("suggestion-row");
  await expect(rows).toHaveCount(3, { timeout: 30_000 });
  await expectNoHorizontalScroll(page);

  // 2. Review: the unsure item starts unticked; edit one amount; nothing is saved yet.
  await expect(page.getByRole("checkbox", { name: "Add E2E mystery chutney" })).not.toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Add E2E phulka" })).toBeChecked();
  await expect(page.getByTestId("meal-total-kcal")).toHaveText("0");
  await page.getByLabel("E2E moong dal kcal").fill("160");
  await page.getByRole("button", { name: "Add 2 items" }).click();
  await expect(page.getByText("Added 2 items")).toBeVisible();

  const items = page.getByTestId("meal-item");
  await expect(items.filter({ hasText: "E2E phulka (2 pieces)" }).getByTestId("meal-item-kcal")).toHaveText("180");
  await expect(items.filter({ hasText: "E2E moong dal (1 katori)" }).getByTestId("meal-item-kcal")).toHaveText("160");
  await expect(items.filter({ hasText: "E2E mystery chutney" })).toHaveCount(0);
  await expect(page.getByTestId("meal-total-kcal")).toHaveText("340");

  // 3. The button asks again; a 60 g "How much?" hint re-estimates (the stand-in answers differently when the
  // prompt carries it); Dismiss saves nothing.
  const hint = page.getByTestId("portion-hint");
  await expect(hint.getByLabel("Amount")).toHaveAttribute("inputmode", "decimal");
  await page.getByRole("button", { name: "Suggest items from photo" }).click();
  await expect(rows).toHaveCount(3);
  await hint.getByLabel("Amount").fill("60");
  await expect(hint.getByLabel("Unit")).toHaveValue("g");
  await page.getByRole("button", { name: "Re-estimate" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first().getByLabel("Item name")).toHaveValue("E2E hintgrill tikka");
  await expect(page.getByLabel("E2E hintgrill tikka kcal")).toHaveValue("99");
  await expect(rows.first()).toContainText("60 g");
  await expectNoHorizontalScroll(page);
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(rows).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("meal-total-kcal")).toHaveText("340");

  // Clean up this run's meal (its photo files go with it after the undo window).
  await page.getByRole("button", { name: "Delete meal" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await expect(page.locator(`a[href="${mealPath}"]`)).toHaveCount(0);
});
