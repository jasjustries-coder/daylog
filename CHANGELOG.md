# Changelog

## Phase 4 — Data safety and polish (in progress)

### Slice A: backups, keep-alive and a tested restore (PRD §7 Reliability and backups)

- `.github/workflows/backup.yml`, weekly job (Sunday 02:00 IST + manual): installs the Postgres client that
  matches the server's major version (asked from the server, 17 today), dumps `public`, `private` and
  `supabase_migrations` (`pg_dump -Fc -Z 9`, schema + data), `auth.users` + `auth.identities` (data only), a plain
  `schema.sql`, `row-counts.txt` for every table and a Storage manifest (name, size, mimetype, updated_at of every
  photo), checks the dumps with `pg_restore --list`, and commits them to `weekly/YYYY-MM-DD/` in the private
  `jasjustries-coder/daylog-backups` repo over an SSH deploy key. Keeps every weekly folder (owner: full history from the start). Fails on a
  missing secret, any error, an empty result or a file at GitHub's 100 MB limit (warns from 80 MB); masks the DB
  password; writes a size table to the job summary.
- Same workflow, weekly photo job (Sunday right after the database dump + manual): downloads photos changed since
  `photos/last_run.txt` into `photos/<same path as the bucket>`, skips files over 50 MB with a warning, refreshes
  `photos/manifest.json`, moves `last_run.txt` only after every download succeeded, and warns in the job summary
  when the backup repo's pack size passes 800 MB.
- `.github/workflows/keepalive.yml` (every 3 days + manual): `GET /api/health` must answer `{"status":"ok"}` and
  `POST /rest/v1/rpc/health_check` with the publishable key must answer `1`. Both run `select 1` in Postgres
  through the existing `public.health_check()` (granted to anon since Phase 1), so no new migration.
- `scripts/backup/storage.mjs` (no dependencies): `manifest`, `download --since --max-bytes`, and
  `upload --manifest` for restores. `scripts/backup/row-counts.sql`: exact row count per table.
- `scripts/verify-restore.sh`: restore drill in a throwaway Supabase stack (own project id and ports); dumps with
  the workflow's flags, restores data and photos, compares row counts, photos and RLS policy counts, then deletes
  the stack.
- `docs/RESTORE.md`: backup contents, owner setup, restore into (a) a fresh local stack and (b) a new Supabase
  project including photos, row-count checks and re-pointing Vercel and GitHub secrets. Restore (a) tested on
  2026-12-09: 32 of 32 tables, 19 of 19 photos and 110 of 110 RLS policies match.
- CI: new "Workflow lint" job runs actionlint 1.7.12 (with shellcheck) in Docker on every workflow.

#### Assumptions

- The restore loads data into a schema built by the repo migrations, not the dump's schema, because the
  migrations also create things outside `public`/`private` (the `photos` bucket and its policies, the trigger on
  `auth.users`). The dump still has the full schema as a fallback.
- Only `auth.users` and `auth.identities` are backed up from `auth`: enough to sign in with the same account and
  keep every row's owner; sessions and refresh tokens are left out.
- The dumps are custom format (`-Fc -Z 9`, already compressed) rather than gzipped SQL; `pg_restore` reads them
  directly and can restore single tables.
- Photos are backed up weekly with the database (owner request), only files changed since the last run. The
  backup repo grows with the photos; the job warns above 800 MB.
- Deleting old weekly folders does not shrink git history; the 800 MB warning measures the real pack size, and
  RESTORE.md explains how to move old photos out.
- Keep-alive reads the app URL from the optional `APP_URL` Actions variable, defaulting to production.

### Slice C — Lighthouse, client JS and tap targets (PRD §6 Touch/Accessibility, §7 Performance)

- `pnpm lighthouse` (`scripts/lighthouse.mjs`, documented in README): clean `.next-e2e` build with the e2e env,
  served on :3115, signed in as the local e2e owner, mobile preset with default simulated throttling. Prints
  performance, accessibility, best practices, LCP/TBT/CLS and the gzipped JS each page's HTML loads; `--runs`,
  `--pages`, `--scheme=dark`, `--skip-build`; exit 1 below target. Local only, not in CI (scores follow the
  machine). New dev dependencies `lighthouse` and `chrome-launcher`.
- Scores, mobile, light theme (perf / a11y / best practices). Before = base commit 5fb12b3; after = median of 3.

  | Page         | Before           | After           | After, dark theme |
  | ------------ | ---------------- | --------------- | ----------------- |
  | `/` Today    | 83 / 100 / 96    | 91 / 100 / 100  | 93 / 100 / 100    |
  | `/plan`      | 100 / 96 / 96    | 100 / 100 / 100 | 100 / 100 / 100   |
  | `/history`   | 100 / 97 / 96    | 100 / 100 / 100 | 100 / 100 / 100   |
  | `/insights`  | 99 / 95 / 96     | 100 / 100 / 100 | 100 / 100 / 100   |
  | `/meal/<id>` | 89–100 / 96 / 96 | 94 / 100 / 100  | 95 / 100 / 100    |
  | `/settings`  | 100 / 100 / 96   | 100 / 100 / 100 | 100 / 100 / 100   |
  | `/login`     | 100 / 100 / 100  | 100 / 100 / 100 | 100 / 100 / 100   |

- Today client JS (gzipped, as transferred): 354.8 KB → 229.7 KB (build stats: 215 KB gzip -9, 187 KB brotli as
  Vercel serves it). Still over the 200 KB gzip budget: React DOM + the Next runtime alone are ~164 KB (`/login`),
  leaving ~36 KB for Today's own code, which is ~66 KB (task list and offline actions, meal strip, gym card, the
  offline queue).
- What moved: zod no longer reaches the client from the shared layout (`opMetaSchema` moved to
  `lib/schemas/offline.ts`); Today's forms (task, metrics, spend) load their schemas on submit; the browser
  Supabase client loads on demand (photo uploads, offline session read); the sheet/dialog code
  (`components/ui/sheet.tsx` → `sheet-impl.tsx`) loads when a sheet first opens; `requestAutoSuggest` split from
  the photo-suggestions UI; `WORKOUT_TYPES` moved to `lib/calories.ts`. `lib/deferred.ts` preloads all of these
  2 s after the load event when idle, so a tap doesn't wait and the service worker caches them before going offline.
- LCP: Today's and a meal's content stream in behind Suspense (React reveals them ~300 ms after the shell), so
  anything fetched before then counts toward the simulated LCP. The nav tabs now prefetch after load (instead of on
  sight), and the deleted-photo sweep runs after load. Geist Mono is no longer preloaded (timer, charts and tokens
  only).
- Best practices: zod's JIT probe (`new Function`) was reported as a CSP violation on every signed-in page. Every
  schema module imports `lib/zod-config.ts` (`z.config({ jitless: true })`) first.
- Accessibility: light `--muted-foreground` oklch(0.556) → oklch(0.5) and `--destructive` → red-700 (WCAG AA on
  tinted and muted backgrounds); History future days no longer dimmed to 60%; Insights panel titles are `h2`s.
- Tap targets: Plan timeline rows are 44 px on touch screens (`pointer: coarse`) and stay 32 px with a mouse, set in
  CSS (`--slot-px`) so the first paint is right. Desktop drag/resize unchanged (mouse only, 32 px rows).
  `planning.spec.ts` checks the slot and block heights per viewport (44 px on iPhone, Pixel, iPad; 32 px desktop).
- Tests: unit `tests/unit/lazy.test.ts`; full Playwright suite 217 passed on all four viewports.

#### Assumptions

- The Today JS budget is reported, not met: the remaining Today code is the sections themselves; loading them
  lazily too would delay what the screen shows first. Production (brotli) is ~187 KB.
- Lighthouse scores are from a MacBook; a phone check stays part of the phase.
- `.next-e2e` builds can reuse stale CSS from Turbopack's cache after a `globals.css` edit; `pnpm lighthouse` always
  builds clean. Playwright's `pnpm build` still reuses the cache (delete `.next-e2e` after CSS token changes).
- `label-content-name-mismatch` (unscored) on Today task rows and Plan blocks is left as is: their names start
  with the action ("Open …") or add the time, and e2e selectors use those names.

