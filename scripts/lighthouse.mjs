// Local Lighthouse audit (PRD §7 Performance): mobile preset, default simulated throttling, signed in as the local
// e2e test owner on the LOCAL Supabase stack. Never points at production.
//
//   pnpm lighthouse                     build into .next-e2e, serve on :3115, audit every page, print the scores
//   pnpm lighthouse --skip-build        reuse the existing .next-e2e build
//   pnpm lighthouse --runs=3            median of 3 runs per page
//   pnpm lighthouse --pages=/,/plan     audit only these paths ("/meal" picks a meal of the test owner)
//   pnpm lighthouse --scheme=dark       prefers-color-scheme for the audit (default light)
//
// "JS page" is the gzipped transfer of the scripts the page's HTML loads (PRD §7 budget: Today ≤ 200 KB); "all"
// adds lazy chunks, prefetches and idle preloads seen during the audit. Reports go to .lighthouse/ (gitignored).
// Exit code 1 when a page misses performance ≥ 90 or accessibility ≥ 95. Needs Node 24+ (imports a .ts file).
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

process.env.E2E_PORT ??= "3115";
const { appEnv, E2E_BASE_URL, E2E_OWNER_EMAIL, E2E_OWNER_PASSWORD, OFF_FIXTURE_PORT, OFF_FIXTURE_URL, localSupabase } =
  await import("../tests/e2e/local-env.ts");
const { createClient } = await import("@supabase/supabase-js");
const { chromium } = await import("@playwright/test");
const { default: lighthouse } = await import("lighthouse");
const chromeLauncher = await import("chrome-launcher");

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? "true"];
  }),
);
const RUNS = Number(args.runs ?? 1);
const PAGES = (args.pages ?? "/,/plan,/history,/insights,/meal,/settings,/login").split(",");
const OUT = ".lighthouse";
const SCHEME = args.scheme === "dark" ? "dark" : "light";
const TARGET = { performance: 90, accessibility: 95 };

const env = { ...process.env, ...appEnv() };
const children = [];
const cleanup = () => children.forEach((c) => c.kill("SIGTERM"));
process.on("exit", cleanup);
process.on("SIGINT", () => process.exit(130));

async function waitFor(url, timeoutMs = 60_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`timed out waiting for ${url}`);
}

if (args["skip-build"] !== "true") {
  console.log("Building into .next-e2e (local stack env, clean)…");
  // Clean build: Turbopack's persistent cache has served stale CSS after a globals.css edit.
  rmSync(".next-e2e", { recursive: true, force: true });
  const b = spawnSync("pnpm", ["build"], { env, stdio: ["ignore", "ignore", "inherit"] });
  if (b.status !== 0) process.exit(b.status ?? 1);
} else if (!existsSync(".next-e2e")) {
  throw new Error("--skip-build needs an existing .next-e2e build");
}

const busy = await fetch(`${E2E_BASE_URL}/api/health`).then(
  () => true,
  () => false,
);
if (busy) throw new Error(`port ${process.env.E2E_PORT} is already in use; stop that server or set E2E_PORT`);
console.log(`Serving on ${E2E_BASE_URL}…`);
children.push(
  spawn("node_modules/.bin/next", ["start", "-p", process.env.E2E_PORT, "-H", "127.0.0.1"], { env, stdio: "ignore" }),
  spawn("node", ["tests/e2e/off-fixture-server.mjs"], {
    env: { ...process.env, OFF_FIXTURE_PORT: String(OFF_FIXTURE_PORT) },
    stdio: "ignore",
  }),
);
await Promise.all([waitFor(`${E2E_BASE_URL}/api/health`), waitFor(`${OFF_FIXTURE_URL}/health`)]);

