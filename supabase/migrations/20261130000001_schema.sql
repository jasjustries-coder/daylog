-- Daylog schema (PRD §5). Conventions: uuid ids, user_id = auth.uid(), UTC timestamps,
-- updated_at trigger, deleted_at soft delete, RLS with four owner policies on every table.

create extension if not exists pgcrypto;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------- helpers
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'viewer')),
  display_name text,
  timezone text not null default 'Asia/Kolkata',
  day_start_hour smallint not null default 4 check (day_start_hour between 0 and 23),
  height_cm numeric(5, 1) check (height_cm > 0),
  weight_kg numeric(5, 1) check (weight_kg > 0),
  kcal_target integer check (kcal_target > 0),
  protein_target_g integer check (protein_target_g > 0),
  water_target_ml integer check (water_target_ml > 0),
  score_weights jsonb not null default '{"tasks": 40, "gym": 20, "calories": 20, "habits": 20}',
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz
);

-- One profile row per auth user, created on sign-up / invite.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------- days
create table public.days (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  date date not null,
  status text not null default 'planned' check (status in ('planned', 'in_progress', 'closed')),
  mood smallint check (mood between 1 and 5),
  energy smallint check (energy between 1 and 5),
  gym_status text check (gym_status in ('went', 'skipped', 'rest_day')),
  gym_skip_reason text,
  reflection_well text,
  reflection_bad text,
  reflection_change text,
  verdict_worked text,
  verdict_didnt text,
  score smallint check (score between 0 and 100),
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz,
  unique (user_id, date)
);

-- ---------------------------------------------------------------- tasks
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  color text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index categories_user_idx on public.categories (user_id);

create table public.recurring_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null,
  category_id uuid references public.categories on delete set null,
  days_of_week integer[] not null default '{0,1,2,3,4,5,6}'
    check (days_of_week <@ array[0, 1, 2, 3, 4, 5, 6]),
  est_minutes integer check (est_minutes > 0),
  planned_start time,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index recurring_rules_user_idx on public.recurring_rules (user_id);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  day_id uuid not null references public.days on delete cascade,
  title text not null,
  category_id uuid references public.categories on delete set null,
  priority smallint not null default 2 check (priority between 1 and 3),
  status text not null default 'todo' check (status in ('todo', 'doing', 'done', 'skipped')),
  planned_start time,
  planned_end time,
  est_minutes integer check (est_minutes > 0),
  is_unplanned boolean not null default false,
  skip_reason text,
  carried_from_task_id uuid references public.tasks on delete set null,
  carry_count integer not null default 0 check (carry_count >= 0),
  recurring_rule_id uuid references public.recurring_rules on delete set null,
  sort_order integer not null default 0,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index tasks_user_day_idx on public.tasks (user_id, day_id);

create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  day_id uuid not null references public.days on delete cascade,
  task_id uuid references public.tasks on delete set null,
  started_at timestamptz not null,
  ended_at timestamptz check (ended_at is null or ended_at >= started_at),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index time_entries_user_day_idx on public.time_entries (user_id, day_id);
-- Only one running timer per user (FR-TASK-3).
create unique index time_entries_one_running_idx on public.time_entries (user_id)
  where ended_at is null and deleted_at is null;