### Slice B — Export, restore and usage meter (FR-SET-3, FR-SET-4, FR-SET-5)

- Settings → **Data** (`/settings/data`):
  - "Download JSON": the complete export (`exportAllData`, now format version 2) with a manifest at the top
    (`format`, `version`, `schema_version` = newest migration `20261209000002`, `exported_at`, `user_id`, row
    `counts`) and every user table, Phase 3/3.5 included (spends, spend categories, trackers, tags, taggings, photo
    rows, workout templates, recurring rules, …). Soft-deleted rows are kept; `api_tokens.token_hash` and the notes
    tsvector are still left out. The `export_data` agent tool returns the same shape.
  - "Download CSV (zip)": one RFC 4180 CSV per table (objects as JSON, formula-looking cells prefixed with `'`)
    plus `manifest.json`, zipped server-side with fflate.
  - "Photos": one zip per month, newest first, labelled "Photos Nov 2026 (34 MB)"; a month over 150 MB is split
    into parts. The zip is streamed (files downloaded one by one, stored without recompression); unreadable files
    are listed in `missing.txt`.
  - All three are GET route handlers under `/api/data/export/*`, session-authenticated (owner only, 401 otherwise),
    `Cache-Control: no-store, private`, with an attachment file name dated in the owner's timezone.
- **Restore** (same page): choose a JSON export (≤ 25 MB) → Zod validation and version check in the browser →
  rows per table → "Merge (skip existing ids)" (default) or "Replace all my data" (typing RESTORE enables the
  button; the server checks it too) → result summary (added, updated, skipped per table, days rescored, photos
  not restored). The browser gzips the file before `POST /api/data/import` to stay under Vercel's 4.5 MB request
  limit; the server refuses anything over 25 MB uncompressed (from the gzip trailer, before inflating) and
  cross-origin posts.
  - Server (`lib/services/import.ts`): re-validates, then `prepareImport` (pure) points rows that would collide
    with an existing unique key at the existing row and rewrites every reference: days by date, tags by name, live
    categories and spend categories by name, then day metrics, habit logs, tracker values and taggings. Photo rows
    are kept only when their file is in Storage (live rows without a file are reported).
  - SQL `public.import_user_data(p_tables, p_mode)`: SECURITY INVOKER, one transaction under the caller's RLS,
    `user_id` forced to `auth.uid()`, foreign-key order, ids preserved. Merge = `on conflict do nothing`; Replace
    soft-deletes every current row, copies the profile settings (never `role`), then upserts by id. The per-row
    score trigger is skipped during the import (`daylog.importing`), and every live day is rescored at the end.
- Settings → **Storage & usage** (`/settings/usage`): database size vs 500 MB and photo storage (whole bucket)
  vs 1 GB with progress bars, own photo bytes and file count, and the biggest tables by rows. At ≥ 80% a warning
  banner shows, and a dot appears on the More tab and on the "Storage & usage" row. SQL `public.usage_stats()`
  is SECURITY DEFINER, refuses anyone but a signed-in `owner`, returns numbers only; the nav calls it with
  `p_tables = false`. Limits live in `lib/free-tier.ts` (from the PRD §3 table).
- Migration `20261209000002_data_tools.sql` (idempotent): score trigger skip, `import_user_data`, `usage_stats`;
  anon has no execute on either.
- Tests: unit `tests/unit/data-tools.test.ts` (manifest, CSV escaping and zip, version validation, preview counts,
  export → import remapping round trip, photo split and month chunks, usage meters, gzip trailer); RLS
  `tests/rls/data-tools.test.ts` (anon can't call either function, non-owner refused, another user's export
  merges as all-skipped and Replace fails without touching anything, forced user_id, merge round trip with
  rescoring, second merge adds nothing, Replace restores exactly and keeps `role`); Playwright
  `data-tools.spec.ts` on all four viewports (JSON, CSV and photo zip downloads, merge restore of the test's own
  rows then a skip-all second run, bad file refused, usage bars, 360 px without horizontal scroll).

#### Assumptions

- Agent tokens and the agent log are exported but not restored: a token can't work without its hash, and the log
  is history. The preview lists them as "Not restored".
- Merge never changes existing rows, soft-deleted ones included; Replace is the way to bring back a deleted row.
  Replace leaves agent tokens alone.
- Restoring from another account (or another project) keeps the original ids. In the same project those ids are
  taken, so Merge skips them and Replace refuses the file; a fresh project restores everything.
- Photo files are not part of the JSON restore; rows come back only when the file is already in Storage (same
  project), so a fresh project needs the photo zips uploaded separately. Thumbnails are not in the photo zips.
- Storage usage is the whole `photos` bucket, since the 1 GB limit is per project; the user's own share is shown
  beside it. Sizes use binary MB/GB.
- Restore uses a route handler rather than a server action because it carries a gzipped file body.

## Phase 3.5 — Extras

### Slice P: photo of the day and meal photo suggestions (FR-GYM-9, FR-FOOD-8)

- Photo of the day: Today has a "Day photo" card (add one or more photos, camera first) and the quick-add sheet a
  "Photo of the day" row that opens the rear camera straight away. Same pipeline as meal photos (`lib/photos/`:
  on-device WebP ≤ 1600 px + thumbnail, EXIF dropped, IndexedDB queue with retry and offline), stored as
  `photos.entity_type = 'day'`. Tap a photo for full size, an optional caption (≤ 300 characters) and Delete; the
  ✕ on a tile deletes with a 5-second Undo, then the server removes both files (as for meals). The Day view has a
  "Day photos" section with the same controls.
- Gallery: `/history/photos` is now "Photos" with an All / Meals / Day photos filter (`?kind=`), kept across month
  navigation. Day photos show their caption and open the Day view; meal photos open the meal as before.
- Meal photo suggestions (FR-FOOD-8, Google Gemini free tier): after a camera-first meal, the meal screen asks
  for suggestions as soon as the photo has uploaded; "Suggest items from photo" asks again for the latest photo.
  The server downloads the stored photo and calls `models/{GEMINI_MODEL}:generateContent` (default
  `gemini-3.5-flash-lite`, the stable free-tier Flash-Lite at https://ai.google.dev/gemini-api/docs/models) with a
  prompt tuned for Indian home food and a JSON answer; Zod validates each item (name, portion, kcal, protein,
  carbs, fat, confidence). Names that match My Foods use the My Foods values (badge "My Foods"). The review list
  lets the owner edit name, kcal and protein or untick rows (unsure items start unticked); "Add N items" saves
  them as meal items, Dismiss saves nothing. No key, switched off, the daily budget used (50 calls, Postgres
  `private.photo_ai_usage` via `photo_ai_hit`), Google's 429, a 10-second timeout or an unreadable photo → one
  friendly line and the usual manual buttons. Settings → Profile has the on/off switch and the "photos are sent to
  Google" note. No CSP change (server-side call).
- Agent tool `suggest_meal_items(photo_id)` (read scope), same service. Owner setup: `docs/SETUP-GEMINI.md`.
- Migration `20261205000002_photos_ai.sql`: `photos.caption`, `profiles.photo_ai_enabled` (default true),
  `private.photo_ai_usage` and `public.photo_ai_hit(user, day, limit)`.
- Tests: unit `tests/unit/photo-ai.test.ts` (request shape, response parsing and Zod, My Foods matching, budget
  window and limit); RLS (budget counted per user, other users and anon refused); Playwright
  `photo-extras.spec.ts` (quick-add day photo with caption, Day view, gallery filter, delete with Undo and file
  removal; suggestions review → edit → untick → add, Dismiss saves nothing) against a Gemini stand-in on the
  existing fixture server (`GEMINI_BASE_URL`).

#### Assumptions

- The daily budget follows the Pacific calendar, since that is when Gemini's free-tier daily quota resets; the
  limit is per user and counts every call, including failed ones.
- A suggestion's portion goes into the item name ("Dal (1 katori)") with quantity 1, since meal items have no
  portion field; matched My Foods items are added as a ×1 copy unless their values were edited.
- Suggestions use the latest photo of the meal. Captions are for day photos only (meal photos keep the meal note).
- A quick-add day photo taken offline goes to the last day Today showed on that device.

### Portion hint for meal photo suggestions (FR-FOOD-8, owner request)

The owner's 60 g chicken breast photo came back as a whole breast (220 kcal, 46 g protein). A photo alone does not
show the amount, so the owner can now say it.

- My Foods matching for photo suggestions is now exact (case, punctuation, brackets and plurals ignored). A
  partial match had turned Gemini's "chicken" into the owner's "Chicken biryani" (650 kcal).

- Meal screen: a "How much? (optional, the whole plate)" row above "Suggest items from photo" and in the review
  panel: amount (decimal keypad, 16px, labelled) and a unit select (g, ml, piece, katori, cup, tbsp, plate; default
  g), all 44px tall. In the panel a "Re-estimate" button asks again with the hint. An empty amount means no hint;
  a bad one (≤ 0, > 5000, not a number) shows one line and disables the buttons.
- Server: `portionHintSchema` (Zod, amount 0 < x ≤ 5000, unit enum) in `lib/photo-ai.ts`; the service rejects a bad
  hint before any call. The prompt gains "The whole plate is 60 g. Estimate … for exactly this amount … the item
  portions add up to 60 g", plus Indian units (1 katori ≈ 150 ml, 1 cup ≈ 240 ml, 1 tbsp ≈ 15 ml, 1 plate = a
  typical full thali). Each re-estimate is a normal call and counts toward the daily budget.
