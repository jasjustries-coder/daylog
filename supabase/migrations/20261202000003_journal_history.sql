-- Phase 3 slice C: journal, habits, trackers and History search/filters (FR-JRNL-4/5, FR-HAB-2/3, FR-HIST-3/4/5).
-- Idempotent: safe to run more than once against the same database.

-- ---------------------------------------------------------------- full-text search indexes (FR-HIST-3)
-- The 'simple' configuration (no stemming, no stop words) suits mixed-language personal notes. Expression
-- indexes instead of stored tsvector columns keep `select *` payloads small; the search function below uses
-- exactly these expressions so the planner can use the indexes.
create index if not exists tasks_fts_idx on public.tasks
  using gin (to_tsvector('simple', title));

create index if not exists notes_fts_idx on public.notes
  using gin (to_tsvector('simple', body_md));

create index if not exists days_fts_idx on public.days
  using gin (to_tsvector('simple',
    coalesce(reflection_well, '') || ' ' || coalesce(reflection_bad, '') || ' ' ||
    coalesce(reflection_change, '') || ' ' || coalesce(verdict_worked, '') || ' ' || coalesce(verdict_didnt, '')));

create index if not exists meals_fts_idx on public.meals
  using gin (to_tsvector('simple', coalesce(note, '')));

create index if not exists meal_items_fts_idx on public.meal_items
  using gin (to_tsvector('simple', name));

-- ---------------------------------------------------------------- tags (FR-JRNL-4)
create index if not exists taggings_tag_idx on public.taggings (user_id, tag_id) where deleted_at is null;

-- ---------------------------------------------------------------- filters (FR-HIST-4)
-- Days of one user that match every given filter (null = filter off). A tag matches a day when the day, one
-- of its tasks, or a note on the day or on one of its tasks carries the tag. "Gym yes" = status "went" or a
-- logged (not planned) workout.
create or replace function public.history_filter_days(
  p_user_id uuid,
  p_from date default null,
  p_to date default null,
  p_tag text default null,
  p_gym boolean default null,
  p_mood_min integer default null,
  p_mood_max integer default null
)
returns table (day_id uuid, date date, score smallint, mood smallint)
language sql
stable
security invoker
set search_path = ''
as $$
  select d.id, d.date, d.score, d.mood
  from public.days d
  where d.user_id = p_user_id
    and d.deleted_at is null
    and (p_from is null or d.date >= p_from)
    and (p_to is null or d.date <= p_to)
    and (p_mood_min is null or d.mood >= p_mood_min)
    and (p_mood_max is null or d.mood <= p_mood_max)
    and (
      p_gym is null
      or p_gym = (
        coalesce(d.gym_status = 'went', false)
        or exists (
          select 1 from public.workouts w
          where w.day_id = d.id and w.user_id = p_user_id and w.deleted_at is null and not w.is_planned
        )
      )
    )
    and (
      p_tag is null
      or exists (
        select 1
        from public.taggings tg
        join public.tags t on t.id = tg.tag_id and t.deleted_at is null
        left join public.tasks tk
          on tg.entity_type = 'task' and tk.id = tg.entity_id and tk.deleted_at is null
        left join public.notes n
          on tg.entity_type = 'note' and n.id = tg.entity_id and n.deleted_at is null
        left join public.tasks ntk
          on n.entity_type = 'task' and ntk.id = n.entity_id and ntk.deleted_at is null
        where tg.user_id = p_user_id
          and tg.deleted_at is null
          and t.name = lower(p_tag)
          and (
            (tg.entity_type = 'day' and tg.entity_id = d.id)
            or tk.day_id = d.id
            or (n.entity_type = 'day' and n.entity_id = d.id)
            or ntk.day_id = d.id
          )
      )
    )
$$;