// Sign in as the local test owner (fresh random password, same as tests/e2e/global.setup.ts) and keep the cookies.
const sb = localSupabase();
const admin = createClient(sb.apiUrl, sb.secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
const { data: list, error: listError } = await admin.auth.admin.listUsers({ perPage: 1000 });
if (listError) throw listError;
let owner = list.users.find((u) => u.email === E2E_OWNER_EMAIL);
if (owner) {
  const { error } = await admin.auth.admin.updateUserById(owner.id, { password: E2E_OWNER_PASSWORD });
  if (error) throw error;
} else {
  const { data, error } = await admin.auth.admin.createUser({
    email: E2E_OWNER_EMAIL,
    password: E2E_OWNER_PASSWORD,
    email_confirm: true,
  });
  if (error) throw error;
  owner = data.user;
}
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(`${E2E_BASE_URL}/login`);
await page.getByLabel("Email").fill(E2E_OWNER_EMAIL);
await page.getByLabel("Password").fill(E2E_OWNER_PASSWORD);
await page.getByRole("button", { name: "Sign in", exact: true }).click();
await page.waitForURL(`${E2E_BASE_URL}/`);
const cookie = (await page.context().cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
await browser.close();

// Read-only lookup of an existing meal; nothing is created.
const { data: meals } = await admin
  .from("meals")
  .select("id")
  .eq("user_id", owner.id)
  .is("deleted_at", null)
  .order("created_at", { ascending: false })
  .limit(1);
const mealPath = meals?.[0] ? `/meal/${meals[0].id}` : null;

const chromePath = existsSync("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
  ? undefined
  : chromium.executablePath();
const chrome = await chromeLauncher.launch({
  chromePath,
  // preferredColorScheme: 0 = dark, 1 = light (otherwise headless Chrome follows the OS theme).
  chromeFlags: [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    `--blink-settings=preferredColorScheme=${SCHEME === "dark" ? 0 : 1}`,
  ],
});

/** The page's own scripts: the ones its HTML loads (not lazy chunks, prefetches or idle preloads). */
async function htmlScripts(path, headers) {
  const html = await (await fetch(`${E2E_BASE_URL}${path}`, { headers })).text();
  return new Set(
    [...html.matchAll(/<script([^>]*)src="(\/_next\/static\/[^"]+\.js)"/g)]
      .filter((m) => !/nomodule/i.test(m[1])) // legacy polyfills: modern browsers skip them
      .map((m) => `${E2E_BASE_URL}${m[2]}`),
  );
}

mkdirSync(OUT, { recursive: true });
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const rows = [];
let todayJs = null;

for (const p of PAGES) {
  const path = p === "/meal" ? mealPath : p;
  if (!path) {
    console.warn("skip /meal: the test owner has no meal");
    continue;
  }
  const signedIn = path !== "/login";
  const runs = [];
  const own = await htmlScripts(path, signedIn ? { Cookie: cookie } : {});
  for (let i = 0; i < RUNS; i++) {
    const result = await lighthouse(`${E2E_BASE_URL}${path}`, {
      port: chrome.port,
      output: "html",
      logLevel: "error",
      onlyCategories: ["performance", "accessibility", "best-practices"],
      extraHeaders: signedIn ? { Cookie: cookie } : undefined,
      disableStorageReset: false,
    });
    const lhr = result.lhr;
    if (lhr.runtimeError) throw new Error(`${path}: ${lhr.runtimeError.message}`);
    if (lhr.finalDisplayedUrl.includes("/login") && signedIn) throw new Error(`${path}: redirected to /login`);
    const s = (k) => Math.round((lhr.categories[k]?.score ?? 0) * 100);
    const items = lhr.audits["network-requests"]?.details?.items ?? [];
    const scripts = items.filter((r) => r.resourceType === "Script" && r.url.startsWith(E2E_BASE_URL));
    const bytes = (rs) => rs.reduce((n, r) => n + (r.transferSize ?? 0), 0);
    const initialJs = bytes(scripts.filter((r) => own.has(r.url)));
    const js = bytes(scripts);
    runs.push({
      performance: s("performance"),
      accessibility: s("accessibility"),
      bestPractices: s("best-practices"),
      lcp: Math.round(lhr.audits["largest-contentful-paint"].numericValue),
      tbt: Math.round(lhr.audits["total-blocking-time"].numericValue),
      cls: Number(lhr.audits["cumulative-layout-shift"].numericValue.toFixed(3)),
      initialJs,
      js,
      // Scored audits (weight > 0) that are not passing: what to fix first.
      failing: Object.values(lhr.categories)
        .flatMap((c) => c.auditRefs.filter((r) => r.weight > 0).map((r) => lhr.audits[r.id]))
        .filter((a) => a.score !== null && a.score < 0.9)
        .map((a) => a.id),
    });
    const name = (p === "/" ? "today" : p.slice(1).replace(/\//g, "_")) + (RUNS > 1 ? `-${i + 1}` : "");
    writeFileSync(join(OUT, `${name}.html`), result.report);
    writeFileSync(join(OUT, `${name}.json`), JSON.stringify(lhr));
  }
  const row = { page: p };
  for (const k of ["performance", "accessibility", "bestPractices", "lcp", "tbt", "cls", "initialJs", "js"])
    row[k] = median(runs.map((r) => r[k]));
  row.failing = runs.at(-1).failing.join(" ");
  rows.push(row);
  if (p === "/") todayJs = row;
  console.log(
    `${p.padEnd(10)} perf ${row.performance}  a11y ${row.accessibility}  bp ${row.bestPractices}  ` +
      `LCP ${row.lcp}ms  TBT ${row.tbt}ms  CLS ${row.cls}  JS ${kb(row.initialJs)} page / ${kb(row.js)} all`,
  );
}
await chrome.kill();

console.log();
for (const r of rows) if (r.failing) console.log(`${r.page} scored audits below 0.9: ${r.failing}`);
if (todayJs)
  console.log(
    `Today client JS, gzipped as transferred: ${kb(todayJs.initialJs)} loaded by its HTML (budget 200 KB); ` +
      `${kb(todayJs.js)} with lazy chunks and prefetches seen during the audit`,
  );
writeFileSync(join(OUT, "summary.json"), JSON.stringify(rows, null, 2));

const misses = rows.filter((r) => r.performance < TARGET.performance || r.accessibility < TARGET.accessibility);
if (misses.length) {
  console.log(`Below target (perf ${TARGET.performance}, a11y ${TARGET.accessibility}): ${misses.map((r) => r.page)}`);
  process.exitCode = 1;
}
cleanup();
process.exit();