- My Foods with a hint: the estimate for the given amount wins over a My Foods serving, except when the hint is in
  grams and the My Foods `serving_desc` has grams ("100 g", "1 bowl (250 g)"): then its values are scaled to the
  item's grams (`gramsIn`, `scaleFood`). The row shows "My Foods, scaled" and is saved as a custom item, since
  meal items copied from My Foods only take ×0.5–×2.
- Agent tool `suggest_meal_items` takes optional `amount` + `unit` (same schema; unit defaults to g, unit alone is
  refused) and returns `scaled_from_food_id` on scaled rows.
- Tests: unit (schema limits, form parsing, prompt carries the hint, plurals, gram parsing and scaling, My Foods
  rules, agent tool schema); Playwright `photo-extras.spec.ts` enters 60 g → Re-estimate; the Gemini stand-in
  answers a different single item only when the prompt says "The whole plate is 60 g." and the panel shows it
  with portion "60 g".

#### Assumptions

- The hint is the total for the plate, not per item. With one suggested item its portion text becomes the hint
  ("60 g"); with several, Gemini splits the amount and writes each portion.
- Scaling My Foods needs the item's grams: the hint itself for a single item, otherwise the item's portion when
  Gemini wrote it in grams. Any other case (ml, katori, no grams in the serving) keeps Gemini's estimate.
- The hint is kept on screen until the page reloads; camera-first auto suggestions run without one.

### Slice S — Spending (FR-SPEND-1..4, owner request, not in the PRD)

New requirements, numbered here:

- **FR-SPEND-1** Log a spend: amount in ₹, category, optional note, time (default now; the day comes from the 04:00
  rollover like every log). Quick-add "Spend" logs in ≤ 3 taps from Today. Edit and delete with a 5-second Undo;
  soft deletes.
- **FR-SPEND-2** Spend categories editable in More → Spend categories, with colour dots. Defaults per user (Food,
  Travel, Shopping, Bills, Health, Entertainment, Other): sign-up trigger plus a backfill for existing users.
- **FR-SPEND-3** Today shows "Spent today" (total + list); the Day view shows spends; History search covers spend
  notes.
- **FR-SPEND-4** Insights: spend by category, daily trend and monthly totals for the range. Agent tools `log_spend`
  (write, audited, undo in Agent activity) and `list_spends(from, to)`; spends in `get_day` and `export_data`.

What was built:

- Migration `20261205000001_spending.sql`: tables `spend_categories` and `spends` (user_id, day_id, deleted_at,
  updated_at trigger, RLS with the four owner policies, index `(user_id, day_id)`, an index for the note search),
  `private.seed_default_spend_categories` called from `handle_new_user` and backfilled, `get_spend_insights` (security
  invoker: by category, per day with zero days, per calendar month) and `search_history` with a `spend` kind.
- `lib/spend.ts` (₹ parsing and formatting with Indian grouping, ₹1,25,000; lakh/crore axis labels),
  `lib/schemas/spend.ts`, `lib/services/spends.ts`, `lib/services/spend-insights.ts`, spend categories in
  `lib/services/libraries.ts`.
- Today: "Spent today" card (`components/spend/`) with Add, tap a row to edit (amount, category, note, 24-hour time)
  or delete with Undo; quick-add "Spend" opens its sheet in place (no navigation, so instant and offline-safe; the
  `/?log=spend` deep link opens it too) with the amount focused on the decimal keypad.
  Logging goes through the offline queue (`spend.add`); edits and deletes are online only like other edits.
- Day view "Spent" section; History search hits labelled "Spend"; Settings → Spend categories (the task categories
  editor with a `kind`).
- Insights: a "Spending" section (by category, daily spend, monthly total) loaded with the same dynamic import as
  the other charts. `get_insights` and `get_spend_insights` run in parallel: three round trips in total.
- Agents: `log_spend`, `list_spends`; `get_day` returns `spends` and `spendTotalPaise`; `get_insights` adds
  `spending`; `export_data` includes `spend_categories` and `spends`; `spends` joins the audit tables.
- Tests: unit `tests/unit/spend.test.ts`; RLS `tests/rls/spending.test.ts` (defaults, anon and other user isolation,
  amount check, insights totals, search) and a spends row in the all-tables fixture; Playwright
  `tests/e2e/spending.spec.ts` and one `log_spend` call with undo in `tests/e2e/agent-access.spec.ts`.

#### Assumptions

- Amounts are stored as integer paise (`amount_paise bigint`, ₹1 = 100 paise), so sums are exact; one spend is
  between ₹0.01 and ₹1 crore. Agents send and receive rupees (`amount: 249.5`); `get_day`, `get_insights` and
  exports carry paise, named as such.
- "≤ 3 taps": the sheet preselects the category of the most recent spend (the first category when there is none),
  so + → Spend → type amount → Save is three taps; picking another category is one more. The card's Add button gives
  the same flow from Today without the quick-add sheet.
- Spend categories are a separate table from task categories (different defaults and meaning). Deleting one keeps
  its spends; they show as "No category".
- A back-filled spend (agent `date` without `time`) gets 12:00 on that day; editing keeps a spend on its day and
  only changes the time.
- "Monthly total" is per calendar month for the part of the month inside the selected range. The Spending section
  shows on Insights even below the three-logged-days threshold of the other charts.
- After logging, the toast's Undo soft-deletes the new spend (same 5 seconds as delete).

## Phase 3 — Full v1 (in progress)

### Plan fixes (owner review: FR-PLAN-1/3/5, FR-GYM-5, FR-ANL-1)

- Plan tomorrow: the empty card ("Nothing planned for tomorrow yet") has an "Add task" button and the whole card
  opens the add sheet; with tasks, an "Add task" button sits under the list. The floating button stays on phones
  and tablets (hidden on desktop, where the list button is in view). One shared sheet:
  `components/plan/add-task-sheet.tsx`.
- Timeline: every free 30-minute slot is a button ("Free slot 09:00–09:30"). Tap or click opens the add sheet at
  that slot (start, start + 30, estimate 30). Slots sit under the blocks, so dragging a block never hits one. The
  grid now shows with no timed tasks too. Keyboard: the slots are one tab stop; arrow keys, Home and End move
  between them, Enter opens the sheet.
- Add-task form: the grey "09:00 / 10:30 / 30" placeholders are gone ("--:--"). On Plan, a new task starts with
  real values: the next free slot (`nextFreeSlot` in `lib/timeline.ts`: after the latest planned end, rounded up
  to the half hour, 09:00 when nothing is timed, never past 23:30–24:00) and a 30-minute estimate. Until the end
  is typed, it follows start + estimate (`impliedEnd`). "No time" clears all three for an untimed task; "Use
  10:00–10:30" puts the slot back.
