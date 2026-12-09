import { readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { strFromU8, unzipSync } from "fflate";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER_EMAIL, localSupabase } from "./local-env";

/** FR-SET-3/4/5: export JSON + CSV zip (+ photos), merge restore round trip on this test's own rows, usage meter. */

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(0);
}

/** Service-role client on the LOCAL stack, only to create and remove this test's own uniquely named rows. */
function admin() {
  const sb = localSupabase();
  return createClient(sb.apiUrl, sb.secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function ownerId(): Promise<string> {
  const { data, error } = await admin().auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  return data.users.find((u) => u.email === E2E_OWNER_EMAIL)!.id;
}

type Export = {
  format: string;
  version: number;
  schema_version: string;
  exported_at: string;
  counts: Record<string, number>;
  tables: Record<string, { id: string; name?: string }[]>;
};

async function downloadJson(page: Page): Promise<{ data: Export; path: string }> {
  const pending = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download JSON" }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toMatch(/^daylog-export-\d{4}-\d{2}-\d{2}\.json$/);
  const path = await download.path();
  return { data: JSON.parse(readFileSync(path, "utf8")) as Export, path };
}

test("downloads the JSON export, the CSV zip and a photo zip", async ({ page }) => {
  test.slow();
  await page.goto("/settings/data");
  await expect(page.getByRole("heading", { name: "Data", level: 1 })).toBeVisible();

  const { data } = await downloadJson(page);
  expect(data.format).toBe("daylog-export");
  expect(data.version).toBe(2);
  expect(data.schema_version).toMatch(/^\d{14}$/);
  for (const t of ["days", "tasks", "spends", "spend_categories", "trackers", "tags", "taggings", "photos"]) {
    expect(Array.isArray(data.tables[t]), t).toBe(true);
    expect(data.counts[t], t).toBe(data.tables[t]!.length);
  }
  expect(JSON.stringify(data.tables.api_tokens ?? [])).not.toContain("token_hash");

  const pendingCsv = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download CSV (zip)" }).click();
  const csv = await pendingCsv;
  expect(csv.suggestedFilename()).toMatch(/-csv\.zip$/);
  const files = unzipSync(readFileSync(await csv.path()));
  expect(Object.keys(files)).toEqual(expect.arrayContaining(["manifest.json", "days.csv", "spends.csv", "tags.csv"]));
  expect(JSON.parse(strFromU8(files["manifest.json"]!)).version).toBe(2);
  expect(strFromU8(files["days.csv"]!).split("\r\n")[0]).toContain("date");

  const photoLinks = page.getByRole("list", { name: "Photo zips" }).getByRole("link");
  if ((await photoLinks.count()) > 0) {
    await expect(photoLinks.first()).toHaveText(/Photos \w{3} \d{4}.*\(/);
    const pendingPhotos = page.waitForEvent("download");
    await photoLinks.first().click();
    const zip = unzipSync(readFileSync(await (await pendingPhotos).path()));
    expect(Object.keys(zip).length).toBeGreaterThan(0);
  } else {
    await expect(page.getByText("No photos yet.")).toBeVisible();
  }
});

test("restore merges this test's rows back from its own export, then skips them", async ({ page }, info) => {
  test.slow();
  const word = `e2e-import-${Date.now().toString(36)}-${info.project.name.replace(/\W/g, "").toLowerCase()}`;
  const db = admin();
  const uid = await ownerId();
  const cat = await db.from("categories").insert({ user_id: uid, name: word, color: "#64748b" }).select("id").single();
  const tag = await db.from("tags").insert({ user_id: uid, name: word }).select("id").single();
  if (cat.error || tag.error) throw cat.error ?? tag.error;
  const ids = [cat.data.id, tag.data.id];

  try {
    await page.goto("/settings/data");
    const { data } = await downloadJson(page);
    expect(data.tables.categories!.some((c) => c.name === word)).toBe(true);

    // Only this test's rows go back in, so parallel tests and the demo data are never touched.
    const file = {
      ...data,
      tables: {
        categories: data.tables.categories!.filter((c) => c.id === cat.data.id),
        tags: data.tables.tags!.filter((t) => t.id === tag.data.id),
      },
    };
    const path = info.outputPath("restore.json");
    writeFileSync(path, JSON.stringify(file));
    await db.from("categories").delete().eq("id", cat.data.id);
    await db.from("tags").delete().eq("id", tag.data.id);

    const input = page.getByLabel("Export file (.json)");
    await input.setInputFiles(path);
    const preview = page.getByTestId("import-preview");
    await expect(preview.getByText("In this file: 2 rows to restore")).toBeVisible();
    const counts = preview.getByRole("list", { name: "Rows per table" });
    await expect(counts.getByRole("listitem").filter({ hasText: "Categories" })).toContainText("1");
    await expect(counts.getByRole("listitem").filter({ hasText: "Tags" })).toContainText("1");
    await expect(page.getByRole("radio", { name: /Merge/ })).toBeChecked();
    await expectNoHorizontalScroll(page);

    // Replace needs the typed word before its button is enabled.
    await page.getByRole("radio", { name: /Replace all my data/ }).check();
    await expect(page.getByRole("button", { name: "Replace and restore" })).toBeDisabled();
    await page.getByLabel("Type RESTORE to confirm").fill("restore");
    await expect(page.getByRole("button", { name: "Replace and restore" })).toBeDisabled();
    await page.getByRole("radio", { name: /Merge/ }).check();

    await page.getByRole("button", { name: "Restore", exact: true }).click();
    const result = page.getByTestId("import-result");
    await expect(result).toContainText("Restore finished");
    await expect(result).toContainText("Added 2, skipped 0 existing");
    const back = await db.from("categories").select("id, name, user_id").eq("id", cat.data.id).single();
    expect(back.data).toEqual({ id: cat.data.id, name: word, user_id: uid });
    const backTag = await db.from("tags").select("name").eq("id", tag.data.id).single();
    expect(backTag.data?.name).toBe(word);

    // Same file again: every id exists now, so Merge skips both.
    await input.setInputFiles(path);
    await page.getByRole("button", { name: "Restore", exact: true }).click();
    await expect(page.getByTestId("import-result")).toContainText("Added 0, skipped 2 existing");
  } finally {
    await db.from("categories").delete().in("id", ids);
    await db.from("tags").delete().in("id", ids);
  }
});

test("restore refuses a file that is not a Daylog export", async ({ page }, info) => {
  await page.goto("/settings/data");
  const path = info.outputPath("not-daylog.json");
  writeFileSync(path, JSON.stringify({ hello: "world" }));
  await page.getByLabel("Export file (.json)").setInputFiles(path);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("This is not a Daylog export file");
  await expect(page.getByTestId("import-preview")).toHaveCount(0);
});

test("Storage & usage shows database and storage bars against the free tier", async ({ page }) => {
  await page.goto("/settings");
  await page.getByRole("link", { name: /Storage & usage/ }).click();
  await expect(page.getByRole("heading", { name: "Storage & usage", level: 1 })).toBeVisible();
  const db = page.getByRole("progressbar", { name: "Database used" });
  const storage = page.getByRole("progressbar", { name: "Photo storage used" });
  await expect(db).toBeVisible();
  await expect(storage).toBeVisible();
  await expect(db).toHaveAttribute("aria-valuetext", /of 500 MB$/);
  await expect(storage).toHaveAttribute("aria-valuetext", /of 1\.0 GB$/);
  await expect(page.getByRole("list", { name: "Rows per table" }).getByRole("listitem").first()).toContainText("rows");
  // The local stack is far below 80%: no warning banner, no dot on More.
  await expect(page.getByTestId("usage-dot")).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test("Data and Storage & usage fit a 360px phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/settings/data");
  await expect(page.getByRole("link", { name: "Download JSON" })).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.goto("/settings/usage");
  await expect(page.getByRole("progressbar", { name: "Database used" })).toBeVisible();
  await expectNoHorizontalScroll(page);
});
