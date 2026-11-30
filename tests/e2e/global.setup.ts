import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test as setup } from "@playwright/test";
import { E2E_OWNER_EMAIL, E2E_OWNER_PASSWORD, localSupabase, STORAGE_STATE } from "./local-env";

/** Creates (or resets) the local test owner with the local service-role key, then signs in through the UI. */
setup("sign in as the local test owner", async ({ page }) => {
  const sb = localSupabase();
  const admin = createClient(sb.apiUrl, sb.secretKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: list, error: listError } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (listError) throw listError;
  const existing = list.users.find((u) => u.email === E2E_OWNER_EMAIL);
  if (existing) {
    const { error } = await admin.auth.admin.updateUserById(existing.id, { password: E2E_OWNER_PASSWORD });
    if (error) throw error;
  } else {
    const { error } = await admin.auth.admin.createUser({
      email: E2E_OWNER_EMAIL,
      password: E2E_OWNER_PASSWORD,
      email_confirm: true,
    });
    if (error) throw error;
  }

  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER_EMAIL);
  await page.getByLabel("Password").fill(E2E_OWNER_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("/");
  await expect(page.getByText(/^Today ·/)).toBeVisible();

  mkdirSync(dirname(STORAGE_STATE), { recursive: true });
  await page.context().storageState({ path: STORAGE_STATE });
});
