-- Spending (FR-SPEND-1..4): spends in ₹ with editable spend categories, History search over spend notes and
-- one security-invoker function for the Insights spend charts. Amounts are integer paise (₹1 = 100 paise),
-- so sums are exact. Safe to re-run.

-- ---------------------------------------------------------------- tables
create table if not exists public.spend_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  color text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists spend_categories_user_idx on public.spend_categories (user_id);

create table if not exists public.spends (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  day_id uuid not null references public.days on delete cascade,
  category_id uuid references public.spend_categories on delete set null,
  -- ₹ × 100. Up to ₹1 crore per spend.
  amount_paise bigint not null check (amount_paise > 0 and amount_paise <= 1000000000),
  note text check (note is null or char_length(note) <= 500),
  spent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists spends_user_day_idx on public.spends (user_id, day_id);
create index if not exists spends_category_idx on public.spends (category_id);
-- History search (FR-SPEND-3): same 'simple' expression the search function uses.
create index if not exists spends_fts_idx on public.spends
  using gin (to_tsvector('simple', coalesce(note, '')));

-- ---------------------------------------------------------------- triggers + RLS (same four policies as every table)
do $$
declare
  t text;
begin
  foreach t in array array['spend_categories', 'spends'] loop
    execute format('drop trigger if exists set_updated_at on public.%I', t);
    execute format('create trigger set_updated_at before update on public.%I
                    for each row execute function private.set_updated_at()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);

    execute format('drop policy if exists "owner select" on public.%I', t);
    execute format('drop policy if exists "owner insert" on public.%I', t);
    execute format('drop policy if exists "owner update" on public.%I', t);
    execute format('drop policy if exists "owner delete" on public.%I', t);
    execute format('create policy "owner select" on public.%I for select to authenticated
                    using (user_id = (select auth.uid()))', t);
    execute format('create policy "owner insert" on public.%I for insert to authenticated
                    with check (user_id = (select auth.uid()))', t);
    execute format('create policy "owner update" on public.%I for update to authenticated
                    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('create policy "owner delete" on public.%I for delete to authenticated
                    using (user_id = (select auth.uid()))', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------- default spend categories (FR-SPEND-2)
create or replace function private.seed_default_spend_categories(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.spend_categories (user_id, name, color, sort_order)
  select p_user_id, c.name, c.color, c.sort_order
  from (values
    ('Food', '#f59e0b', 1),
    ('Travel', '#3b82f6', 2),
    ('Shopping', '#ec4899', 3),
    ('Bills', '#64748b', 4),
    ('Health', '#16a34a', 5),
    ('Entertainment', '#8b5cf6', 6),
    ('Other', '#0891b2', 7)
  ) as c (name, color, sort_order)
  where not exists (select 1 from public.spend_categories x where x.user_id = p_user_id);
$$;

-- Same body as Phase 2 plus the spend categories.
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
  perform private.seed_default_spend_categories(new.id);
  return new;
end;
$$;

-- Backfill: existing users with no spend categories at all (idempotent).
select private.seed_default_spend_categories(u.id) from auth.users u;

revoke all on function private.seed_default_spend_categories(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- get_spend_insights (FR-SPEND-4)
-- Spend totals for an inclusive local-date range: by category, per day (every date, zero when nothing was
-- spent) and per calendar month (the part of each month inside the range). Security invoker, so RLS applies;
-- p_user_id scopes service-role callers (REST / MCP) too.
create or replace function public.get_spend_insights(p_user_id uuid, p_from date, p_to date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
with
series as (
  select g::date as date
  from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g
),
s as (
  select sp.amount_paise, sp.category_id, d.date
  from public.spends sp
  join public.days d on d.id = sp.day_id and d.user_id = p_user_id
  where sp.user_id = p_user_id and sp.deleted_at is null and d.date between p_from and p_to
),
by_cat as (
  select s.category_id, coalesce(c.name, 'No category') as name, c.color, c.sort_order,
         sum(s.amount_paise)::bigint as paise, count(*)::integer as count
  from s
  left join public.spend_categories c on c.id = s.category_id
  group by s.category_id, c.name, c.color, c.sort_order
),
daily as (
  select se.date, coalesce(sum(s.amount_paise), 0)::bigint as paise
  from series se
  left join s on s.date = se.date
  group by se.date
),
monthly as (
  select to_char(date_trunc('month', s.date), 'YYYY-MM') as month, sum(s.amount_paise)::bigint as paise
  from s
  group by 1
)
select jsonb_build_object(
  'from', p_from,
  'to', p_to,
  'total_paise', coalesce((select sum(amount_paise) from s), 0),
  'count', (select count(*) from s),
  'categories', coalesce((
    select jsonb_agg(jsonb_build_object(
      'category_id', b.category_id, 'name', b.name, 'color', b.color, 'paise', b.paise, 'count', b.count
    ) order by b.paise desc, b.sort_order nulls last, b.name)
    from by_cat b
  ), '[]'::jsonb),
  'days', coalesce((
    select jsonb_agg(jsonb_build_object('date', d.date, 'paise', d.paise) order by d.date)
    from daily d
  ), '[]'::jsonb),
  'months', coalesce((
    select jsonb_agg(jsonb_build_object('month', m.month, 'paise', m.paise) order by m.month)
    from monthly m
  ), '[]'::jsonb)
);
$$;

revoke all on function public.get_spend_insights(uuid, date, date) from public, anon;
grant execute on function public.get_spend_insights(uuid, date, date) to authenticated, service_role;

-- ---------------------------------------------------------------- search (FR-SPEND-3)
-- search_history from 20261202000003 plus spend notes (kind 'spend').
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

    union all
    -- spend notes
    select d.date, d.day_id, 'spend', sp.id, null,
           ts_headline('simple', sp.note, q.tsq, q.opts),
           ts_rank(to_tsvector('simple', coalesce(sp.note, '')), q.tsq)
    from public.spends sp
    join d on d.day_id = sp.day_id
    cross join q
    where sp.user_id = p_user_id and sp.deleted_at is null
      and to_tsvector('simple', coalesce(sp.note, '')) @@ q.tsq
  )
  select h.date, h.day_id, h.kind, h.entity_id, h.meal_id, h.snippet, h.rank
  from hits h
  order by h.date desc, h.rank desc, h.kind, h.entity_id
  limit greatest(1, least(coalesce(p_limit, 50), 200))
$$;

revoke all on function public.search_history(uuid, text, date, date, text, boolean, integer, integer, integer)
  from public, anon;
grant execute on function public.search_history(uuid, text, date, date, text, boolean, integer, integer, integer)
  to authenticated, service_role;
