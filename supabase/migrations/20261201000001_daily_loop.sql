-- Phase 2 daily loop (PRD §5 Views and functions): ensure_day, day score, daily_summary, default categories.
-- Soft-deleted rows (deleted_at is not null) are ignored everywhere. Planned meals / workouts
-- (is_planned = true) are not counted as eaten / burned.

-- ---------------------------------------------------------------- ensure_day (FR-DAY-1, FR-PLAN-6)
-- Creates the caller's day row for p_date if missing. On first creation, inserts one task per active
-- recurring rule whose days_of_week contains the weekday (0 = Sunday … 6 = Saturday, Postgres `dow`).
create or replace function public.ensure_day(p_date date)
returns public.days
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_day_id uuid;
  v_day public.days;
begin
  if v_uid is null then
    raise exception 'ensure_day requires a signed-in user' using errcode = '42501';
  end if;

  insert into public.days (user_id, date)
  values (v_uid, p_date)
  on conflict (user_id, date) do nothing
  returning id into v_day_id;

  if v_day_id is not null then
    insert into public.tasks (user_id, day_id, title, category_id, est_minutes, planned_start, recurring_rule_id)
    select v_uid, v_day_id, r.title, r.category_id, r.est_minutes, r.planned_start, r.id
    from public.recurring_rules r
    where r.user_id = v_uid
      and r.active
      and r.deleted_at is null
      and extract(dow from p_date)::integer = any (r.days_of_week)
    order by r.planned_start nulls last, r.created_at;
  end if;

  select * into v_day from public.days where user_id = v_uid and date = p_date;
  return v_day;
end;
$$;

-- ---------------------------------------------------------------- recompute_day_score (FR-ANL-1)
-- Score 0–100 from four components weighted by profiles.score_weights:
--   tasks    = done ÷ tasks on the day (skipped tasks with a reason leave the denominator only when
--              score_weights.exclude_skipped_with_reason is true)
--   gym      = 1 if went or rest_day, 0 if skipped
--   calories = 1 within ±10 % of kcal_target, linear down to 0 at ±50 %
--   habits   = done ÷ active habits
-- A component with no data is excluded and the remaining weights renormalised; all excluded → null.
create or replace function public.recompute_day_score(p_day_id uuid)
returns smallint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_day public.days;
  v_weights jsonb;
  v_kcal_target integer;
  v_exclude_skipped boolean;
  v_weight numeric;
  v_weight_sum numeric := 0;
  v_weighted numeric := 0;
  v_tasks_denominator integer;
  v_tasks_done integer;
  v_items integer;
  v_kcal_in numeric;
  v_deviation numeric;
  v_habits_total integer;
  v_habits_done integer;
  v_component numeric;
  v_score smallint;
