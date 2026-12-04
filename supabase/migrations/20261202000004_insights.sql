-- Insights (FR-ANL-2..5): every number the Insights screen and the MCP get_insights tool show, computed
-- in one security-invoker function so RLS still applies and the screen needs a single round trip.
-- Reads daily_summary plus workout_sets, day_metrics, time_entries, tags and trackers. Soft-deleted rows
-- and planned (not yet eaten / done) meals and workouts are ignored. Re-running this file is safe.

-- ---------------------------------------------------------------- get_insights
-- p_user_id is explicit so a service-role caller (REST / MCP) is scoped too; for a browser session RLS
-- already limits every table to auth.uid(), so another user's id simply returns empty sections.
create or replace function public.get_insights(p_user_id uuid, p_from date, p_to date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
with
prof as (
  select p.kcal_target, p.protein_target_g, p.timezone, p.day_start_hour
  from public.profiles p
  where p.id = p_user_id
),
series as (
  select g::date as date
  from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g
),
ds as (
  select s.*
  from public.daily_summary s
  where s.user_id = p_user_id and s.date between p_from and p_to
),
daily as (
  select
    se.date,
    ds.day_id,
    ds.score,
    ds.mood,
    ds.gym_status,
    coalesce(ds.tasks_planned, 0) as tasks_total,
    coalesce(ds.tasks_done, 0) as tasks_done,
    coalesce(ds.tasks_skipped, 0) as tasks_skipped,
    ds.kcal_in,
    ds.kcal_burned,
    ds.protein_g,
    coalesce(ds.minutes_tracked, 0) as minutes_tracked,
    dm.weight_kg,
    dm.sleep_hours,
    (ds.day_id is not null and (
      ds.gym_status is not distinct from 'went'
      or exists (
        select 1 from public.workouts w
        where w.day_id = ds.day_id and w.deleted_at is null and not w.is_planned
      )
    )) as gym_went,
    (ds.day_id is not null and exists (
      select 1
      from public.tasks t, prof
      where t.day_id = ds.day_id
        and t.deleted_at is null
        and t.created_at < ((se.date + make_interval(hours => prof.day_start_hour)) at time zone prof.timezone)
    )) as planned_before,
    (ds.day_id is not null and exists (
      select 1 from public.meals m
      join public.meal_items mi on mi.meal_id = m.id and mi.deleted_at is null
      where m.day_id = ds.day_id and m.deleted_at is null and not m.is_planned
    )) as food_logged
  from series se
  left join ds on ds.date = se.date
  left join public.day_metrics dm on dm.day_id = ds.day_id and dm.deleted_at is null
),
-- Days that can say something about "what works": a score or a mood was recorded.
fday as (
  select * from daily where day_id is not null and (score is not null or mood is not null)
),
factor_rows as (
  select 'gym' as key, 'Gym day' as label, 'built_in' as kind, f.score, f.mood, f.gym_went as flag
  from fday f
  union all
  select 'sleep_7h', 'Slept 7 h or more', 'built_in', f.score, f.mood, f.sleep_hours >= 7
  from fday f
  where f.sleep_hours is not null
  union all
  select 'planned_night_before', 'Planned the night before', 'built_in', f.score, f.mood, f.planned_before
  from fday f
  union all
  select 'protein_target', 'Hit protein target', 'built_in', f.score, f.mood, f.protein_g >= prof.protein_target_g
  from fday f, prof
  where prof.protein_target_g is not null and f.food_logged
  union all
  select 'tag:' || tg.id, tg.name, 'tag', f.score, f.mood,
    exists (
      select 1 from public.taggings x
      where x.tag_id = tg.id and x.entity_type = 'day' and x.entity_id = f.day_id and x.deleted_at is null
    )
  from fday f
  cross join public.tags tg
  where tg.user_id = p_user_id and tg.deleted_at is null
  union all
  select 'tracker:' || tr.id, tr.name, 'tracker', f.score, f.mood, tv.value_bool
  from fday f
  join public.tracker_values tv on tv.day_id = f.day_id and tv.deleted_at is null and tv.value_bool is not null
  join public.trackers tr on tr.id = tv.tracker_id and tr.deleted_at is null and tr.type = 'yes_no'
  where tr.user_id = p_user_id
),
factors as (
  select
    key,
    label,
    kind,
    count(*) filter (where flag)::integer as with_days,
    count(*) filter (where not flag)::integer as without_days,
    round(avg(score) filter (where flag), 1) as score_with,
    round(avg(score) filter (where not flag), 1) as score_without,
    round(avg(mood) filter (where flag), 2) as mood_with,
    round(avg(mood) filter (where not flag), 2) as mood_without
  from factor_rows
  where flag is not null
  group by key, label, kind
),
weekly_gym as (
  select date_trunc('week', d.date)::date as week, count(*) filter (where d.gym_went)::integer as gym_days
  from daily d
  group by 1
),
category_minutes as (
  select
    c.id as category_id,
    coalesce(c.name, 'No category') as name,
    c.color,
    round(sum(extract(epoch from (te.ended_at - te.started_at)) / 60))::integer as minutes
  from public.time_entries te
  join public.days d on d.id = te.day_id and d.deleted_at is null
  left join public.tasks t on t.id = te.task_id
  left join public.categories c on c.id = t.category_id
  where te.user_id = p_user_id
    and te.deleted_at is null
    and te.ended_at is not null
    and d.date between p_from and p_to
  group by c.id, c.name, c.color
),
strength_sets as (
  select
    e.id as exercise_id,
    e.name as exercise,
    coalesce(nullif(btrim(e.muscle_group), ''), 'Other') as muscle_group,
    d.date,
    ws.reps,
    ws.weight_kg,
    ws.weight_kg * (1 + ws.reps / 30.0) as e1rm
  from public.workout_sets ws
  join public.workouts w on w.id = ws.workout_id and w.deleted_at is null and not w.is_planned
  join public.days d on d.id = w.day_id and d.deleted_at is null
  join public.exercises e on e.id = ws.exercise_id
  where ws.user_id = p_user_id
    and ws.deleted_at is null
    and ws.reps > 0
    and ws.weight_kg > 0
    and d.date <= p_to
),
volume as (
  select date_trunc('week', s.date)::date as week, s.muscle_group, round(sum(s.reps * s.weight_kg))::integer as volume
  from strength_sets s
  where s.date >= p_from
  group by 1, 2
),
-- Best set per exercise per day, compared with everything lifted on earlier days (all history).
exercise_days as (
  select
    s.exercise_id,
    s.exercise,
    s.date,
    max(s.weight_kg) as max_weight,
    max(s.e1rm) as best_e1rm,
    (array_agg(s.reps order by s.weight_kg desc, s.reps desc))[1] as reps_at_max_weight
  from strength_sets s
  group by s.exercise_id, s.exercise, s.date
),
exercise_progress as (
  select
    ed.*,
    max(ed.max_weight) over w as prev_weight,
    max(ed.best_e1rm) over w as prev_e1rm
  from exercise_days ed
  window w as (partition by ed.exercise_id order by ed.date rows between unbounded preceding and 1 preceding)
),
prs as (
  select
    p.date,
    p.exercise,
    p.max_weight,
    p.reps_at_max_weight,
    round(p.best_e1rm, 1) as best_e1rm,
    p.max_weight > p.prev_weight as weight_pr,
    p.best_e1rm > p.prev_e1rm as e1rm_pr
  from exercise_progress p
  where p.date between p_from and p_to
    -- The first session of an exercise sets a baseline; it is not a record.
    and p.prev_weight is not null
    and (p.max_weight > p.prev_weight or p.best_e1rm > p.prev_e1rm)
  order by p.date desc, p.exercise
  limit 50
),
skipped as (
  select t.title, t.skip_reason
  from public.tasks t
  join public.days d on d.id = t.day_id and d.deleted_at is null
  where t.user_id = p_user_id
    and t.deleted_at is null
    and t.status = 'skipped'
    and d.date between p_from and p_to
),
skipped_titles as (
  select min(btrim(s.title)) as title, count(*)::integer as count
  from skipped s
  group by lower(btrim(s.title))
  order by count(*) desc, min(btrim(s.title))
  limit 5
),
skip_reasons as (
  select min(btrim(s.skip_reason)) as reason, count(*)::integer as count
  from skipped s
  where nullif(btrim(s.skip_reason), '') is not null
  group by lower(btrim(s.skip_reason))
  order by count(*) desc, min(btrim(s.skip_reason))
  limit 5
)
select jsonb_build_object(
  'from', p_from,
  'to', p_to,
  'targets', jsonb_build_object(
    'kcal', (select kcal_target from prof),
    'protein_g', (select protein_target_g from prof)
  ),
  'days', coalesce((
    select jsonb_agg(jsonb_build_object(
      'date', d.date,
      'logged', d.day_id is not null,
      'score', d.score,
      'mood', d.mood,
      'gym_status', d.gym_status,
      'gym_went', d.gym_went,
      'tasks_total', d.tasks_total,
      'tasks_done', d.tasks_done,
      'tasks_skipped', d.tasks_skipped,
      'kcal_in', case when d.food_logged then round(d.kcal_in) end,
      'kcal_out', case when d.day_id is not null then d.kcal_burned end,
      'protein_g', case when d.food_logged then round(d.protein_g, 1) end,
      'minutes_tracked', d.minutes_tracked,
      'weight_kg', d.weight_kg,
      'sleep_hours', d.sleep_hours
    ) order by d.date)
    from daily d
  ), '[]'::jsonb),
  'gym_weeks', coalesce((
    select jsonb_agg(jsonb_build_object('week', g.week, 'gym_days', g.gym_days) order by g.week)
    from weekly_gym g
  ), '[]'::jsonb),
  'categories', coalesce((
    select jsonb_agg(jsonb_build_object(
      'category_id', c.category_id, 'name', c.name, 'color', c.color, 'minutes', c.minutes
    ) order by c.minutes desc)
    from category_minutes c
    where c.minutes > 0
  ), '[]'::jsonb),
  'volume', coalesce((
    select jsonb_agg(jsonb_build_object('week', v.week, 'muscle_group', v.muscle_group, 'volume', v.volume)
      order by v.week, v.muscle_group)
    from volume v
  ), '[]'::jsonb),
  'prs', coalesce((
    select jsonb_agg(jsonb_build_object(
      'date', p.date,
      'exercise', p.exercise,
      'weight_kg', p.max_weight,
      'reps', p.reps_at_max_weight,
      'e1rm_kg', p.best_e1rm,
      'weight_pr', p.weight_pr,
      'e1rm_pr', p.e1rm_pr
    ) order by p.date desc, p.exercise)
    from prs p
  ), '[]'::jsonb),
  'factors', coalesce((
    select jsonb_agg(jsonb_build_object(
      'key', f.key,
      'label', f.label,
      'kind', f.kind,
      'with_days', f.with_days,
      'without_days', f.without_days,
      'score_with', f.score_with,
      'score_without', f.score_without,
      'mood_with', f.mood_with,
      'mood_without', f.mood_without
    ) order by f.kind, f.label)
    from factors f
  ), '[]'::jsonb),
  'skipped_tasks', coalesce((
    select jsonb_agg(jsonb_build_object('title', s.title, 'count', s.count) order by s.count desc, s.title)
    from skipped_titles s
  ), '[]'::jsonb),
  'skip_reasons', coalesce((
    select jsonb_agg(jsonb_build_object('reason', r.reason, 'count', r.count) order by r.count desc, r.reason)
    from skip_reasons r
  ), '[]'::jsonb)
);
$$;

-- ---------------------------------------------------------------- grants
revoke all on function public.get_insights(uuid, date, date) from public, anon;
grant execute on function public.get_insights(uuid, date, date) to authenticated, service_role;