- Gym: Start on a planned workout and the Start workout sheet's tiles ignore a second tap (disabled and
  "Starting…" from the first tap). Server side, `startPlannedWorkout` converts only while the row is still
  planned (one conditional update) and a repeat call returns the same workout id. `startWorkout` with a template
  returns that template's workout when it is already in progress on the day instead of starting a duplicate.
- Score: migration `20261204000001_plan_fixes.sql`. A day after the owner's today (profile timezone and day start
  hour) or a 'planned' day with no activity scores null instead of 0. Activity = a task done/doing/skipped, a real
  workout, eaten food, a habit done, or gym went/skipped. A status change (planned → in progress) rescores the
  day. Today in progress and closed days score as before. The migration rescores existing planned and recent days.
- Tests: unit `tests/unit/next-free-slot.test.ts`; RLS `tests/rls/plan-fixes.test.ts` (future/planned null, today
  0 of 3, closed unchanged, concurrent and repeat planned start, template start while in progress);
  `tests/rls/score.test.ts` moved its days from 2027 to 2021 (future days no longer score); Playwright
  `planning.spec.ts` (empty-state or list add with default times saved, tap a free slot with the estimate moving
  the end, keyboard slot, "No time") and `gym.spec.ts` (double-tap Start on a planned workout and on a template
  starts one workout).

#### Assumptions

- Today's add task stays untimed by default (unplanned tasks happen now, a guessed slot would be wrong). It
  shares the form, so it gets the new "--:--" placeholders and the "No time" button once a time is typed.
- A template's workout already in progress today is reopened rather than duplicated, even minutes later. A
  workout with no template has no server-side de-duplication: two different empty workouts on purpose stay
  possible, and the buttons ignore double taps.
- Free-slot buttons are 32 px tall (one 30-minute row) on phones; the floating and list buttons remain the 44 px
  targets.
- A past day still 'planned' with nothing logged now scores null; opening the app closes such days, and a
  closed day scores as before.

### Security review fixes (agent access)

- `/api/mcp` accepts one JSON-RPC message per request (batches return 400), so every tool call counts against the
  60-per-minute token limit.
- Revoking or removing an agent token is one-way (database trigger); browser sessions can no longer hard-delete
  tokens.
- `getUserContext` also checks `OWNER_EMAIL`, beside `proxy.ts`, before any service call (including minting tokens).
- Known gap: requests with an unknown token cost one database lookup each and are not rate-limited by IP.

### Slice F — Offline write queue (PRD §6 "Offline", FR-MOB-7)

- Logging actions work offline: task done/skip/undo, add unplanned task, timer start/stop, habit toggle and
  amount, water +/−, body metrics, mood/energy, tracker values, workout set add/edit, meal create, meal item
  add/edit/scale. Client components call them through `components/offline/actions.ts`: online they run the
  normal server action; offline, when the request never reaches the server, or while older changes still wait,
  they are stored in IndexedDB (`daylog-offline`) and replayed in order through the same server action.
- Pure queue logic in `lib/offline-queue.ts` (FIFO by sequence, stop on the first transient failure, backoff
  5 s → 5 min, network errors retry forever, server errors give up after 6 tries, validation/"no longer exists"
  failures are dropped and listed in one toast). IndexedDB store in `lib/offline-store.ts`.
- Idempotency: every logging call carries a client op id. Creates use it as the new row's id (task, time entry,
  meal, meal item, set), so later queued edits can refer to rows the server has not seen yet. Successful ops are
  recorded in `offline_ops` (migration `20261202000007_offline_queue.sql`, `record_offline_op()` prunes entries
  older than 30 days); a replay of an op already applied returns the stored result instead of writing again.
  `runLogged()` in `app/(app)/_actions/logged.ts` wraps the logging server actions (`lib/services/offline-ops.ts`).
- Day attribution: a replay passes the tap time; "today" ops (add task, quick-add water, new meal) land on the
  day the tap belongs to after the 04:00 rollover (`dayOfInstant`), task done keeps its `completed_at`, timer
  start/stop keep their times (a stop is never before its start).
- Pending UI: pure overlays (`lib/offline-overlay.ts`) fold queued ops over the server data in the task list,
  running timer, habits, water, mood/energy, metrics, trackers, workout sets and meal items, so changes keep
  showing instead of rolling back; tasks and sets say "Waiting to sync"; meals started offline show on Today.
- One badge for everything waiting ("3 changes and 1 photo waiting", "Offline · …" while offline), bottom left;
  tap syncs now. Sync runs on app load, `online` (backoff reset), returning to the foreground and every 30 s;
  one tab replays at a time (Web Locks). The photo queue joins the same runner; a photo of a meal created
  offline waits until that meal exists.
- Settings, libraries, planning, notes, reflections, deletes/restores and other non-logging actions are online
  only: offline they return "You're offline. This change needs a connection." as a normal error toast instead of
  failing silently or throwing.
- Service worker (v2): still network first for pages and never caches data requests. A cached page now also
  caches every `/_next/static` file it references, and the page tells the worker about assets it loaded before
  the worker took control, so Today and an open workout reload offline from the last cached copy and logging
  works from there.
- Tests: unit `tests/unit/offline-queue.test.ts` (ordering, idempotent enqueue, backoff, permanent vs transient,
  day attribution around 04:00, overlays); RLS `tests/rls/offline-queue.test.ts` (replay adds water once, op lands
  on the day it was made, creates keep the op id, timer stop clamp, `offline_ops` privacy); Playwright
  `tests/e2e/offline.spec.ts` (task done + water + habit + set offline, offline reload, badge, sync, persisted once).

#### Assumptions

- Gym status (went/rest/skipped), notes, reflection, close day, time-entry edits, "add from My Foods/Open Food
  Facts" and meal type/time edits are not in the owner's logging list, so they stay online only.
- Only replays use the client's clock; a direct online call uses server time, and a client time in the future
  is clamped to now.
- A meal started offline stays on Today ("Waiting to sync") instead of opening `/meal/[id]`, which cannot load
  offline; its items are added once back online.
- Database errors other than constraint/data/permission errors are marked `retryable` in `dbFail`, so the queue
  retries them instead of dropping the change.
- Pages the device never opened while online cannot render offline (server components); they show the existing
  `/offline` page. Opening or reloading a page offline uses its last cached copy (verified for Today and a
  workout); in-app link taps offline depend on Next.js falling back to a full page load.

### Slice G — search_foods agent tool and deterministic e2e (FR-FOOD-5, FR-AGT-2)

- `search_foods` agent tool (read scope): My Foods first, then Open Food Facts, by name or barcode. Results give
  kcal and grams with a `basis` (`serving` or `100g`); My Foods results carry `food_id` for `log_meal`.
- `save_food` takes an optional `barcode`: the food is saved with `source = openfoodfacts`, and a barcode already
  in My Foods is reused (`existed: true`).
- e2e: one shared helper (`tests/e2e/server-actions.ts`) waits for the server action request the test itself
  started, skipping the app's background actions (photo queue, deleted-photo sweep); optimistic gym sets are
  waited on until saved; `networkidle` waits replaced with specific action waits; other timing fixes.

#### Assumptions

- Open Food Facts results are logged through `log_meal` as free values (totals) rather than a new item shape;
  the tool description tells agents to multiply by the amount eaten.

### Slice D — Insights (FR-ANL-2, FR-ANL-3, FR-ANL-4, FR-ANL-5)

- FR-ANL-2: `/insights` range picker (7 days, 30 days, 90 days, 1 year, custom) kept in the URL
  (`?range=7d|30d|90d|1y` or `?range=custom&from=&to=`); custom ranges are clamped to today and at most 731 days.
- FR-ANL-3: charts for day score, task completion, hours by category, gym days per week with streaks, weekly
  volume per muscle group (sets × reps × kg), calories in vs out with target line, protein vs target, weight with
  a 7-day moving average, sleep vs mood; plus a PR timeline (heaviest weight and Epley 1RM = kg × (1 + reps/30)).
- FR-ANL-4: "What works" panel comparing average day score and mood on days with vs without each factor (gym
  day, slept ≥ 7 h, planned the night before, protein target hit, each day tag, each yes/no tracker), with sample
  sizes, only factors with ≥ 5 days on each side, labelled "Correlation, not cause."
