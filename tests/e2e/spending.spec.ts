import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER_EMAIL, localSupabase } from "./local-env";

/** FR-SPEND-1..4: quick-add a spend in three taps, see it on Today, edit, delete with undo, Insights by category. */

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(0);
}

/** Service-role client on the LOCAL stack, only to remove this test's own spends afterwards. */
function admin() {
  const sb = localSupabase();
  return createClient(sb.apiUrl, sb.secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function ownerId(): Promise<string> {
  const { data, error } = await admin().auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  return data.users.find((u) => u.email === E2E_OWNER_EMAIL)!.id;
}

const card = (page: Page) => page.getByRole("region", { name: "Spent today" });

test("quick-add spend in three taps, edit, delete with undo, Insights by category", async ({ page }, info) => {
  test.slow();
  const word = `zs${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}${info.project.name.replace(/\W/g, "").toLowerCase()}`;
  const note = `E2E spend ${word}`;
  // A unique amount per run, so parallel viewports and demo data never match it: ₹1,0xx.yy.
  const rupees = 1000 + (Date.now() % 90);
  const paise = 10 + Math.floor(Math.random() * 89);
  const typed = `${rupees}.${paise}`;
  const shown = `₹${String(rupees).replace(/^(\d)(\d{3})$/, "$1,$2")}.${paise}`;
  const startedAt = new Date().toISOString();

  try {
    // Taps: (1) quick add, (2) Spend, type the amount, (3) Save. A category is preselected.
    await page.goto("/");
    await page.getByRole("button", { name: "Quick add" }).click();
    await page.getByRole("dialog", { name: "Quick add" }).locator('[data-quick-add="spend"]').click();
    const sheet = page.getByRole("dialog", { name: "Log a spend" });
    const amount = sheet.getByLabel("Amount (₹)");
    await expect(amount).toBeFocused();
    await expect(amount).toHaveAttribute("inputmode", "decimal");
    await expect(sheet.getByRole("radio", { checked: true })).toHaveCount(1);
    await expectNoHorizontalScroll(page);
    await amount.fill(typed);
    await sheet.getByRole("button", { name: "Save spend" }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByText(`Spent ${shown}`)).toBeVisible();

    // It appears on Today's card (FR-SPEND-3).
    const row = card(page).locator("[data-spend-row]", { hasText: shown });
    await expect(row).toHaveCount(1);
    await expectNoHorizontalScroll(page);

    // Edit: category Entertainment and a note.
    await row.click();
    const edit = page.getByRole("dialog", { name: "Edit spend" });
    await edit.getByRole("radio", { name: "Entertainment" }).click();
    await edit.getByLabel("Note (optional)").fill(note);
    await edit.getByRole("button", { name: "Save", exact: true }).click();
    await expect(edit).toBeHidden();
    const edited = card(page).locator("[data-spend-row]", { hasText: note });
    await expect(edited).toContainText("Entertainment");
    await expect(edited).toContainText(shown);

    const uid = await ownerId();
    const { data: rows } = await admin().from("spends").select("id, amount_paise").eq("user_id", uid).eq("note", note);
    expect(rows).toEqual([{ id: expect.any(String), amount_paise: rupees * 100 + paise }]);

    // History search finds the note (FR-SPEND-3).
    await page.goto(`/history?q=${word}`);
    const hit = page.getByRole("link").filter({ hasText: word });
    await expect(hit).toHaveCount(1);
    await expect(hit).toContainText("Spend");

    // Insights: spend by category for the range includes it (FR-SPEND-4).
    await page.goto("/insights?range=7d");
    const byCategory = page.locator('[data-chart-card="spend-category"]');
    await expect(byCategory).toBeVisible();
    await expect(byCategory).toContainText("Entertainment");
    await expect(page.locator('[data-chart-card="spend-daily"]')).toBeVisible();
    await expect(page.locator('[data-chart-card="spend-monthly"]')).toBeVisible();
    await expectNoHorizontalScroll(page);

    // Delete with a 5-second Undo, undo it, then delete for good.
    await page.goto("/");
    await card(page).locator("[data-spend-row]", { hasText: note }).click();
    await page.getByRole("dialog", { name: "Edit spend" }).getByRole("button", { name: "Delete" }).click();
    await expect(card(page).locator("[data-spend-row]", { hasText: note })).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(card(page).locator("[data-spend-row]", { hasText: note })).toHaveCount(1);
    await card(page).locator("[data-spend-row]", { hasText: note }).click();
    await page.getByRole("dialog", { name: "Edit spend" }).getByRole("button", { name: "Delete" }).click();
    await expect(card(page).locator("[data-spend-row]", { hasText: note })).toHaveCount(0);
  } finally {
    // Only this run's rows: its note, or its unique amount logged since it started (if it failed before the edit).
    const uid = await ownerId();
    await admin().from("spends").delete().eq("user_id", uid).eq("note", note);
    await admin()
      .from("spends")
      .delete()
      .eq("user_id", uid)
      .eq("amount_paise", rupees * 100 + paise)
      .is("note", null)
      .gte("created_at", startedAt);
  }
});
