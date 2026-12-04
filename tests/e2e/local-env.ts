import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";

/**
 * Environment for e2e runs: the LOCAL Supabase stack only (`supabase start`), never production.
 * The app is built into `.next-e2e` with these values so a normal `.next` build is never touched.
 */
export const E2E_PORT = Number(process.env.E2E_PORT ?? 3100);
export const E2E_BASE_URL = `http://127.0.0.1:${E2E_PORT}`;
/** Local stand-in for Open Food Facts (tests/e2e/off-fixture-server.mjs); the app never calls the real API in e2e. */
export const OFF_FIXTURE_PORT = Number(process.env.OFF_FIXTURE_PORT ?? E2E_PORT + 1000);
export const OFF_FIXTURE_URL = `http://127.0.0.1:${OFF_FIXTURE_PORT}`;
export const E2E_OWNER_EMAIL = "e2e-owner@example.test";
/** Fresh per run: global setup sets it on the local test owner and signs in within the same process. */
export const E2E_OWNER_PASSWORD = randomBytes(18).toString("base64url");
export const STORAGE_STATE = "tests/e2e/.auth/owner.json";

export function localSupabase() {
  const status = JSON.parse(execSync("pnpm exec supabase status -o json", { encoding: "utf8" })) as Record<
    string,
    string
  >;
  const apiUrl = status.API_URL!;
  if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(apiUrl))
    throw new Error("e2e tests must run against the local stack");
  return {
    apiUrl,
    publishableKey: status.PUBLISHABLE_KEY ?? status.ANON_KEY!,
    secretKey: status.SECRET_KEY ?? status.SERVICE_ROLE_KEY!,
  };
}

/** Env for `next build` / `next start`. Overrides anything in .env.local (process env wins in Next). */
export function appEnv(): Record<string, string> {
  const sb = localSupabase();
  return {
    NEXT_DIST_DIR: ".next-e2e",
    NEXT_PUBLIC_SUPABASE_URL: sb.apiUrl,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: sb.publishableKey,
    SUPABASE_SERVICE_ROLE_KEY: sb.secretKey,
    OWNER_EMAIL: E2E_OWNER_EMAIL,
    NEXT_PUBLIC_APP_URL: E2E_BASE_URL,
    SUPABASE_PROJECT_REF: "local",
    SUPABASE_DB_URL: "",
    OFF_BASE_URL: OFF_FIXTURE_URL,
    // Gemini stand-in on the same fixture server (FR-FOOD-8); a fake key, and no daily cap across many runs.
    GEMINI_API_KEY: "e2e-gemini-key",
    GEMINI_BASE_URL: OFF_FIXTURE_URL,
    GEMINI_DAILY_LIMIT: "100000",
  };
}
