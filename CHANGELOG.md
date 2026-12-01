# Changelog

## Phase 3 — Full v1 (in progress)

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
