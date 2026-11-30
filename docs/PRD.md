# Daylog — Personal Life Tracker PRD

Nov 30, 2026 · @Jaswanth

## 0. Before you start

Get these ready before handing the PRD to your agent. Do the account and secret steps yourself: browser agents are not allowed to create accounts on your behalf without asking, or to type passwords and API keys into sites.

### Accounts (all free, no card)

- [ ] GitHub: done. Public repo `jasjustries-coder/daylog` with a README. Public is fine because no secrets or personal data live in the code.
- [ ] Supabase: create a free organization and one project. Region: **Mumbai (ap-south-1)**, nearest to Hyderabad. Save the database password in your password manager. On the create screen under Data access, tick all three boxes: Enable Data API, Grant API access to new tables automatically, and Enable RLS on new tables automatically.
- [ ] Vercel: sign up on the **Hobby** plan with your GitHub login. Do not import the repo yet; the agent does that in Phase 1.
- [ ] UptimeRobot (optional): free account for the keep-alive ping and uptime alerts.

### Secrets to collect

Copy these from Supabase → Project Settings → API / Database. Put them in a local `.env.local` that is never committed. Claude Code pushes them to Vercel and GitHub Actions with the CLIs in Phase 1.

| Secret | Where it is used | Exposed to browser? |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | App, Vercel | Yes (safe) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` (publishable key) | App, Vercel | Yes (safe, protected by RLS) |
| `SUPABASE_SERVICE_ROLE_KEY` (secret key) | Server-only scripts, never the client | **No** |
| `SUPABASE_DB_URL` (session pooler connection string) | GitHub Actions backup job | **No** |
| `OWNER_EMAIL` | Allow-list check in middleware | No |

### Local tools

- [ ] Node.js 22 LTS and pnpm
- [ ] Git, signed in to GitHub (SSH or `gh auth login`)
- [ ] Supabase CLI (`npx supabase` works without a global install)
- [ ] Claude Code (or your agent setup) pointed at the cloned repo

### Decisions to write down first

These become seed data and settings. The agent should not guess them.

| Decision | Default to use if undecided |
| --- | --- |
| App name | Daylog |
| Timezone | Asia/Kolkata |
| Day rollover hour (for late nights) | 4:00 AM — anything logged before 4 AM counts as the previous day |
| Units | kg, cm, kcal, 24-hour time |
| Current weight and height | Needed for calorie-burn estimates |
| Daily calorie target and protein target | e.g. 2,200 kcal, 120 g protein |
| Gym split | e.g. Push / Pull / Legs / Rest |
| Task categories | Work, Health, Learning, Personal, Errands |
| Theme | System light/dark |

### Seed data to prepare (a simple list or CSV is fine)

- [ ] 20–40 meals you eat often, with rough kcal and protein (e.g. "2 roti + dal + sabzi ≈ 550 kcal, 18 g protein")
- [ ] The exercises you actually do (name, muscle group, type: strength/cardio/mobility)
- [ ] Habits you want to track daily (e.g. 8 glasses of water, 7 h sleep, no sugar)

## 1. Product overview

Daylog is a private, installable web app for one person to plan each day, log what actually happened, and see over time what works. It runs entirely on free tiers (Vercel Hobby + Supabase Free) and costs ₹0 per month.

### Problem

Plans, workouts, meals and reflections are scattered or not recorded at all. Without a record, there is no way to look back at a date or see which habits and routines actually produce good days.

### Goals

1. **Plan tomorrow in under 3 minutes:** tasks with time blocks, planned workout and planned meals.
2. **Log today in under 5 minutes total**, spread through the day from the phone: tasks done or skipped, actual times worked, gym session, meals with photos, mood and a reflection.
3. **Look back at any date** and see the full day: plan vs actual, workout, food photos, notes.
4. **See what works:** completion rates, gym consistency, workout volume, calories in vs out, and which factors (sleep, gym, planning) correlate with good days.
5. **Own the data:** stored in your own Supabase project, exportable to JSON/CSV, backed up weekly to your private GitHub.

### Non-goals (v1)

- Multiple users, sharing or social features
- Native iOS/Android apps (the PWA covers mobile)
- Wearable or Google Fit / Apple Health sync
- AI photo-to-calorie recognition (possible later, see Phase 5)
- Medical-grade nutrition accuracy; estimates are fine for trends

### Success criteria

| Measure | Target after 30 days of use |
| --- | --- |
| Days with a log entry | ≥ 25 of 30 |
| Median time to log a meal with photo | ≤ 30 seconds |
| App opens to Today screen on phone | ≤ 2 seconds on 4G |
| Monthly cost | ₹0 |
| Data loss incidents | 0 (weekly backups verified) |

## 2. Users, access and auth

v1 has exactly one account, the owner, with full access. The schema carries a role column so an admin/viewer split can be added later without a migration of existing data.

### Roles

| Role | v1 status | Can do |
| --- | --- | --- |
| `owner` (admin) | **Active** — you | Everything: read, write, delete, settings, export, import |
| `viewer` | Reserved, not built | Read-only access to selected dates or modules (e.g. a coach sees gym + food) |

### Auth requirements

- Supabase Auth with **email + password** and optional **magic link**. Passkeys are a nice-to-have if Supabase supports them at build time.
- **Public sign-ups disabled** in Supabase Auth settings. The owner account is created once, by invite email in Phase 0 or from the Supabase dashboard.
- Middleware rejects any session whose email is not `OWNER_EMAIL` (second lock beside RLS).
- Sessions persist for 30 days on the owner's devices so the phone stays logged in.
- Every table has Row Level Security on, with policies `user_id = auth.uid()` for select/insert/update/delete. No table is readable by the anon role.
- Storage bucket `photos` is **private**; images load through short-lived signed URLs (1 hour).
- Optional: TOTP two-factor via Supabase MFA, turned on from Settings.

## 3. Tech stack and free-tier constraints

One Next.js app on Vercel talks to one Supabase project; GitHub holds the code and the weekly backups. Use the latest stable version of each package at build time and pin it in the lockfile.

### Stack

| Layer | Choice | Why |
| --- | --- | --- |
| Framework | Next.js (App Router) + TypeScript (strict) | Server components, server actions, first-class on Vercel |
| UI | Tailwind CSS + shadcn/ui + lucide-react icons | Fast to build, consistent, accessible components |
| Forms and validation | react-hook-form + Zod | One schema validates client and server |
| Database | Supabase Postgres | Free, relational, RLS for security |
| Auth | Supabase Auth via `@supabase/ssr` | Cookie sessions that work with server components |
| File storage | Supabase Storage, private bucket `photos` | Same project, same RLS model |
| Charts | Recharts | Simple line/bar/area charts for analytics |
| Dates | date-fns + date-fns-tz | Timezone-safe day boundaries |
| PWA | Serwist (service worker) + web app manifest | Installable, offline shell, camera access |
| Image compression | browser-image-compression | Shrinks photos on the phone before upload |
| Food lookup | Open Food Facts public API (no key) | Free packaged-food nutrition data |
| Tests | Vitest (unit) + Playwright (end-to-end) | Agent can verify its own work |
| Hosting | Vercel Hobby | Free for personal, non-commercial projects; auto-deploy from GitHub |
| CI and backups | GitHub Actions | Free minutes for lint, tests, weekly DB dump |

### Free-tier limits and how the app stays inside them

| Limit (Supabase Free) | Risk | Mitigation built into the app |
| --- | --- | --- |
| Project pauses after 7 days without database activity | App goes down after a holiday | GitHub Actions cron runs a tiny query every 3 days; UptimeRobot pings a `/api/health` route that touches the DB |
| 500 MB database | Fills only if photos or blobs go into tables | Store only text and numbers in Postgres; photos go to Storage |
| 1 GB file storage, 50 MB max per file | \~5,000 photos at 200 KB | Compress on device to max 1600 px long edge, WebP/JPEG \~150–250 KB; generate a 400 px thumbnail; Settings shows storage used |
| 5 GB egress per month | Gallery views of full-size images | Lists show thumbnails only; full image loads on tap; cache signed URLs for their lifetime |
| No automatic backups | Losing years of history | Weekly `pg_dump` + Storage manifest committed to a private `daylog-backups` repo; manual JSON/CSV export in Settings |
| 2 active free projects | None for one app | Use a single project; local dev uses the Supabase CLI local stack, not a second cloud project |

Vercel Hobby is for personal, non-commercial use, which matches this project. Keep it that way.

## 4. Functional requirements

Every requirement has an ID so the agent can reference it in commits and tests. **P0** = MVP, **P1** = full v1, **P2** = later.

### 4.1 Day model

- **FR-DAY-1 (P0):** Every record belongs to a `day` (a date in the owner's timezone). A day row is created on first write for that date.
- **FR-DAY-2 (P0):** Day rollover respects the setting `day_start_hour` (default 4). A meal logged at 1:30 AM on the 15th belongs to the 14th.
- **FR-DAY-3 (P0):** Each day has a status derived from data: `planned`, `in_progress`, `closed` (owner pressed "Close day" or the next day started).

### 4.2 Planner (plan tomorrow)

- **FR-PLAN-1 (P0):** From Today, a "Plan tomorrow" screen lets the owner add tasks for the next day, each with title, category, priority (P1–P3), optional planned start/end time and estimated minutes.
- **FR-PLAN-2 (P0):** Unfinished tasks from today can be carried over in one tap (bulk select). Carried tasks keep a `carried_from` link and a carry count.
- **FR-PLAN-3 (P1):** Plan a workout for the day by picking a workout template or "Rest day".
- **FR-PLAN-4 (P1):** Plan meals by picking from My Foods; shows the planned kcal and protein total against targets.
- **FR-PLAN-5 (P1):** A visual time-block view of the planned day (vertical timeline, 30-minute grid, drag to resize on desktop).
- **FR-PLAN-6 (P1):** Recurring tasks (daily, weekdays, weekly on chosen days) auto-appear in plans.
- **FR-PLAN-7 (P2):** Copy a past day's plan as a template.

### 4.3 Tasks and time tracking

- **FR-TASK-1 (P0):** Task statuses: `todo`, `doing`, `done`, `skipped`. Skipping asks for an optional one-line reason (e.g. "too tired", "meeting overran").
- **FR-TASK-2 (P0):** Unplanned tasks can be added during the day and are flagged `unplanned`.
- **FR-TASK-3 (P0):** Start/stop timer on any task creates `time_entries` (start, end, duration). Only one timer runs at a time; the running timer shows on every screen.
- **FR-TASK-4 (P0):** Manual time entries can be added or edited after the fact ("worked 2–4:30 PM").
- **FR-TASK-5 (P1):** Plan vs actual per task: planned minutes vs tracked minutes, planned start vs actual start.

### 4.4 Gym and workouts

- **FR-GYM-1 (P0):** Each day records gym attendance: `went`, `skipped` (with reason), or `rest_day`.
- **FR-GYM-2 (P0):** A workout session has start/end time, type (strength, cardio, sport, mobility), notes and a perceived effort score (RPE 1–10).
- **FR-GYM-3 (P0):** Strength sets log exercise, set number, reps, weight (kg) and optional RPE. Cardio logs duration, distance (km) and average heart rate (optional).
- **FR-GYM-4 (P0):** Exercise library seeded from the owner's list; new exercises can be added inline.
- **FR-GYM-5 (P1):** Workout templates (e.g. "Push day") pre-fill exercises and the last-used weights and reps for each.
- **FR-GYM-6 (P1):** Rest timer between sets with a vibration/sound at the end.
- **FR-GYM-7 (P1):** Personal records detected automatically (heaviest weight, best estimated 1RM using Epley: weight × (1 + reps/30)).
- **FR-GYM-8 (P0):** Estimated calories burned per session = MET × body weight (kg) × hours. MET defaults per exercise type (strength 5.0, moderate cardio 7.0, running \~9.8, walking 3.5, mobility 2.5), editable per exercise. Always labelled "estimate". A manual override field accepts a value from a watch.
- **FR-GYM-9 (P2):** Optional gym photos (progress pics) stored in the same private bucket.

### 4.5 Food and meal photos

- **FR-FOOD-1 (P0):** A meal entry has type (breakfast, lunch, dinner, snack, drink), time, one or more items, optional photo(s) and a note.
- **FR-FOOD-2 (P0):** Each item has name, quantity, and kcal, protein, carbs, fat (protein and kcal required; carbs/fat optional).
- **FR-FOOD-3 (P0):** **My Foods** library: save any item or whole meal once, reuse with one tap, scale quantity (×0.5, ×1, ×1.5, ×2). Seeded from the owner's list.
- **FR-FOOD-4 (P0):** Photo capture uses the phone camera directly (`<input accept="image/*" capture="environment">`), compresses on device, uploads in the background with a retry queue if offline.
- **FR-FOOD-5 (P1):** Search packaged foods via Open Food Facts (name or barcode); results are converted to the item fields and can be saved to My Foods.
- **FR-FOOD-6 (P1):** Water tracker: tap to add 250 ml, daily target from Settings.
- **FR-FOOD-7 (P0):** Daily totals: kcal in, protein, kcal burned (gym estimate + optional baseline), net kcal, shown against targets.
- **FR-FOOD-8 (P2):** AI photo-to-calorie suggestion. Only if a free API tier is available at build time; never required for logging.

### 4.6 Journal and reflection

- **FR-JRNL-1 (P0):** End-of-day reflection with three prompts: *What went well?*, *What didn't?*, *What will I change tomorrow?* plus free-form notes.
- **FR-JRNL-2 (P0):** Mood (1–5) and energy (1–5) per day; optional mid-day check-ins.
- **FR-JRNL-3 (P0):** Notes can be attached to any entity (day, task, workout, meal) and support Markdown.
- **FR-JRNL-4 (P1):** Tags on days, tasks, notes (e.g. #travel, #sick, #deadline) for filtering in History and Analytics.
- **FR-JRNL-5 (P1):** Each closed day gets a "What worked" and "What didn't" verdict field, filled by the owner, that feeds Analytics.

### 4.7 Habits, body metrics and custom trackers

- **FR-HAB-1 (P0):** Daily body metrics: weight (kg), sleep hours, sleep quality (1–5), steps (manual).
- **FR-HAB-2 (P1):** Habits with a daily target, checked per day (e.g. "No sugar", "Read 20 min").
- **FR-HAB-3 (P1):** **Custom trackers** so the owner can add anything later without code: a tracker has a name and a type (`number` with unit, `yes_no`, `scale_1_5`, `text`, `duration`). Values are stored per day and show up in History and Analytics automatically.

### 4.8 History (look back at any date)

- **FR-HIST-1 (P0):** Month calendar where each date is coloured by its day score; tapping a date opens that day's full read-only view (edit button available).
- **FR-HIST-2 (P0):** Day view shows: plan vs actual tasks, time worked, workout with sets, meals with photo thumbnails, metrics, reflection and notes.
- **FR-HIST-3 (P1):** Full-text search across tasks, notes, reflections and meal names (Postgres full-text search).
- **FR-HIST-4 (P1):** Filters by tag, gym yes/no, mood range, date range.
- **FR-HIST-5 (P1):** Photo gallery of meals by date (thumbnails, lazy-loaded).

### 4.9 Analytics

- **FR-ANL-1 (P0):** Day score 0–100 = 40% task completion (done ÷ planned, excluding skipped-with-reason only if the owner opts in) + 20% gym (went or planned rest = full) + 20% calorie target adherence (within ±10% = full) + 20% habits completed. Weights editable in Settings.
- **FR-ANL-2 (P1):** Ranges: 7 days, 30 days, 90 days, 1 year, custom.
- **FR-ANL-3 (P1):** Charts: day score trend; task completion rate; hours tracked by category; gym days per week and streak; volume per muscle group per week (sets × reps × kg); PR timeline; kcal in vs out with target line; protein vs target; weight trend with 7-day moving average; sleep vs next-day mood.
- **FR-ANL-4 (P1):** **What works** panel: for each factor (gym day, slept ≥ 7 h, planned the night before, protein target hit, each tag, each yes/no tracker), compare average day score and mood on days with vs without it, with sample sizes. Show only factors with ≥ 5 days on each side. Label clearly as correlation, not cause.
- **FR-ANL-5 (P1):** Most-skipped tasks and most common skip reasons.
- **FR-ANL-6 (P2):** Weekly review screen every Sunday: summary numbers, best and worst day, and a prompt for next week's focus.

### 4.10 Settings and data

- **FR-SET-1 (P0):** Profile: name, timezone, day start hour, height, current weight, calorie/protein/water targets, units.
- **FR-SET-2 (P0):** Manage categories, exercises, My Foods, habits, custom trackers.
- **FR-SET-3 (P1):** Export all data as JSON (complete) and CSV (one file per table) in a zip; photos as a zip download link.
- **FR-SET-4 (P1):** Import from the JSON export (restore).
- **FR-SET-5 (P1):** Storage and database usage shown against free-tier limits, with a warning at 80%.

### 4.11 Agent access (API and MCP)

Any agent — Claude Code, Claude Desktop, scripts or other AI tools — can read, write, update and delete Daylog data through the app's own API. Agent writes go through the same service layer as the UI, so day rollover, validation and score recalculation always apply.

| Access path | Use for | How it connects |
| --- | --- | --- |
| Daylog MCP server (`/api/mcp`) | Everyday use: "log my lunch", "plan tomorrow", "what worked last month?" | Streamable HTTP MCP endpoint on Vercel, bearer token |
| Daylog REST API (`/api/v1/*`) | Scripts, phone shortcuts, agents without MCP | JSON over HTTPS, OpenAPI spec at `/api/v1/openapi.json`, bearer token |
| Supabase MCP server (official) | Development only: schema, migrations, debugging SQL | Scoped to the Daylog project; use read-only mode when just querying data |

- **FR-AGT-1 (P1):** Personal access tokens are created in Settings → Agent access with a name, scope (`read` or `read_write`) and optional expiry. The token is shown once, stored only as a SHA-256 hash, can be revoked, and records `last_used_at`.
- **FR-AGT-2 (P1):** MCP server at `/api/mcp` using the official MCP TypeScript SDK, stateless Streamable HTTP (fits Vercel serverless). Tools: `get_day`, `list_days`, `search`, `get_insights`, `plan_day`, `add_task`, `update_task`, `delete_task`, `start_timer`, `stop_timer`, `log_time_entry`, `log_workout`, `update_workout`, `log_meal`, `update_meal`, `search_foods` (My Foods + Open Food Facts), `save_food`, `log_metrics`, `write_reflection`, `add_note`, `set_tracker_value`, `get_photo_upload_url`, `export_data`.
- **FR-AGT-3 (P1):** REST endpoints mirror every MCP tool with the same Zod schemas; the OpenAPI spec is generated from those schemas.
- **FR-AGT-4 (P1):** One service layer (`lib/services/*`) is used by UI server actions, REST and MCP. No business logic is duplicated.
- **FR-AGT-5 (P1):** `read` tokens can call only read tools; write tools return 403 with a clear message.
- **FR-AGT-6 (P1):** Every agent write is recorded in `agent_audit_log` and shown in Settings → Agent activity, with one-tap undo for creates and updates within 7 days. Deletes made by agents are soft deletes (`deleted_at`), restorable for 30 days.
- **FR-AGT-7 (P1):** Limits: 60 requests per minute per token, 1 MB request body. Photos are uploaded through a short-lived signed upload URL from `get_photo_upload_url`, never as base64 in a tool call.
- **FR-AGT-8 (P1):** Tool names and descriptions are written for LLMs: units stated (kg, kcal, minutes), dates as `YYYY-MM-DD` in the owner's timezone, and one example input per tool.
- **FR-AGT-9 (P2):** OAuth 2.1 on the MCP endpoint so it can be added as a custom connector in claude.ai and the Claude mobile app. Bearer tokens already cover Claude Code and Claude Desktop.

**How agent requests are authorised:** the API route hashes the bearer token, looks it up in `api_tokens`, checks scope and expiry, then runs the service call on the server with the owner's `user_id`, filtering every query by that `user_id` explicitly. Tokens never reach Supabase directly, and the service role key never leaves the server.

**Connecting Claude Code:**

```
claude mcp add --transport http daylog https://<your-app>.vercel.app/api/mcp --header "Authorization: Bearer <token>"
```

## 5. Data model

All data lives in Postgres tables keyed to `user_id` and, where it belongs to a date, to `day_id`; photos live in Storage and only their paths are stored. The agent writes these as Supabase SQL migrations in `supabase/migrations/`.

### Conventions for every table

- `id uuid primary key default gen_random_uuid()`
- `user_id uuid not null default auth.uid() references auth.users on delete cascade`
- `created_at timestamptz default now()`, `updated_at timestamptz` maintained by a trigger
- RLS enabled; four policies (select/insert/update/delete) with `user_id = auth.uid()`
- Timestamps stored in UTC; the `days.date` column is the local date after applying the rollover hour
- Index on `(user_id, day_id)` for every day-scoped table

### Tables

| Table | Key columns | Notes |
| --- | --- | --- |
| `profiles` | `id` (= auth user id), `role` (`owner`/`viewer`), `display_name`, `timezone`, `day_start_hour`, `height_cm`, `weight_kg`, `kcal_target`, `protein_target_g`, `water_target_ml`, `score_weights jsonb` | One row, created by trigger on sign-up |
| `days` | `date` (unique per user), `status`, `mood`, `energy`, `gym_status` (`went`/`skipped`/`rest_day`), `gym_skip_reason`, `reflection_well`, `reflection_bad`, `reflection_change`, `verdict_worked`, `verdict_didnt`, `score`, `closed_at` | Center of the model |
| `categories` | `name`, `color`, `sort_order` | Task categories |
| `tasks` | `day_id`, `title`, `category_id`, `priority`, `status`, `planned_start`, `planned_end`, `est_minutes`, `is_unplanned`, `skip_reason`, `carried_from_task_id`, `carry_count`, `recurring_rule_id`, `sort_order`, `completed_at` | Plan and actual in one row |
| `recurring_rules` | `title`, `category_id`, `days_of_week int[]`, `est_minutes`, `planned_start`, `active` | Generates tasks when a day is created |
| `time_entries` | `day_id`, `task_id` (nullable), `started_at`, `ended_at`, `note` | `ended_at` null = timer running; partial unique index allows only one running |
| `exercises` | `name`, `muscle_group`, `type`, `met` | Library |
| `workout_templates` / `workout_template_items` | `name` / `template_id`, `exercise_id`, `position`, `default_sets`, `default_reps` | e.g. Push day |
| `workouts` | `day_id`, `template_id`, `is_planned`, `type`, `started_at`, `ended_at`, `rpe`, `kcal_estimate`, `kcal_override`, `notes` | One or more per day |
| `workout_sets` | `workout_id`, `exercise_id`, `set_no`, `reps`, `weight_kg`, `rpe`, `duration_s`, `distance_km`, `avg_hr` | Strength and cardio |
| `foods` | `name`, `serving_desc`, `kcal`, `protein_g`, `carbs_g`, `fat_g`, `source` (`manual`/`openfoodfacts`), `barcode`, `is_combo`, `use_count` | My Foods; sort by `use_count` |
| `meals` | `day_id`, `type`, `eaten_at`, `is_planned`, `note` |  |
| `meal_items` | `meal_id`, `food_id` (nullable), `name`, `quantity`, `kcal`, `protein_g`, `carbs_g`, `fat_g` | Values copied from the food at log time so later edits to My Foods don't rewrite history |
| `photos` | `entity_type`, `entity_id`, `storage_path`, `thumb_path`, `width`, `height`, `bytes`, `taken_at` | Meals, workouts, days |
| `day_metrics` | `day_id` (unique), `weight_kg`, `sleep_hours`, `sleep_quality`, `steps`, `water_ml` |  |
| `habits` / `habit_logs` | `name`, `target`, `active` / `habit_id`, `day_id`, `done`, `value` |  |
| `trackers` / `tracker_values` | `name`, `type`, `unit`, `active` / `tracker_id`, `day_id`, `value_num`, `value_bool`, `value_text` | Custom fields added from Settings |
| `notes` | `entity_type`, `entity_id`, `body_md`, `search tsvector` (generated) | Attach to any entity |
| `tags` / `taggings` | `name` / `tag_id`, `entity_type`, `entity_id` |  |

### Views and functions

- `daily_summary` view: one row per day with kcal in, kcal burned, net kcal, protein, tasks planned/done/skipped, minutes tracked by category, gym status, habits done, mood, energy, score. Analytics reads only from this view plus `workout_sets`.
- `recompute_day_score(day_id)` function, called after writes to tasks, workouts, meals and habit logs.
- `ensure_day(date)` function that creates the day row and inserts tasks from active recurring rules.
- All views use `security_invoker = true` so RLS still applies.

### Storage

- Private bucket `photos`. Path: `{user_id}/{yyyy}/{mm}/{uuid}.webp` and `{uuid}_thumb.webp`.
- Storage policy: allow read/write only when the first folder of the path equals `auth.uid()`.
- Deleting a meal deletes its photo files (server action, not a DB trigger).

### Supabase project settings

Data API on, auto-grant on new tables on, auto-RLS on new tables on. With auto-grant on, migrations need no `grant` statements; RLS policies are the security boundary for every browser request, so every table must have its four owner policies.

### Agent access tables

| Table | Key columns | Notes |
| --- | --- | --- |
| `api_tokens` | `name`, `token_hash`, `token_prefix` (first 6 chars, for display), `scope`, `expires_at`, `last_used_at`, `revoked_at` | No policy lets the browser read `token_hash` |
| `agent_audit_log` | `token_id`, `tool`, `input jsonb` (secrets redacted), `affected jsonb` (table + ids), `undo jsonb` (previous values), `created_at`, `undone_at` | Insert-only from the server |

All user-data tables also get `deleted_at timestamptz` for soft deletes; queries and views exclude soft-deleted rows.

## 6. Screens and UX

The app is mobile-first: designed for a phone held in one hand, then laid out wider on desktop. Logging anything common must take three taps or fewer from Today.

### Navigation

Bottom tab bar on mobile (sidebar on desktop) with five tabs: **Today · Plan · History · Insights · More**. A floating **+** button on Today opens a quick-add sheet: Task, Meal (camera first), Workout, Note, Metric.

### Screens

| Screen | Route | What it shows |
| --- | --- | --- |
| Sign in | `/login` | Email + password, magic link option. No sign-up link |
| Today | `/` | Date header with score ring; running timer bar; task list grouped by planned time; gym card (status, start workout); meals strip with thumbnails and kcal/protein progress; habits row; mood/energy; "Close day" button in the evening |
| Plan tomorrow | `/plan` | Carry-over list from today; add tasks; time-block timeline; workout pick; meal plan with totals |
| Workout | `/workout/[id]` | Exercise cards with set rows (reps × kg), "+ set" pre-filled from last time, rest timer, finish button with RPE and kcal estimate |
| Meal | `/meal/[id]` | Photo, items with macros, My Foods search, Open Food Facts search, scale buttons |
| Reflect | `/reflect` | Three prompts, mood, energy, verdicts, tags, notes |
| History | `/history` | Month calendar heat-map by day score; filters; search |
| Day view | `/day/[date]` | Full read view of any date: plan vs actual, time, workout, meals with photos, metrics, reflection |
| Insights | `/insights` | Range picker; score trend; tasks; gym; nutrition; body; "What works" panel |
| More / Settings | `/settings/*` | Profile and targets, libraries (categories, exercises, foods, habits, trackers), data export/import, storage usage, sign out |

### UX standards

- **Speed:** optimistic updates for every tap (task done, set logged, habit checked); errors roll back with a toast.
- **Offline:** the app shell loads offline; writes made offline queue in IndexedDB and sync when back online, with a small "3 changes waiting" badge.
- **Touch:** tap targets ≥ 44 px; number inputs open the numeric keypad; steppers for reps and weight (±1, ±2.5 kg).
- **Visuals:** clean, calm, dense-but-readable. System light/dark. One accent colour; category colours only as small dots. Large numbers for totals.
- **Empty states** explain the next action ("No plan for today — plan it in 2 minutes").
- **Evening nudge (P2):** if notifications are allowed, a 9:30 PM reminder to reflect and plan tomorrow (Web Push from a Vercel cron).
- **Accessibility:** WCAG AA contrast, labelled inputs, keyboard navigation on desktop.
- **Undo:** deletes show a 5-second undo toast; nothing is hard-deleted without it.

### Mobile and responsive design

The phone is the primary device. Every screen and feature must work fully from a 360 px wide phone up to a desktop monitor, both as an installed app and in a normal browser tab.

| Screen width | Devices | Layout |
| --- | --- | --- |
| 360–639 px | Phones | Single column, bottom tab bar, forms in bottom sheets, floating + button |
| 640–1023 px | Large phones in landscape, tablets | Two columns where useful (Today: tasks beside meals and gym), navigation rail |
| ≥ 1024 px | Laptop and desktop | Left sidebar; Today in three columns; Plan timeline beside the task list; Insights charts in a two-column grid |

- **FR-MOB-1 (P0):** No horizontal scrolling at 360 px on any screen. Wide tables become card lists on phones; charts resize, show fewer axis labels and use tap instead of hover for tooltips.
- **FR-MOB-2 (P0):** Installed app runs full screen (`display: standalone`) and respects the notch and home indicator using `viewport-fit=cover` and `env(safe-area-inset-*)` padding. The status bar colour follows light/dark theme.
- **FR-MOB-3 (P0):** iPhone specifics: text inputs use a 16 px or larger font so Safari does not zoom on focus; the camera opens from the installed app; an "Install on iPhone" help screen explains Share → Add to Home Screen. Web push works only in the installed app on iOS 16.4 or later.
- **FR-MOB-4 (P0):** Main actions sit in the bottom third of the screen, within thumb reach. Swipe a task right to mark it done and left to skip it, with visible buttons as a fallback.
- **FR-MOB-5 (P0):** The on-screen keyboard never hides the active field or the Save button; sticky action bars stay above the keyboard (using the `visualViewport` API).
- **FR-MOB-6 (P1):** Haptic feedback with `navigator.vibrate` on Android for rest timer end and task done (iOS ignores it silently).
- **FR-MOB-7 (P1):** Photo uploads resume after the app is closed or the network drops, from the offline queue.

**Testing:** Playwright runs every end-to-end test on four viewports: iPhone 15 (393 × 852, WebKit), Pixel 7 (412 × 915, Chromium), iPad (820 × 1180) and desktop (1440 × 900). Each phase also includes a manual check on the owner's own phone, installed from the home screen.

## 7. Non-functional requirements

The app must be fast on a phone, private by default, and impossible to lose data from silently.

### Performance

- Today screen interactive in ≤ 2 s on a mid-range Android over 4G; Lighthouse mobile performance ≥ 90.
- JavaScript sent to the client for Today ≤ 200 KB gzipped; charts loaded only on Insights.
- Database queries for any screen ≤ 3 round trips; analytics computed in SQL views, not in the browser.

### PWA

- Web app manifest with name, icons (192/512 px, maskable), theme colour, `display: standalone`.
- Service worker caches the app shell and static assets; network-first for data.
- Installable on Android (Chrome) and iOS (Safari → Add to Home Screen).

### Security and privacy

- RLS on every table and the storage bucket; an automated test proves the anon key cannot read any row.
- Service role key used only in GitHub Actions and server-only code; never imported by a client component (lint rule or `server-only` import guard).
- Security headers: CSP, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`.
- No analytics, trackers or third-party scripts. Open Food Facts is called from the server, not the browser.
- EXIF location data stripped from photos before upload.
- `.env*` files in `.gitignore`; a secret-scanning step (e.g. gitleaks) runs in CI.

### Reliability and backups

- **Weekly backup (GitHub Actions, Sunday 02:00 IST):** `pg_dump` of the database (schema + data) and a JSON manifest of Storage objects, committed to a private `daylog-backups` repo. Keep the last 12 weekly dumps.
- **Monthly photo backup:** download new Storage objects since the last run into the backup repo or a release asset (stay under GitHub's file size limits).
- **Keep-alive:** cron job every 3 days runs `select 1` through the API so the free project does not pause.
- Restore procedure documented in `docs/RESTORE.md` and tested once in Phase 4.

### Code quality

- TypeScript strict, no `any` in app code; Supabase types generated with `supabase gen types`.
- ESLint + Prettier; CI fails on lint, type or test errors.
- Unit tests for day rollover, score calculation, calorie estimate, 1RM, carry-over logic. End-to-end tests for sign-in, plan → log → reflect, meal with photo, history view.

## 8. Build phases and acceptance criteria

Build in five phases. Each phase ends deployed to production, and the next phase starts only after its checks pass. With an agent doing the coding, expect roughly 3–4 weekends to the end of Phase 4.

### Phase 0 — Setup (Claude Code does this first)

Claude Code does every setup step it can from the owner's terminal, and pauses only for browser logins, password prompts and approvals. Already done by the owner: GitHub repo, Supabase project (Mumbai, all three Data access boxes ticked), Vercel Hobby account, and a filled `.env.local`.

- [ ] **Tools:** check Node ≥ 22, pnpm, git, gh, Supabase CLI (via `npx supabase`) and Vercel CLI; install anything missing.
- [ ] **Git safety first:** create `.gitignore` with `.env*` and `!.env.example` before any commit; confirm `git status` does not list `.env.local`; create `.env.example` with variable names only.
- [ ] **Check `.env.local`** without printing any value: every name from Section 0 is present, the Supabase URL has no path (no `/rest/v1/`), the publishable key starts `sb_publishable_` and the secret key starts `sb_secret_`.
- [ ] **Vercel:** follow `https://vercel.com/get-started.md` — install the CLI, the Vercel plugin, and connect MCP with `vercel mcp --clients "Claude Code"`. Pause for `vercel login` and the MCP sign-in. Team slug: `jasjustries`. Do not create the project yet.
- [ ] **Supabase CLI:** `npx supabase login` (pause), `npx supabase init`, `npx supabase link --project-ref iwvquoguuknafenaadmv` (the owner types the database password in the terminal).
- [ ] **Turn off public sign-ups:** set `enable_signup = false` under `[auth]` in `supabase/config.toml`, run `npx supabase config push`, and confirm the setting in the push output.
- [ ] **Owner account:** if no user with `OWNER_EMAIL` exists, send an invite with a one-off server-side script calling `auth.admin.inviteUserByEmail(OWNER_EMAIL)`. The owner sets the password from the invite email. Never generate, type or store the owner's password.
- [ ] **GitHub:** `gh auth status` (pause for `gh auth login` if needed); confirm push access to `jasjustries-coder/daylog`.
- [ ] **Seed data:** if `docs/seed/` is empty, create default CSVs — task categories, about 30 exercises with MET values, 25 common Indian meals with kcal and protein, and 5 starter habits — and list them for the owner to review.
- [ ] **Report** what is done and anything still waiting on the owner, then continue to Phase 1.

In Phase 1, after the Vercel project is linked, Claude Code pushes environment variables itself: `vercel env add` for Production and Preview, and `gh secret set` for GitHub Actions, reading values from `.env.local` without echoing them. It installs the Vercel GitHub app only for the `daylog` repo, and pauses if Vercel asks for approval in the browser.

### Phase 1 — Foundation (P0 infra)

Scaffold, auth, schema, deploy, CI.

- [ ] Next.js + TypeScript + Tailwind + shadcn/ui scaffolded; pushed to the `daylog` repo
- [ ] Supabase migrations for all tables in section 5, with RLS and storage policies; types generated
- [ ] Sign-in works on production; sign-up is impossible; non-owner email is rejected
- [ ] Vercel project linked; every push to `main` deploys; preview deploys for branches
- [ ] CI runs lint, typecheck, unit tests, gitleaks
- [ ] Test proves the anon key reads zero rows from every table

### After Phase 1 — Uptime monitoring (owner, about 5 minutes)

Once Daylog has a live URL, the owner adds a free UptimeRobot monitor. It keeps the Supabase project from pausing and sends an alert if the app or database goes down. It backs up the GitHub Actions keep-alive; it does not replace it.

**Agent builds (part of Phase 1):** `GET /api/health` runs `select 1` against Supabase and returns `{"status":"ok"}` with HTTP 200 only when the query succeeds. On failure it returns HTTP 503 with `{"status":"error"}`. The route needs no login and returns no data.

**Owner sets up in UptimeRobot (free plan, no card):**

- [ ] Sign up at [uptimerobot.com](https://uptimerobot.com/)
- [ ] Add New Monitor → type **Keyword**
- [ ] URL: `https://<your-app>.vercel.app/api/health`, keyword: `ok` (alert when the keyword is missing)
- [ ] Interval: 5 minutes (the free-plan minimum)
- [ ] Alert contact: your email; optionally install the UptimeRobot mobile app for push alerts
- [ ] Confirm the monitor shows **Up** and the Supabase dashboard shows recent API activity

### Phase 2 — Daily loop MVP (P0)

Plan → do → log → reflect works end to end on the phone.

- [ ] Today, Plan tomorrow, Reflect screens live (FR-DAY, FR-PLAN-1/2, FR-TASK-1–4, FR-JRNL-1–3)
- [ ] Gym attendance and workout logging with sets and kcal estimate (FR-GYM-1–4, FR-GYM-8)
- [ ] Meals with camera photo, compression, thumbnails, My Foods and daily totals (FR-FOOD-1–4, FR-FOOD-7)
- [ ] Body metrics (FR-HAB-1); History calendar and Day view (FR-HIST-1/2); day score (FR-ANL-1)
- [ ] PWA installable on the owner's phone; quick-add works in ≤ 3 taps
- [ ] Seed data loaded: categories, exercises, My Foods, habits

### Phase 3 — Full v1 (P1)

- [ ] Time-block view, recurring tasks, planned workouts and meals (FR-PLAN-3–6)
- [ ] Templates, rest timer, PRs (FR-GYM-5–7); Open Food Facts and water (FR-FOOD-5/6)
- [ ] Tags, verdicts, habits, custom trackers (FR-JRNL-4/5, FR-HAB-2/3)
- [ ] Search, filters, photo gallery (FR-HIST-3–5)
- [ ] Insights with all charts and the "What works" panel (FR-ANL-2–5)
- [ ] Offline write queue; agent access with tokens, REST API, MCP server and audit log (FR-AGT-1–8)

### Phase 4 — Data safety and polish

- [ ] Weekly backup and keep-alive workflows running and green for 2 consecutive runs
- [ ] Export/import and a tested restore into a fresh local Supabase (FR-SET-3/4); `docs/RESTORE.md` written
- [ ] Storage/DB usage meter with 80% warning (FR-SET-5)
- [ ] Lighthouse mobile ≥ 90 performance, ≥ 95 accessibility; end-to-end suite green

### Phase 5 — Later (P2)

Weekly review, evening push reminder, copy a past plan, progress photos, optional AI photo-to-calorie if a free tier exists.

### Definition of done (every feature)

The feature works on production on the owner's phone (installed app) and on desktop, passes the four Playwright viewports, has tests for its logic, respects RLS, has empty and error states, and is listed in `CHANGELOG.md` with its FR IDs.

## 9. Instructions for the coding agent

Export this doc as Markdown, save it as `docs/PRD.md` in the repo, and put the rules below in `CLAUDE.md` so every session follows them.

### Repo layout

```
daylog/
├─ app/                     # Next.js routes (App Router)
│  ├─ (auth)/login/
│  ├─ (app)/page.tsx        # Today
│  ├─ (app)/plan/  reflect/  history/  day/[date]/  insights/  settings/
│  ├─ (app)/workout/[id]/  meal/[id]/
│  ├─ api/health/           # keep-alive target
│  ├─ api/v1/               # REST API for agents and scripts
│  └─ api/mcp/              # MCP server for Claude Code and other agents
├─ components/              # ui/ (shadcn), today/, gym/, food/, charts/
├─ lib/                     # supabase clients, day.ts, score.ts, calories.ts, offline-queue.ts, services/ (shared by UI, API and MCP)
├─ supabase/
│  ├─ migrations/           # SQL, one file per change
│  └─ seed.sql              # generated from docs/seed/*.csv
├─ docs/                    # PRD.md, RESTORE.md, seed/
├─ tests/                   # unit/ (Vitest), e2e/ (Playwright)
├─ .github/workflows/       # ci.yml, backup.yml, keepalive.yml
├─ CLAUDE.md
└─ CHANGELOG.md
```

### Conventions

- Server components by default; client components only for interactive parts.
- Mutations through server actions that validate with Zod and return typed results.
- Database changes only through migration files, never by editing in the Supabase dashboard.
- Small commits referencing FR IDs (`feat(gym): set logging FR-GYM-3`). Work on a branch per phase; merge to `main` when the phase checks pass.
- Every pure function in `lib/` gets unit tests; every P0 flow gets one Playwright test.

### Guardrails

- Never commit `.env*` files or print secret values in logs, commits or chat.
- Never type passwords, the secret key or DB connection strings into websites, chat, logs or commits. Push secrets only through the official CLIs (vercel env add, gh secret set), reading from .env.local without printing values. Pause for the owner whenever a login, password prompt or browser approval appears.
- Never run destructive SQL (`drop`, `truncate`, mass `delete`) against the production project. Test against the local Supabase stack first.
- Do not add paid services, paid plan upgrades, analytics or third-party scripts.
- Stop at the end of each phase, report what was built, what is deployed and what failed, and wait for the owner's go-ahead.
- If a requirement is unclear, choose the simplest option that fits the PRD, note it in `CHANGELOG.md` under "Assumptions", and continue.

### Kickoff prompt to paste into your agent

```
Read docs/PRD.md fully. First create CLAUDE.md from Section 9. Then do Phase 0 (setup) and Phase 1 from Section 8, in order.
Repo: jasjustries-coder/daylog (already has a README; scaffold into it, keep the README). Supabase project ref: iwvquoguuknafenaadmv, region ap-south-1.
Secrets are in .env.local; do not print them. Push env vars to Vercel and GitHub with the CLIs, reading from .env.local; pause for me at every login or approval.
Seed data is in docs/seed/. Timezone Asia/Kolkata, day starts 04:00.
When Phase 1 checks in section 8 pass, stop and give me a report with the production URL.
```
