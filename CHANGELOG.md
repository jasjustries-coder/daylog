# Changelog

## Phase 3 — Full v1 (in progress)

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
