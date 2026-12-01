import { defineConfig, devices } from "@playwright/test";
import {
  appEnv,
  E2E_BASE_URL,
  E2E_PORT,
  OFF_FIXTURE_PORT,
  OFF_FIXTURE_URL,
  STORAGE_STATE,
} from "./tests/e2e/local-env";

const env = appEnv();
const signedIn = { storageState: STORAGE_STATE };

/** PRD §6 test viewports, against a production build on the local Supabase stack. */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: E2E_BASE_URL,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /global\.setup\.ts/ },
    {
      name: "iphone-15",
      dependencies: ["setup"],
      use: { ...devices["iPhone 15"], viewport: { width: 393, height: 852 }, ...signedIn },
    },
    {
      name: "pixel-7",
      dependencies: ["setup"],
      use: { ...devices["Pixel 7"], viewport: { width: 412, height: 915 }, ...signedIn },
    },
    {
      name: "ipad",
      dependencies: ["setup"],
      use: { ...devices["iPad (gen 11)"], viewport: { width: 820, height: 1180 }, ...signedIn },
    },
    {
      name: "desktop",
      dependencies: ["setup"],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, ...signedIn },
    },
  ],
  webServer: [
    {
      command: `pnpm build && pnpm start -p ${E2E_PORT} -H 127.0.0.1`,
      url: `${E2E_BASE_URL}/api/health`,
      env,
      timeout: 300_000,
      reuseExistingServer: !process.env.CI,
      stdout: "ignore",
      stderr: "pipe",
    },
    {
      // Open Food Facts stand-in: the app's server-side calls go here (OFF_BASE_URL), never to the internet.
      command: "node tests/e2e/off-fixture-server.mjs",
      url: `${OFF_FIXTURE_URL}/health`,
      env: { OFF_FIXTURE_PORT: String(OFF_FIXTURE_PORT) },
      reuseExistingServer: !process.env.CI,
      stdout: "ignore",
      stderr: "pipe",
    },
  ],
});