- FR-ANL-5: most-skipped tasks (by title, case-insensitive) and most common skip reasons.
- Migration `20261202000004_insights.sql`: `get_insights(p_user_id, p_from, p_to)` security-invoker SQL function
  returning every aggregate as JSON (one round trip; the screen uses two with the profile read).
- Service `getInsights(ctx, { from, to })` in `lib/services/insights.ts` returns numbers only (for the MCP
  `get_insights` tool). Pure helpers in `lib/insights.ts` with unit tests; DB tests in `tests/rls/insights.test.ts`;
  Playwright `tests/e2e/insights.spec.ts`.
- Charts use shadcn's chart component (Recharts), loaded through `next/dynamic` only on Insights; tap tooltips on
  touch screens, fewer axis labels on phones, two-column grid from 1024 px, empty states per chart and for ranges
  with fewer than three logged days.

#### Assumptions

- Sleep logged on a day is the night before it, so "sleep vs next-day mood" and "slept ≥ 7 h" pair a day's sleep
  with that same day's mood and score.
- Gym day = `gym_status = 'went'` or a logged (not planned) workout. Streak counts consecutive gym days; planned
  rest days keep a streak without adding to it; skipped or unlogged days break it, except the last day of the
  range while it is still unlogged. Streaks are computed within the selected range.
- "Planned the night before" = at least one task on the day created before the day started (day start hour in the
  profile timezone). "Protein target hit" only counts days with food logged and a protein target set.
- Factor universe: days with a score or a mood. Tags compare tagged days with all other days; yes/no trackers
  compare explicit yes with explicit no (unlogged days are left out).
- A PR is a day whose best weight or best Epley 1RM for an exercise beats every earlier day; the first session of
  an exercise is a baseline, not a record. "Calories out" is kcal burned in logged workouts (no BMR).

### Slice A — Planning (FR-PLAN-3/4/5/6, FR-TASK-5)

- FR-PLAN-3: Plan tomorrow → Workout: pick a workout template (a planned `workouts` row, `is_planned = true`,
  type from the template's most common exercise type) or "Rest day" (`days.gym_status = rest_day`); tap again or
  "Clear plan" to clear. Today's Gym card shows the planned workout with "Start": it becomes the real workout
  (`is_planned = false`, `started_at = now`, template kept) and opens the logger.
- FR-PLAN-4: Plan tomorrow → Meals: tap My Foods items into a planned meal per type (one serving each, values
  copied), remove with undo; planned kcal and protein against targets. Today's Food card lists planned meals as
  "not counted". Score, `daily_summary` and Today's totals already skip `is_planned` rows (checked, unchanged).
- FR-PLAN-5: Plan tomorrow → Timeline: 30-minute grid, timed tasks as blocks (overlaps side by side). Phones and
  tablets tap a block to edit it; desktop (≥ 1024 px, mouse) drags a block to move it or its bottom edge to
  resize (15-minute snap), optimistic with rollback. On desktop the timeline sits beside the lists.
- FR-PLAN-6: Settings → Recurring tasks: daily, weekdays or weekly on chosen days, optional start and estimate,
  pause, delete with undo. `ensure_day` already inserts tasks from active rules once, on day creation (verified,
  no migration needed).
- FR-TASK-5: plan vs actual per task (planned minutes vs tracked minutes, planned start vs first time-entry
  start, "20m late / early / on time") in Today's task sheet and on the Day view.
- Services `lib/services/{planning,recurring}.ts`, schemas `lib/schemas/planning.ts`, pure helpers
  `lib/{timeline,recurrence,plan-actual,planning}.ts` with unit tests; Playwright `tests/e2e/planning.spec.ts`.

#### Assumptions

- Planning (workout, meals, timeline) is for tomorrow only, matching the "Plan tomorrow" screen.
- One planned workout per day: picking another template replaces it; a template and a rest day exclude each
  other. Starting a planned workout sets the gym status to "went" only when none was set.
- A rule saved after tomorrow's day already exists is added to tomorrow once (if the weekday matches and the day
  has never had a task from that rule, deleted ones included); today is never changed. Deleting or pausing a rule
  keeps tasks already created.
- Timeline blocks without an end last the estimate, else 30 minutes; blocks stop at midnight (stored as 23:59).
  Tasks after midnight but before the day start hour show at the top of the grid.
- Plan vs actual counts finished time entries only; a running timer shows as "+ running".
- Planned meals are not copied into eaten meals; the owner logs what was actually eaten as usual.

### Slice C — Journal, habits, trackers, History (FR-JRNL-3/4/5, FR-HAB-2/3, FR-HIST-3/4/5)

- FR-JRNL-4: tags on days, tasks and notes (`lib/services/tags.ts`): chip input with autocomplete that creates tags
  on the fly ("#Deep Work" → `deep-work`), on Reflect (day tags), in the task sheet and in the Day view edit mode;
  removing a tag has a 5-second undo. Settings → Tags lists tags with use counts, renames and deletes with undo.
- FR-JRNL-5: "What worked" / "What didn't" verdicts on Reflect and in the Day view edit mode; shown on the Day view.
- FR-JRNL-3: reflections, verdicts, day notes, workout notes and meal notes on the Day view render through the safe
  Markdown renderer (`components/markdown.tsx` over `lib/markdown.ts`).
- FR-HAB-2: a habit whose target starts with a number ("20 min") is numeric: its Today chip opens a sheet to log
  the amount (or "Done" = the target) and shows progress ("15 / 20 min"); done when value ≥ target
  (`setHabitValue`). Other habits stay yes/no toggles. The Day view shows progress.
- FR-HAB-3: custom trackers (number + unit, yes/no, 1–5, text, duration in minutes) in Settings → Trackers; a Today
  "Trackers" card with one quick control each (taps save at once, numbers and text on Enter/blur, optimistic with
  rollback toast); values on the Day view. Services `listTrackers`, `listTrackerValues`,
  `setTrackerValue(ctx, { trackerId, dayId | date, value })` for MCP and Insights.
- FR-HIST-3: full-text search (`search(ctx, { q, filters })` over SQL `search_history`) across task titles, notes,
  reflections and verdicts, meal notes and meal item names, using `websearch_to_tsquery('simple', …)` with GIN
  expression indexes; results grouped by date with `ts_headline` snippets, highlighted without rendering HTML.
- FR-HIST-4: History filters (tag, gym yes/no, mood range, date range) in the URL; matching days get a dot and the
  rest fade on the calendar, month navigation keeps the filters, and without search text the matching days are
  listed (SQL `history_filter_days`, service `filterDays`).
- FR-HIST-5: `/history/photos`, meal photos by date for one month per page with signed thumbnail URLs, lazy
  images and tap-to-open meal.
- Migration `20261202000003_journal_history.sql`; RLS test for the two new functions; unit tests in
  `tests/unit/journal-history.test.ts`; Playwright `tests/e2e/journal-history.spec.ts`.

#### Assumptions

- Search uses GIN expression indexes instead of stored tsvector columns, so `select *` payloads stay small; the
  existing `notes.search` (english) column is left as is.
- A tag filter matches a day when the day, one of its tasks, or a note on the day or on one of its tasks has the
  tag. "Gym yes" means status "went" or a logged (not planned) workout.
- Tags are stored lower case with words joined by "-". Re-creating a deleted tag starts it with no links; renaming
  onto an existing name is refused. Notes can be tagged through the service (and MCP); there is no note tag UI.
- Numeric habit targets come from the free-text target's leading number; toggling such a habit is replaced by
  logging an amount. Habit values are not part of the day score beyond the existing done flag.
- Tracker values of deleted trackers are hidden; paused trackers still show logged values on the Day view.
  Writing a tracker value for a past date without a day row creates that day as closed (as the Day view edit does).
- Search returns at most 50 hits (newest dates first); the matching-days list shows the newest 60.
- The workout logger screen still shows workout notes as plain text (left to the gym slice to avoid conflicts);
  the Day view renders them as Markdown.

### Slice E2 — Agent tools for Phase 3 features (FR-AGT-2/3/4/8)

