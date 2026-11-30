# Changelog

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
