-- Plan fixes (FR-ANL-1, FR-PLAN-1): a day that has not happened yet has no score.
-- A day dated after the owner's today (profile timezone and day_start_hour), or a day still 'planned' with no
-- actual activity, scores null instead of 0, so History and Insights do not show a planned tomorrow as 0.
-- Today (in_progress) and closed days score exactly as before. Safe to re-run.

-- ---------------------------------------------------------------- recompute_day_score (FR-ANL-1)
-- Score 0–100 from four components weighted by profiles.score_weights:
--   tasks    = done ÷ tasks on the day (skipped tasks with a reason leave the denominator only when
--              score_weights.exclude_skipped_with_reason is true)
--   gym      = 1 if went or rest_day, 0 if skipped
--   calories = 1 within ±10 % of kcal_target, linear down to 0 at ±50 %
--   habits   = done ÷ active habits
-- A component with no data is excluded and the remaining weights renormalised; all excluded → null.
-- Null as well for a future day, and for a 'planned' day with no activity yet: no task done, skipped or in
-- progress, no real (not planned) workout or eaten food, no habit done, and no gym went/skipped.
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
  v_timezone text;
  v_day_start_hour smallint;
  v_today date;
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

  select p.score_weights, p.kcal_target, p.timezone, p.day_start_hour
  into v_weights, v_kcal_target, v_timezone, v_day_start_hour
  from public.profiles p where p.id = v_day.user_id;
  v_weights := coalesce(v_weights, '{}'::jsonb);
  v_exclude_skipped := coalesce((v_weights ->> 'exclude_skipped_with_reason')::boolean, false);
  v_today := ((now() at time zone coalesce(v_timezone, 'Asia/Kolkata'))
              - make_interval(hours => coalesce(v_day_start_hour, 4)::integer))::date;

  if v_day.date > v_today
     or (v_day.status = 'planned' and not (
       coalesce(v_day.gym_status in ('went', 'skipped'), false)
       or exists (
         select 1 from public.tasks t
         where t.day_id = p_day_id and t.deleted_at is null and t.status <> 'todo'
       )
       or exists (
         select 1 from public.workouts w
         where w.day_id = p_day_id and w.deleted_at is null and not w.is_planned
       )
       or exists (
         select 1 from public.meals m
         join public.meal_items mi on mi.meal_id = m.id and mi.deleted_at is null
         where m.day_id = p_day_id and m.deleted_at is null and not m.is_planned
       )
       or exists (
         select 1 from public.habit_logs hl
         where hl.day_id = p_day_id and hl.done and hl.deleted_at is null
       )
     ))
  then
    v_score := null;
  else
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
  end if;

  update public.days set score = v_score
  where id = p_day_id and score is distinct from v_score;

  return v_score;
end;
$$;

-- A day that moves from 'planned' to 'in_progress' (opened, first log) or back is rescored. The score write
-- itself does not change status, so this never re-triggers.
drop trigger if exists recompute_score_on_status on public.days;
create trigger recompute_score_on_status after update of status on public.days
  for each row when (old.status is distinct from new.status)
  execute function private.recompute_score_trigger();

-- Rescore days that the new rule can change: every 'planned' day and every day from yesterday on (a day
-- dated after the owner's today may have any status).
do $$
declare
  v_id uuid;
begin
  for v_id in
    select d.id from public.days d
    where d.deleted_at is null and (d.status = 'planned' or d.date >= current_date - 1)
  loop
    perform public.recompute_day_score(v_id);
  end loop;
end;
$$;