- New tools in the registry (so MCP, REST and OpenAPI all get them): `search` (read, over `search` from slice C,
  date/tag/gym/mood filters, snippets with matches in `**bold**`), `get_insights` (read, over `getInsights`, range
  checked in the tool so a bad range is a 400), `list_trackers` (read, trackers with their value on a date) and
  `set_tracker_value` (write, tracker by name or id, value checked against the tracker type, audited with undo:
  a new value is soft-deleted, a changed one restored). `tracker_values` joins the audit tables and Agent activity
  wording ("1 tracker value").
- `plan_day` now also plans a workout (`workout_template` / `workout_template_id`, or `rest_day: true`) and meals
  from My Foods (`meals: [{ type, food | food_id }]`) through slice A's `planWorkout` / `addPlannedMealItem`;
  tasks became optional (at least one of tasks, workout or meals). Names are resolved before anything is written;
  undo restores the previous planned workout and gym status and removes the planned meal items and new meals.
- SQL review for the agent (service-role) context: `search_history`, `history_filter_days` and `get_insights` are
  security invoker, never read `auth.uid()`, and filter every table (or join through a row) by `p_user_id`; a
  browser session passing another id gets nothing (RLS), a service-role caller only the given id. No migration
  needed (`20261202000006_agent_tools.sql` not created). `setTrackerValue`, `planWorkout` and
  `addPlannedMealItem` set `user_id` explicitly, so column defaults on `auth.uid()` are not relied on.
- `search_foods` stays a TODO stub until the Open Food Facts slice lands.
- Tests: unit schemas for the new tools and the snippet helper (`agent-tools.test.ts`); RLS
  (`tests/rls/agent.test.ts`): the three p_user_id functions from another browser session and from the service
  role, search/insights isolation, tracker value create/update + undo, plan_day workout/rest/meals + undo;
  Playwright `agent-access.spec.ts` adds search (REST), get_insights (MCP), set_tracker_value (MCP) + undo in Agent
  activity.

#### Assumptions

- Trackers, workout templates and My Foods items are matched by exact name, case-insensitive; unknown names fail
  with the list of choices (My Foods lists the first 30).
- `plan_day` meals add one serving per entry (as the Plan tomorrow screen does); repeat an entry for two servings.
- `set_tracker_value` defaults to today and refuses future dates (as the service does); writing a past date without
  a day row creates that day closed, and that day row is not undone.

### Slice E — Agent access core (FR-AGT-1–8)

- FR-AGT-1: More → Agent access creates tokens (`dl_` + 32 random bytes, base64url) with a name, read or read & write
  scope and optional expiry (7/30/90/365 days). The token is shown once with a copy button and the
  `claude mcp add` command; only its SHA-256 hash and a 6-character prefix are stored. List shows created, last used,
  expires and revoked/expired state; revoke takes effect on the next request.
- FR-AGT-2: stateless Streamable HTTP MCP server at `/api/mcp` with the official `@modelcontextprotocol/sdk`
  (`WebStandardStreamableHTTPServerTransport`, JSON responses, a new server per request). GET/DELETE answer 405.
- FR-AGT-3: `POST /api/v1/<tool>` mirrors every MCP tool with the same Zod schemas; `GET /api/v1` lists the tools for
  a token; `GET /api/v1/openapi.json` is OpenAPI 3.1 generated from the schemas with `z.toJSONSchema`.
- FR-AGT-4: one registry (`lib/agent/tools/*`: name, description, Zod input, example, scope, handler) drives MCP, REST
  and OpenAPI; handlers call `lib/services/*`. Bearer auth hashes the token, looks it up with the server-only
  service-role client and builds a `ServiceContext` for the owner. New `ensure_day_for(user_id, date)` runs
  `ensure_day` for that user: a browser session may only pass its own id, the service role any owner id (the JWT
  claims are switched for the call only). `ensureDay()` now always calls it, so UI and agents share one path.
- Tools in this slice: `get_day`, `list_days`, `plan_day` (tasks), `add_task`, `update_task`, `delete_task`,
  `start_timer`, `stop_timer`, `log_time_entry`, `log_workout`, `update_workout`, `log_meal`, `update_meal`,
  `save_food`, `log_metrics`, `write_reflection`, `add_note`, `get_photo_upload_url`, `export_data`. TODO stubs (not
  registered): `search`, `get_insights`, `search_foods`, `set_tracker_value`.
- FR-AGT-5: read tokens get 403 on write tools (MCP: tool error with the same message).
- FR-AGT-6: every agent write is stored in `agent_audit_log` server-side (input with secrets redacted, affected rows,
  previous values). More → Agent activity lists it with one-tap Undo (creates → soft delete, updates → previous
  values) for 7 days and Restore for agent deletes (soft) for 30 days. Undo runs through the owner's session, so RLS
  and the score triggers apply.
- FR-AGT-7: 60 requests/minute per token counted in Postgres (`private.agent_rate_limits`,
  `agent_rate_hit()`, also stamps `last_used_at`), `429` + `Retry-After` and `RateLimit-*` headers; 1 MB body cap
  (`413`). Meal photos go through `get_photo_upload_url` (signed upload URL + photo row).
- FR-AGT-8: descriptions state units (kg, kcal, grams, minutes), dates `YYYY-MM-DD` in the owner's time zone and
  24-hour `HH:MM`; each tool carries one example input (in the description, JSON Schema `examples` and OpenAPI).
- `/api/v1` and `/api/mcp` skip the cookie-session proxy; they accept bearer tokens only. CSP unchanged.
- Hardening found by the new tests: with the service-role client RLS cannot catch a foreign id, so `createTask` now
  checks the day and category belong to the caller, `updateTask` the category, and `addSet` the exercise
  (`lib/services/ownership.ts`).
- Service additions reused by tools: `listDaySummaries`, `ensureLoggableDay`, `getTask`, optional `date` on
  `startWorkout` / `createMeal` (back-filling), `createPhotoUpload`, `exportAllData` (`lib/services/export.ts`).