-- ---------------------------------------------------------------- gym
create table public.exercises (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  muscle_group text,
  type text not null default 'strength' check (type in ('strength', 'cardio', 'sport', 'mobility')),
  met numeric(4, 1) not null default 5.0 check (met > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index exercises_user_idx on public.exercises (user_id);

create table public.workout_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index workout_templates_user_idx on public.workout_templates (user_id);

create table public.workout_template_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  template_id uuid not null references public.workout_templates on delete cascade,
  exercise_id uuid not null references public.exercises on delete cascade,
  position integer not null default 0,
  default_sets smallint check (default_sets > 0),
  default_reps smallint check (default_reps > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index workout_template_items_template_idx on public.workout_template_items (user_id, template_id);

create table public.workouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  day_id uuid not null references public.days on delete cascade,
  template_id uuid references public.workout_templates on delete set null,
  is_planned boolean not null default false,
  type text not null default 'strength' check (type in ('strength', 'cardio', 'sport', 'mobility')),
  started_at timestamptz,
  ended_at timestamptz check (ended_at is null or started_at is null or ended_at >= started_at),
  rpe smallint check (rpe between 1 and 10),
  kcal_estimate integer check (kcal_estimate >= 0),
  kcal_override integer check (kcal_override >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index workouts_user_day_idx on public.workouts (user_id, day_id);

create table public.workout_sets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  workout_id uuid not null references public.workouts on delete cascade,
  exercise_id uuid not null references public.exercises on delete restrict,
  set_no smallint not null check (set_no > 0),
  reps smallint check (reps >= 0),
  weight_kg numeric(6, 2) check (weight_kg >= 0),
  rpe numeric(3, 1) check (rpe between 1 and 10),
  duration_s integer check (duration_s >= 0),
  distance_km numeric(7, 3) check (distance_km >= 0),
  avg_hr smallint check (avg_hr > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index workout_sets_workout_idx on public.workout_sets (user_id, workout_id);
create index workout_sets_exercise_idx on public.workout_sets (user_id, exercise_id);

-- ---------------------------------------------------------------- food
create table public.foods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  serving_desc text,
  kcal numeric(7, 1) not null check (kcal >= 0),
  protein_g numeric(6, 1) not null check (protein_g >= 0),
  carbs_g numeric(6, 1) check (carbs_g >= 0),
  fat_g numeric(6, 1) check (fat_g >= 0),
  source text not null default 'manual' check (source in ('manual', 'openfoodfacts')),
  barcode text,
  is_combo boolean not null default false,
  use_count integer not null default 0 check (use_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index foods_user_use_idx on public.foods (user_id, use_count desc);

create table public.meals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  day_id uuid not null references public.days on delete cascade,
  type text not null check (type in ('breakfast', 'lunch', 'dinner', 'snack', 'drink')),
  eaten_at timestamptz,
  is_planned boolean not null default false,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index meals_user_day_idx on public.meals (user_id, day_id);

create table public.meal_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  meal_id uuid not null references public.meals on delete cascade,
  food_id uuid references public.foods on delete set null,
  name text not null,
  quantity numeric(6, 2) not null default 1 check (quantity > 0),
  kcal numeric(7, 1) not null check (kcal >= 0),
  protein_g numeric(6, 1) not null check (protein_g >= 0),
  carbs_g numeric(6, 1) check (carbs_g >= 0),
  fat_g numeric(6, 1) check (fat_g >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index meal_items_meal_idx on public.meal_items (user_id, meal_id);

create table public.photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  entity_type text not null check (entity_type in ('meal', 'workout', 'day')),
  entity_id uuid not null,
  storage_path text not null,
  thumb_path text,
  width integer check (width > 0),
  height integer check (height > 0),
  bytes integer check (bytes >= 0),
  taken_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index photos_entity_idx on public.photos (user_id, entity_type, entity_id);

-- ---------------------------------------------------------------- metrics, habits, trackers
create table public.day_metrics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  day_id uuid not null unique references public.days on delete cascade,
  weight_kg numeric(5, 1) check (weight_kg > 0),
  sleep_hours numeric(4, 2) check (sleep_hours between 0 and 24),
  sleep_quality smallint check (sleep_quality between 1 and 5),
  steps integer check (steps >= 0),
  water_ml integer check (water_ml >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index day_metrics_user_day_idx on public.day_metrics (user_id, day_id);

create table public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  target text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index habits_user_idx on public.habits (user_id);

create table public.habit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  habit_id uuid not null references public.habits on delete cascade,
  day_id uuid not null references public.days on delete cascade,
  done boolean not null default false,
  value numeric,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz,
  unique (habit_id, day_id)
);
create index habit_logs_user_day_idx on public.habit_logs (user_id, day_id);

create table public.trackers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  type text not null check (type in ('number', 'yes_no', 'scale_1_5', 'text', 'duration')),
  unit text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index trackers_user_idx on public.trackers (user_id);

create table public.tracker_values (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  tracker_id uuid not null references public.trackers on delete cascade,
  day_id uuid not null references public.days on delete cascade,
  value_num numeric,
  value_bool boolean,
  value_text text,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz,
  unique (tracker_id, day_id)
);
create index tracker_values_user_day_idx on public.tracker_values (user_id, day_id);

-- ---------------------------------------------------------------- notes, tags
create table public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  entity_type text not null check (entity_type in ('day', 'task', 'workout', 'meal')),
  entity_id uuid not null,
  body_md text not null default '',
  search tsvector generated always as (to_tsvector('english', coalesce(body_md, ''))) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index notes_entity_idx on public.notes (user_id, entity_type, entity_id);
create index notes_search_idx on public.notes using gin (search);

create table public.tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz,
  unique (user_id, name)
);

create table public.taggings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  tag_id uuid not null references public.tags on delete cascade,
  entity_type text not null check (entity_type in ('day', 'task', 'note', 'workout', 'meal')),
  entity_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz,
  unique (tag_id, entity_type, entity_id)
);
create index taggings_entity_idx on public.taggings (user_id, entity_type, entity_id);

-- ---------------------------------------------------------------- agent access
create table public.api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  token_hash text not null unique,
  token_prefix text not null,
  scope text not null check (scope in ('read', 'read_write')),
  expires_at timestamptz,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index api_tokens_user_idx on public.api_tokens (user_id);

create table public.agent_audit_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  token_id uuid references public.api_tokens on delete set null,
  tool text not null,
  input jsonb not null default '{}',
  affected jsonb not null default '{}',
  undo jsonb,
  created_at timestamptz not null default now(),
  undone_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index agent_audit_log_user_created_idx on public.agent_audit_log (user_id, created_at desc);

-- ---------------------------------------------------------------- triggers + RLS for every table
do $$
declare
  t text;
  owner_col text;
begin
  foreach t in array array[
    'profiles', 'days', 'categories', 'recurring_rules', 'tasks', 'time_entries',
    'exercises', 'workout_templates', 'workout_template_items', 'workouts', 'workout_sets',
    'foods', 'meals', 'meal_items', 'photos', 'day_metrics', 'habits', 'habit_logs',
    'trackers', 'tracker_values', 'notes', 'tags', 'taggings', 'api_tokens', 'agent_audit_log'
  ] loop
    owner_col := case when t = 'profiles' then 'id' else 'user_id' end;

    execute format('create trigger set_updated_at before update on public.%I
                    for each row execute function private.set_updated_at()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);

    execute format('create policy "owner select" on public.%I for select to authenticated
                    using (%I = (select auth.uid()))', t, owner_col);
    -- profiles rows come from the sign-up trigger; audit rows only from the server (service role).
    if t not in ('profiles', 'agent_audit_log') then
      execute format('create policy "owner insert" on public.%I for insert to authenticated
                      with check (%I = (select auth.uid()))', t, owner_col);
    end if;
    if t <> 'agent_audit_log' then
      execute format('create policy "owner update" on public.%I for update to authenticated
                      using (%I = (select auth.uid())) with check (%I = (select auth.uid()))',
                     t, owner_col, owner_col);
    end if;
    if t not in ('profiles', 'agent_audit_log') then
      execute format('create policy "owner delete" on public.%I for delete to authenticated
                      using (%I = (select auth.uid()))', t, owner_col);
    end if;
  end loop;
end;
$$;

-- The owner cannot change their own role from the browser.
revoke update (role) on public.profiles from authenticated;

-- Browsers never read token hashes; tokens are created and checked server-side.
revoke select, insert, update on public.api_tokens from authenticated;
grant select (id, user_id, name, token_prefix, scope, expires_at, last_used_at, revoked_at,
              created_at, updated_at, deleted_at) on public.api_tokens to authenticated;
grant update (revoked_at, deleted_at) on public.api_tokens to authenticated;

-- The audit log is insert-only from the server.
revoke insert, update, delete on public.agent_audit_log from authenticated;

-- ---------------------------------------------------------------- health check
-- Target of /api/health and the keep-alive job: `select 1`, touches no user data.
create or replace function public.health_check()
returns integer
language sql
stable
set search_path = ''
as $$ select 1 $$;

revoke all on function public.health_check() from public;
grant execute on function public.health_check() to anon, authenticated;