begin
  select * into v_day from public.days where id = p_day_id and deleted_at is null;
  if not found then
    return null;
  end if;

  select p.score_weights, p.kcal_target into v_weights, v_kcal_target
  from public.profiles p where p.id = v_day.user_id;
  v_weights := coalesce(v_weights, '{}'::jsonb);
  v_exclude_skipped := coalesce((v_weights ->> 'exclude_skipped_with_reason')::boolean, false);

  -- tasks
  select
    count(*) filter (
      where not (v_exclude_skipped and t.status = 'skipped' and nullif(btrim(t.skip_reason), '') is not null)
    ),
    count(*) filter (where t.status = 'done')
  into v_tasks_denominator, v_tasks_done
  from public.tasks t
  where t.day_id = p_day_id and t.deleted_at is null;

  v_weight := greatest(coalesce((v_weights ->> 'tasks')::numeric, 0), 0);
  if v_weight > 0 and v_tasks_denominator > 0 then
    v_component := least(v_tasks_done::numeric / v_tasks_denominator, 1);
    v_weighted := v_weighted + v_weight * v_component;
    v_weight_sum := v_weight_sum + v_weight;
  end if;

  -- gym
  v_weight := greatest(coalesce((v_weights ->> 'gym')::numeric, 0), 0);
  if v_weight > 0 and v_day.gym_status is not null then
    v_component := case when v_day.gym_status in ('went', 'rest_day') then 1 else 0 end;
    v_weighted := v_weighted + v_weight * v_component;
    v_weight_sum := v_weight_sum + v_weight;
  end if;

  -- calories
  select count(mi.id), coalesce(sum(mi.kcal), 0)
  into v_items, v_kcal_in
  from public.meals m
  join public.meal_items mi on mi.meal_id = m.id and mi.deleted_at is null
  where m.day_id = p_day_id and m.deleted_at is null and not m.is_planned;

  v_weight := greatest(coalesce((v_weights ->> 'calories')::numeric, 0), 0);
  if v_weight > 0 and v_items > 0 and coalesce(v_kcal_target, 0) > 0 then
    v_deviation := abs(v_kcal_in - v_kcal_target) / v_kcal_target;
    v_component := case
      when v_deviation <= 0.10 then 1
      when v_deviation >= 0.50 then 0
      else 1 - (v_deviation - 0.10) / 0.40
    end;
    v_weighted := v_weighted + v_weight * v_component;
    v_weight_sum := v_weight_sum + v_weight;
  end if;

  -- habits
  select
    count(*),
    count(*) filter (where exists (
      select 1 from public.habit_logs hl
      where hl.habit_id = h.id and hl.day_id = p_day_id and hl.done and hl.deleted_at is null
    ))
  into v_habits_total, v_habits_done
  from public.habits h
  where h.user_id = v_day.user_id and h.active and h.deleted_at is null;

  v_weight := greatest(coalesce((v_weights ->> 'habits')::numeric, 0), 0);
  if v_weight > 0 and v_habits_total > 0 then
    v_component := v_habits_done::numeric / v_habits_total;
    v_weighted := v_weighted + v_weight * v_component;
    v_weight_sum := v_weight_sum + v_weight;
  end if;

  v_score := case when v_weight_sum > 0 then round(100 * v_weighted / v_weight_sum)::smallint end;

  update public.days set score = v_score
  where id = p_day_id and score is distinct from v_score;

  return v_score;
end;
$$;

-- ---------------------------------------------------------------- recompute triggers
-- Security definer so cascaded deletes (e.g. deleting an auth user) never fail on privileges; it only
-- recomputes the day the written row belongs to, which the writer could already touch.
create or replace function private.recompute_score_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old_day uuid;
  v_new_day uuid;
begin
  if tg_table_name = 'meal_items' then
    if tg_op <> 'INSERT' then
      select m.day_id into v_old_day from public.meals m where m.id = old.meal_id;
    end if;
    if tg_op <> 'DELETE' then
      select m.day_id into v_new_day from public.meals m where m.id = new.meal_id;
    end if;
  elsif tg_table_name = 'days' then
    v_new_day := new.id;
  else
    if tg_op <> 'INSERT' then v_old_day := old.day_id; end if;
    if tg_op <> 'DELETE' then v_new_day := new.day_id; end if;
  end if;

  if v_new_day is not null then
    perform public.recompute_day_score(v_new_day);
  end if;
  if v_old_day is not null and v_old_day is distinct from v_new_day then
    perform public.recompute_day_score(v_old_day);
  end if;
  return null;
end;
$$;

create trigger recompute_score after insert or update or delete on public.tasks
  for each row execute function private.recompute_score_trigger();
create trigger recompute_score after insert or update or delete on public.workouts
  for each row execute function private.recompute_score_trigger();
create trigger recompute_score after insert or update or delete on public.meals
  for each row execute function private.recompute_score_trigger();
create trigger recompute_score after insert or update or delete on public.meal_items
  for each row execute function private.recompute_score_trigger();
create trigger recompute_score after insert or update or delete on public.habit_logs
  for each row execute function private.recompute_score_trigger();
-- days: only when gym_status changes, so the score write itself never re-triggers.
create trigger recompute_score_on_gym after update of gym_status on public.days
  for each row when (old.gym_status is distinct from new.gym_status)
  execute function private.recompute_score_trigger();
create trigger recompute_score_on_gym_insert after insert on public.days
  for each row when (new.gym_status is not null)
  execute function private.recompute_score_trigger();