- Migration `20261202000005_agent_access.sql`; docs in `docs/AGENTS.md`.
- Tests: unit (`agent.test.ts`, `agent-tools.test.ts`: token format/hash/bearer/scope, redaction, rate window and
  headers, body cap, undo plan and windows, registry examples and JSON Schemas), RLS (`tests/rls/agent.test.ts`:
  browser cannot read hashes or write the audit log, `ensure_day_for` rules, 61st request refused, agent context
  cannot touch another user's rows, audited write + undo, delete + restore, photo upload, export), Playwright
  `agent-access.spec.ts` (token in Settings → REST → MCP initialize/tools/list/tools/call → read-only 403 → undo →
  revoke → 401).

#### Assumptions

- REST shape: one `POST /api/v1/<tool_name>` per tool with the tool's JSON input (simplest exact mirror of MCP),
  rather than resource-style paths. The OpenAPI spec is public (no data); every tool call needs a bearer token.
- `token_prefix` is the first 6 characters (`dl_` + 3), as the PRD says.
- Dates default to today in the owner's time zone; `plan_day` defaults to tomorrow and refuses past dates.
  Logging tools refuse future dates. Past-date `log_workout` needs start and end; past-date `log_meal` needs a time.
- `add_task` on today is unplanned unless `unplanned: false`; on other dates it is planned.
- Set durations are given in minutes (stored as seconds); new exercise names are added to the library with the
  type's default MET.
- `get_photo_upload_url` supports meal photos (WebP/JPEG), registers the row straight away without a thumbnail (the
  UI falls back to the full image) and the URL lives 2 hours (Supabase's fixed signed-upload lifetime).
- `export_data` includes soft-deleted rows, token metadata (never hashes) and the audit log; no photo files.
- Undo never writes back `id`, `user_id`, timestamps, generated columns or `score` (triggers recompute it). The
  `days.status` change from planned to in progress and `foods.use_count` bumps are not reverted.
- A failed audit insert is logged server-side but does not fail the already-saved write.
- Other slices' SQL helpers that rely on `auth.uid()` (e.g. search, add water) will need the same treatment as
  `ensure_day_for` before their agent tools are registered.

### Slice B — Gym and food extras (FR-GYM-5/6/7, FR-FOOD-5/6, FR-MOB-6)

- FR-GYM-5: workout templates in Settings → Templates (name, ordered exercises with default sets and reps; edit
  replaces the items; soft delete with undo); "Save as template" on `/workout/[id]`; "From a template" on the Today
  gym sheet and `/workout/new`. A workout started from a template keeps `template_id` and shows each template
  exercise with planned set rows pre-filled from the last workout that logged it (set 1 ← set 1 …); one tap logs a
  planned row. Services: `lib/services/templates.ts`; pure helpers `lib/templates.ts`.
- FR-GYM-6 / FR-MOB-6: rest timer pill above "Finish workout", started by logging a set; 90 s default, ±15 s,
  remembered per device (`localStorage`); at zero `navigator.vibrate` (ignored on iOS) and a short Web Audio beep.
- FR-GYM-7: personal records (heaviest weight, best Epley e1RM) computed from sets on read (`lib/prs.ts`,
  `lib/services/records.ts`): "New PR" toast when a set breaks one, PR badge on the set, best weight / e1RM on each
  exercise card, and a "Personal records" list in Settings → Exercises. `listPersonalRecords(ctx, { from, to })`
  returns dated PR events for Insights; `addSet` now also returns `prs`.
- FR-FOOD-5: "Search foods or barcode" on the meal screen: name search and a typed barcode lookup, My Foods first,
  then Open Food Facts (`searchFoods(ctx, query)` in `lib/services/food-search.ts`, server-side only, User-Agent
  `Daylog/1.0 (personal app)`, 8 s timeout, friendly errors). Results say "Per serving (…)" or "Per 100 g", can be
  added to the meal or saved to My Foods (`source = 'openfoodfacts'`, `barcode`; an already saved barcode is
  reused). `OFF_BASE_URL` overrides the API origin; e2e points it at `tests/e2e/off-fixture-server.mjs`. The CSP
  is unchanged (the browser never calls Open Food Facts).
- FR-FOOD-6: water row on Today's Food card (+250 ml, − 250 ml, optimistic with rollback toast, progress against
  `profiles.water_target_ml`, already in Settings → Profile); quick add → Water logs 250 ml in two taps with Undo.
  Migration `20261202000002_gym_food.sql`: `add_water(day_id, delta)` (atomic, never below 0, security invoker)
  and two partial indexes (sets by exercise, foods by barcode).
- Tests: unit tests for PRs, templates, Open Food Facts conversion (fixture JSON in `tests/fixtures/`), rest timer
  and water; RLS test for `add_water`; Playwright `gym-extras.spec.ts` and `food-extras.spec.ts`.

#### Assumptions

- PRs need a baseline: the first workout of an exercise sets it without PR events; later a set is a PR when it
  beats (not ties) every earlier set of that exercise, including earlier sets of the same workout. Only sets with a
  weight > 0 and reps ≥ 1 count; planned and deleted workouts are ignored. Order is the workout's day, then when
  the set was logged.
- Starting from a template uses the strength type when the template has a strength exercise, else the type of its
  first exercise. Planned rows: the template's set count (else last time's, else 3); last-used values win over the
  template reps. Removing a template exercise from the workout screen hides it for that visit only.
- "Save as template" stores each exercise's number of sets and its last reps.
- The rest timer runs only on workouts in progress; ±15 s changes the current countdown and the remembered length
  (15 s–10 min). "Rest over" stays 20 s.
- Open Food Facts values are per serving when the product lists both kcal and protein per serving, else per 100 g
  (kJ converted when kcal is missing). Items are added as quantity 1 of that amount. Name search uses
  `/cgi/search.pl` (the v2 API has no full-text search).
- Water is a single +250 ml step; the Today water row is not part of the day score.

## Phase 2 — Daily loop (in progress)

Foundation slice:

- FR-DAY-1/2/3: `ensure_day(date)` creates the day (plus tasks from active recurring rules, once); the local date
  follows the profile time zone and day start hour (`lib/day.ts`); opening Today closes every earlier open day.
- FR-ANL-1: `recompute_day_score(day_id)` in SQL, kept current by triggers on tasks, workouts, meals, meal items,
  habit logs and `days.gym_status`; weights and the skip opt-in are edited in Settings → Profile.
- `daily_summary` view (`security_invoker`): kcal in/burned/net, protein, task counts, minutes tracked (total and by
  category), gym, habits, mood, energy, score.
- FR-GYM-8 helpers: `estimateKcal`, `metForWorkout`, `calorieAdherence` (`lib/calories.ts`).
- FR-SET-1/2: Profile and targets, Categories, Exercises, My Foods and Habits in Settings, with Zod-validated server
  actions over `lib/services/*`, toasts and soft delete with a 5-second undo.
- FR-MOB-1–5 groundwork: app shell with bottom tabs (< 640 px), rail (640–1023 px) and sidebar (≥ 1024 px), safe
  areas, 44 px targets, 16 px inputs, keyboard inset for bottom sheets; running-timer bar on every screen; Today
  sections with empty states; quick-add sheet; "Install on iPhone" help; route stubs for Plan, Reflect, History,
  Day, Insights, Meal and Workout.
- PWA: manifest, generated icons (192/512/maskable, apple-icon), hand-written service worker (network-first pages
  with offline fallback, cache-first static assets, never Supabase/auth/API), registered in production.
- Tests: SQL score and `ensure_day` cases on the local stack, RLS for the new view and functions, unit tests for day
  rollover and calories, Playwright smoke tests on the four PRD viewports (new CI job `e2e`).

### Assumptions

- Day score: a component with no data that day (no tasks; no gym status; no eaten meal items or no kcal target; no
  active habits) is left out and the remaining weights are rescaled to 100; with no data at all the score is empty.
- Task component = done ÷ all non-deleted tasks of the day, planned and unplanned. With the opt-in, skipped tasks
  that have a reason leave the denominator; skipped tasks without one still count.
- Calories component: within ±10 % of the target scores full, falling linearly to zero at ±50 %. Planned meals and
  planned workouts are not counted as eaten or burned.
- Habits component and `habits_total` use the habits active now, so pausing a habit changes past days only when
  they are recomputed.
- Scores are recomputed by triggers on every relevant write. Saving the profile recomputes today only; past days
  keep their stored score.
- Workout kcal estimate uses the mean MET of the exercises logged in the session, else the type default (strength
  5.0, cardio 7.0, sport 7.0, mobility 2.5). No baseline (resting) burn is added to kcal burned or net kcal.
- `recurring_rules.days_of_week` uses 0 = Sunday … 6 = Saturday (Postgres `dow`).
- Minutes tracked count finished time entries only; the running timer is shown separately.
- Seed: the owner chose to start empty. Only five default categories (Work, Health, Learning, Personal, Errands)
  are created for each new user and backfilled once for existing users without categories.
- Types are generated from the local stack (`pnpm db:types`), not from the linked project.
- e2e runs build into `.next-e2e` with the local stack's keys and a test owner (`e2e-owner@example.test`), so the
  production `.next` build and `.env.local` are never used by tests.

### Slice D — Body metrics, habits, History and Day view

- FR-HAB-1: body metrics (weight, sleep hours, sleep quality, steps) per day in `day_metrics`, edited in a bottom
  sheet from the Today "Body" card or quick-add → Metric (`/?log=metric`).
- FR-HAB-2: Today habits row with optimistic toggle chips (`habit_logs` upsert); empty state links to Settings.
- FR-DAY-3 / FR-ANL-1 display: Today header shows a status badge and an accessible score ring ("—" without data).
- FR-HIST-1: `/history` month heat-map from `daily_summary` (Monday-first, five accent steps, neutral for no
  data), month navigation, today ringed; fits 360 px.
- FR-HIST-2: `/day/[date]` read-only view: plan vs actual tasks (skip reasons, unplanned, carried), time worked by
  category, workouts with sets and kcal, meals with signed photo thumbnails and totals, metrics, mood/energy,
  habits, reflection and notes; edit mode for past dates; friendly states for invalid and future dates.
- Services: `lib/services/{metrics,habit-logs,history}.ts`; pure helpers in `lib/history.ts` with unit tests;
  Playwright `tests/e2e/history.spec.ts`.