-- ---------------------------------------------------------------- search (FR-HIST-3)
-- Full-text search across task titles, notes, reflections/verdicts, meal notes and meal item names, limited to
-- the days that pass the filters. Snippets mark hits with U+E000 … U+E001 (private-use characters) so the UI
-- can highlight them without rendering HTML.
create or replace function public.search_history(
  p_user_id uuid,
  p_query text,
  p_from date default null,
  p_to date default null,
  p_tag text default null,
  p_gym boolean default null,
  p_mood_min integer default null,
  p_mood_max integer default null,
  p_limit integer default 50
)
returns table (
  date date,
  day_id uuid,
  kind text,
  entity_id uuid,
  meal_id uuid,
  snippet text,
  rank real
)
language sql
stable
security invoker
set search_path = ''
as $$
  with q as (
    select websearch_to_tsquery('simple', coalesce(p_query, '')) as tsq,
           'StartSel=' || chr(57344) || ', StopSel=' || chr(57345) ||
           ', MaxWords=20, MinWords=8, ShortWord=1, MaxFragments=2, FragmentDelimiter=" … "' as opts
  ),
  d as (
    select f.day_id, f.date
    from public.history_filter_days(p_user_id, p_from, p_to, p_tag, p_gym, p_mood_min, p_mood_max) f
  ),
  hits as (
    -- task titles
    select d.date, d.day_id, 'task'::text as kind, t.id as entity_id, null::uuid as meal_id,
           ts_headline('simple', t.title, q.tsq, q.opts) as snippet,
           ts_rank(to_tsvector('simple', t.title), q.tsq) as rank
    from public.tasks t
    join d on d.day_id = t.day_id
    cross join q
    where t.user_id = p_user_id and t.deleted_at is null
      and to_tsvector('simple', t.title) @@ q.tsq

    union all
    -- reflections and verdicts
    select d.date, d.day_id, 'reflection', dy.id, null,
           ts_headline('simple', concat_ws(' · ', dy.reflection_well, dy.reflection_bad, dy.reflection_change,
                                           dy.verdict_worked, dy.verdict_didnt), q.tsq, q.opts),
           ts_rank(to_tsvector('simple',
             coalesce(dy.reflection_well, '') || ' ' || coalesce(dy.reflection_bad, '') || ' ' ||
             coalesce(dy.reflection_change, '') || ' ' || coalesce(dy.verdict_worked, '') || ' ' ||
             coalesce(dy.verdict_didnt, '')), q.tsq)
    from public.days dy
    join d on d.day_id = dy.id
    cross join q
    where dy.user_id = p_user_id
      and to_tsvector('simple',
            coalesce(dy.reflection_well, '') || ' ' || coalesce(dy.reflection_bad, '') || ' ' ||
            coalesce(dy.reflection_change, '') || ' ' || coalesce(dy.verdict_worked, '') || ' ' ||
            coalesce(dy.verdict_didnt, '')) @@ q.tsq

    union all
    -- notes on days, tasks, workouts and meals
    select d.date, d.day_id, 'note', n.id, m.id,
           ts_headline('simple', n.body_md, q.tsq, q.opts),
           ts_rank(to_tsvector('simple', n.body_md), q.tsq)
    from public.notes n
    left join public.tasks tk on n.entity_type = 'task' and tk.id = n.entity_id
    left join public.workouts w on n.entity_type = 'workout' and w.id = n.entity_id
    left join public.meals m on n.entity_type = 'meal' and m.id = n.entity_id
    join d on d.day_id = case n.entity_type
                           when 'day' then n.entity_id
                           when 'task' then tk.day_id
                           when 'workout' then w.day_id
                           when 'meal' then m.day_id
                         end
    cross join q
    where n.user_id = p_user_id and n.deleted_at is null
      and to_tsvector('simple', n.body_md) @@ q.tsq

    union all
    -- meal notes
    select d.date, d.day_id, 'meal', m.id, m.id,
           ts_headline('simple', m.note, q.tsq, q.opts),
           ts_rank(to_tsvector('simple', coalesce(m.note, '')), q.tsq)
    from public.meals m
    join d on d.day_id = m.day_id
    cross join q
    where m.user_id = p_user_id and m.deleted_at is null
      and to_tsvector('simple', coalesce(m.note, '')) @@ q.tsq

    union all
    -- meal item names
    select d.date, d.day_id, 'meal_item', mi.id, m.id,
           ts_headline('simple', mi.name, q.tsq, q.opts),
           ts_rank(to_tsvector('simple', mi.name), q.tsq)
    from public.meal_items mi
    join public.meals m on m.id = mi.meal_id and m.deleted_at is null
    join d on d.day_id = m.day_id
    cross join q
    where mi.user_id = p_user_id and mi.deleted_at is null
      and to_tsvector('simple', mi.name) @@ q.tsq
  )
  select h.date, h.day_id, h.kind, h.entity_id, h.meal_id, h.snippet, h.rank
  from hits h
  order by h.date desc, h.rank desc, h.kind, h.entity_id
  limit greatest(1, least(coalesce(p_limit, 50), 200))
$$;

-- ---------------------------------------------------------------- grants
revoke all on function public.history_filter_days(uuid, date, date, text, boolean, integer, integer)
  from public, anon;
revoke all on function public.search_history(uuid, text, date, date, text, boolean, integer, integer, integer)
  from public, anon;
grant execute on function public.history_filter_days(uuid, date, date, text, boolean, integer, integer)
  to authenticated, service_role;
grant execute on function public.search_history(uuid, text, date, date, text, boolean, integer, integer, integer)
  to authenticated, service_role;