-- ---------------------------------------------------------------- daily_summary view
create or replace view public.daily_summary
with (security_invoker = true)
as
select
  d.id as day_id,
  d.user_id,
  d.date,
  d.status,
  food.kcal_in,
  food.protein_g,
  gym.kcal_burned,
  food.kcal_in - gym.kcal_burned as net_kcal,
  task.tasks_planned,
  task.tasks_unplanned,
  task.tasks_done,
  task.tasks_skipped,
  tracked.minutes_tracked,
  tracked.minutes_by_category,
  d.gym_status,
  habit.habits_done,
  habit.habits_total,
  d.mood,
  d.energy,
  d.score,
  d.closed_at
from public.days d
cross join lateral (
  select
    coalesce(sum(mi.kcal), 0)::numeric as kcal_in,
    coalesce(sum(mi.protein_g), 0)::numeric as protein_g
  from public.meals m
  join public.meal_items mi on mi.meal_id = m.id and mi.deleted_at is null
  where m.day_id = d.id and m.deleted_at is null and not m.is_planned
) food
cross join lateral (
  select coalesce(sum(coalesce(w.kcal_override, w.kcal_estimate)), 0)::integer as kcal_burned
  from public.workouts w
  where w.day_id = d.id and w.deleted_at is null and not w.is_planned
) gym
cross join lateral (
  select
    count(*)::integer as tasks_planned,
    count(*) filter (where t.is_unplanned)::integer as tasks_unplanned,
    count(*) filter (where t.status = 'done')::integer as tasks_done,
    count(*) filter (where t.status = 'skipped')::integer as tasks_skipped
  from public.tasks t
  where t.day_id = d.id and t.deleted_at is null
) task
cross join lateral (
  select
    coalesce(sum(c.minutes), 0)::integer as minutes_tracked,
    coalesce(jsonb_object_agg(c.category_key, c.minutes) filter (where c.minutes > 0), '{}'::jsonb)
      as minutes_by_category
  from (
    select
      coalesce(t.category_id::text, 'none') as category_key,
      round(sum(extract(epoch from (te.ended_at - te.started_at)) / 60))::integer as minutes
    from public.time_entries te
    left join public.tasks t on t.id = te.task_id
    where te.day_id = d.id and te.deleted_at is null and te.ended_at is not null
    group by 1
  ) c
) tracked
cross join lateral (
  select
    count(*)::integer as habits_total,
    count(*) filter (where exists (
      select 1 from public.habit_logs hl
      where hl.habit_id = h.id and hl.day_id = d.id and hl.done and hl.deleted_at is null
    ))::integer as habits_done
  from public.habits h
  where h.user_id = d.user_id and h.active and h.deleted_at is null
) habit
where d.deleted_at is null;

-- ---------------------------------------------------------------- default categories
create or replace function private.seed_default_categories(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.categories (user_id, name, color, sort_order)
  select p_user_id, c.name, c.color, c.sort_order
  from (values
    ('Work', '#3b82f6', 1),
    ('Health', '#16a34a', 2),
    ('Learning', '#8b5cf6', 3),
    ('Personal', '#f59e0b', 4),
    ('Errands', '#ec4899', 5)
  ) as c (name, color, sort_order)
  where not exists (select 1 from public.categories x where x.user_id = p_user_id);
$$;

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)));
  perform private.seed_default_categories(new.id);
  return new;
end;
$$;

-- Backfill: existing users with no categories at all (idempotent).
select private.seed_default_categories(u.id) from auth.users u;

-- ---------------------------------------------------------------- grants
-- Mirror Phase 1: anon gets nothing; signed-in users reach only their own rows through RLS.
revoke all on function private.seed_default_categories(uuid) from public, anon, authenticated;
revoke all on function public.ensure_day(date) from public, anon;
revoke all on function public.recompute_day_score(uuid) from public, anon;
grant execute on function public.ensure_day(date) to authenticated;
grant execute on function public.recompute_day_score(uuid) to authenticated;
revoke all on public.daily_summary from anon;
grant select on public.daily_summary to authenticated;