#### Assumptions

- Day view "Edit" on today goes to Today; on a past date it edits mood, energy, the three reflection fields and
  metrics. Editing a past date with no day row creates it as `closed` without recurring tasks.
- Notes and reflections render as plain text with line breaks until a Markdown renderer exists.
- History calendar never navigates past the current month; future dates are shown but not tappable.
- Score colour steps: 0–19, 20–39, 40–59, 60–79, 80–100.

### Gym slice (FR-GYM-1/2/3/4/8)

- Today gym card: went / skipped (reason sheet with quick reasons) / rest day, one tap each (tap again to clear);
  "Start workout" with a type picker; today's workouts with duration and kcal labelled "estimate" or "watch".
- `/workout/[id]`: exercise cards with set rows (reps ± 1, kg ± 2.5, optional RPE; cardio min:sec, km, avg HR);
  the next set pre-fills from the previous set in the workout, else the last time the exercise was logged; edit
  and delete sets (undo toast); searchable exercise picker with inline "new exercise"; finish with session RPE,
  notes, editable start/end times and a "kcal from your watch" override; soft delete with undo.
  `/workout/new` is the type picker used by quick add (Workout in 3 taps).
- `lib/services/workouts.ts`, `lib/schemas/workouts.ts`, pure helpers in `lib/workouts.ts` and `lib/zoned-time.ts`.

#### Assumptions

- A skip needs a reason (PRD: "skipped (with reason)"). Starting a workout sets the day to "went" only when no
  status was set.
- Strength exercises log reps × kg; cardio, sport and mobility exercises log time, distance and heart rate.
- Exercises picked but not logged yet live only on screen until their first set is saved.
- The kcal estimate is recomputed whenever times change or sets change on a finished workout; weight is the latest
  `day_metrics.weight_kg`, else `profiles.weight_kg`, else no estimate (with a link to set it in Settings).
- Start/end times are edited as wall time in the profile time zone; the browser decides 12/24-hour display of the
  native date-time input.

### Food slice (FR-FOOD-1, 2, 3, 4, 7)

- Quick-add "Meal" opens the rear camera directly; after the shot a meal is created (type guessed from the local
  hour) and `/meal/[id]` opens while the photo compresses and uploads in the background. Today's Food card also
  has "Snap meal" and "Without photo".
- Photo pipeline (`lib/photos/`): on-device WebP (≤ 1600 px, q 0.8) plus a ≤ 320 px thumbnail with EXIF
  orientation applied and metadata dropped; upload to `photos/{user_id}/{yyyy}/{mm}/{uuid}.webp` and
  `{uuid}_thumb.webp`; IndexedDB retry queue (on `online`, app load and every 30 s) with an "N photos waiting"
  badge; display through 1-hour signed URLs.
- `/meal/[id]`: photos (add, view, delete with undo), type, 24-hour time, note, items with kcal/protein required and
  carbs/fat optional, My Foods search (most used first) with one-tap copy, ×0.5/×1/×1.5/×2 per item, "Save to My
  Foods" per item and "Save whole meal as combo"; meal delete with undo, then its photo files are removed by a
  server action.
- Today's Food card: meals with thumbnail, type, time and kcal; kcal and protein against targets, kcal burned
  (estimate) and net kcal from `daily_summary`.

#### Assumptions

- Meal type from the hour: breakfast < 11, lunch < 16, snack < 19, dinner after; hours before the day start hour
  count as a snack. The guess uses the profile time zone on the server.
- `meal_items.kcal`/macros store the totals for the item's quantity; scale buttons set the quantity to the factor
  and recompute from one serving (totals ÷ quantity). Saving an item to My Foods saves one serving.
- Storage `yyyy/mm` comes from the photo's UTC capture time. Browsers that cannot encode WebP upload JPEG (`.jpg`).
- Photo and meal files are purged by the client 6 s after a delete without Undo; if the app closes first, a
  sweep on the next app load purges anything deleted more than 30 s earlier.
- Signed URLs are created per render (not cached between requests).
- The meal time field is a numeric text field ("1330" → "13:30") so it is always 24-hour.

### Slice A — Tasks, timer, Plan tomorrow, Reflect, Close day (FR-DAY-3, FR-PLAN-1/2, FR-TASK-1–4, FR-JRNL-1–3, FR-MOB-4)

- Today task list: timed tasks in start order, then untimed by priority; category dot, P1–P3, carry count,
  unplanned flag and tracked time. Tap the circle to toggle done (optimistic); swipe right = done, left = skip
  (pointer events), with visible buttons as fallback; skip asks for an optional one-line reason.
- Task detail sheet: done/skip/timer, manual time entries (add, edit, delete with undo, 24-hour input that also
  accepts `1400`), Markdown notes on the task, edit and delete with undo. "Log time" covers entries with no task.
- Timer: one running per user (stop-then-insert, retry once on the partial unique index); starting sets the task
  to `doing`; finishing or skipping a task stops its timer. The running timer bar has a stop button.
- Plan tomorrow: carry-over list of today's unfinished tasks (all selected, one tap to carry; copies link
  `carried_from_task_id` and carry count + 1, never twice into the same day); tomorrow's list with add, edit and
  delete with undo; estimated total.
- Reflect: three prompts, mood and energy (also on Today), day notes in Markdown (safe renderer in
  `lib/markdown.ts`: everything escaped, links http/https/mailto only with rel=noopener). Quick add Task → Today's
  add sheet, Note → Reflect with the composer focused.
- Close day: full button from 18:00 local, otherwise under "Day options"; an empty reflection redirects to
  /reflect; a closed day can be reopened.
- Today, Plan and Reflect grids use `grid-cols-1` on phones so long titles truncate instead of widening the page.

#### Assumptions

- Tasks added on Today default to unplanned (a switch turns it off); tasks added on Plan tomorrow are planned.
- Carried-over originals stay on today as unfinished; only the copy moves to tomorrow.
- Manual time entries: times before the day start hour belong to the next calendar date; end must be after start
  and the start may not be in the future. Deleting a running entry also ends it.
- Reopening a closed day sets it to `in_progress`.
- Tapping a mood or energy value sets it; values are not cleared from the picker.

## Phase 1 — Foundation

- Next.js 16 (App Router, TypeScript strict), Tailwind v4, shadcn/ui scaffold.
- Supabase schema for every table in PRD §5 with RLS (four owner policies each), `updated_at` triggers,
  soft-delete columns, private `photos` bucket with per-user folder policies; generated types.
- Auth: email + password and magic link (FR §2); public sign-ups disabled; proxy rejects any session whose
  email is not `OWNER_EMAIL`; 30-day session cookies; invite / recovery links land on a set-password page.
- `GET /api/health` runs `select 1` (via `public.health_check()`), 200 `{"status":"ok"}` or 503 `{"status":"error"}`.
- Security headers: CSP, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`.
- CI: typecheck, lint, Prettier, unit tests, build, RLS test against the local Supabase stack, gitleaks.

### Assumptions

- Supabase project is in Singapore (`ap-southeast-1`), not Mumbai as the PRD states; owner chose to keep it.
  Vercel functions run in `sin1` to sit next to the database.
- Supabase CLI 3.x writes `supabase/config.jsonc` instead of `config.toml`; same settings.
- The owner invite is sent after the first production deploy so the email link opens the live app.
- `daily_summary`, `recompute_day_score()` and `ensure_day()` arrive in Phase 2 with the logic they need.
- The RLS test runs against the local Supabase stack in CI (real rows, two users), not against production.
- Seed CSVs (`docs/seed/`) are deferred to Phase 2, when they are first loaded.
- `/api/health` is reached through a `public.health_check()` RPC callable by the anon role; it returns
  the constant 1 and touches no table.
- The Vercel MCP server was not added; the existing Vercel connector and the Vercel CLI cover setup.
- Free-tier Supabase cannot customise auth email templates without custom SMTP, so admin invites use the
  default email: the link returns the session in the URL fragment, read by the client page `/auth/callback`.
  Magic links use the PKCE `?code=` flow handled server-side by `/auth/confirm`.
