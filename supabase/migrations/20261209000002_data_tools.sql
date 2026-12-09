-- Phase 4 slice B: restore from the JSON export (FR-SET-4) and the usage meter (FR-SET-5).
-- Idempotent: safe to run again.

-- ---------------------------------------------------------------- score trigger: skip during an import
-- The import recomputes every day score once at the end, so the per-row trigger is skipped while
-- `daylog.importing` is set for the current transaction.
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
  if coalesce(current_setting('daylog.importing', true), '') = 'on' then
    return null;
  end if;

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

-- ---------------------------------------------------------------- import_user_data (FR-SET-4)
-- SECURITY INVOKER: every insert and update runs under the caller's RLS policies, so a session can only
-- write its own rows. user_id is forced to auth.uid() whatever the file says. One call = one transaction.
--
-- p_tables: { table_name: [row, ...] } already id-remapped by the server (lib/data-import.ts).
-- p_mode:   'merge'   → insert rows whose id is new, skip the rest (any unique conflict skips the row);
--           'replace' → soft-delete every current row first, then insert or update every row by id and
--                       copy the profile settings.
-- Returns { tables: { name: { total, inserted, updated, skipped } }, rescored }.
create or replace function public.import_user_data(p_tables jsonb, p_mode text default 'merge')
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_order constant text[] := array[
    'categories', 'spend_categories', 'recurring_rules', 'exercises', 'workout_templates',
    'workout_template_items', 'foods', 'habits', 'trackers', 'tags', 'days', 'tasks', 'time_entries',
    'workouts', 'workout_sets', 'meals', 'meal_items', 'photos', 'day_metrics', 'habit_logs',
    'tracker_values', 'notes', 'taggings', 'spends'
  ];
  v_table text;
  v_rows jsonb;
  v_cols text[];
  v_insert_cols text;
  v_select_cols text;
  v_update_set text;
  v_total integer;
  v_inserted integer;
  v_updated integer;
  v_result jsonb := '{}'::jsonb;
  v_now timestamptz := now();
  v_profile jsonb;
  v_rescored integer := 0;
  v_day record;
begin
  if v_uid is null then
    raise exception 'Sign in to restore data' using errcode = '42501';
  end if;
  if p_mode is null or p_mode not in ('merge', 'replace') then
    raise exception 'Unknown restore mode' using errcode = '22023';
  end if;
  if p_tables is null or jsonb_typeof(p_tables) <> 'object' then
    raise exception 'Nothing to restore' using errcode = '22023';
  end if;

  perform set_config('daylog.importing', 'on', true);

  if p_mode = 'replace' then
    foreach v_table in array v_order loop
      execute format('update public.%I set deleted_at = $1 where user_id = $2 and deleted_at is null', v_table)
        using v_now, v_uid;
    end loop;

    v_profile := p_tables -> 'profiles' -> 0;
    if v_profile is not null and jsonb_typeof(v_profile) = 'object' then
      select array_agg(quote_ident(a.attname) order by a.attnum)
      into v_cols
      from pg_attribute a
      where a.attrelid = 'public.profiles'::regclass and a.attnum > 0 and not a.attisdropped
        and a.attgenerated = ''
        and a.attname not in ('id', 'role', 'created_at', 'updated_at', 'deleted_at')
        and v_profile ? a.attname;
      if v_cols is not null then
        execute format(
          'update public.profiles p set (%1$s) = (select %2$s from jsonb_populate_record(p, $1) r) where p.id = $2',
          array_to_string(v_cols, ', '),
          (select string_agg('r.' || c, ', ') from unnest(v_cols) c)
        ) using v_profile, v_uid;
      end if;
    end if;
  end if;

  foreach v_table in array v_order loop
    v_rows := p_tables -> v_table;
    if v_rows is null or jsonb_typeof(v_rows) <> 'array' or jsonb_array_length(v_rows) = 0 then
      continue;
    end if;
    v_total := jsonb_array_length(v_rows);

    -- Columns that exist in the table and appear in the file (missing ones take their defaults).
    select array_agg(a.attname::text order by a.attnum)
    into v_cols
    from pg_attribute a
    where a.attrelid = format('public.%I', v_table)::regclass and a.attnum > 0 and not a.attisdropped
      and a.attgenerated = ''
      and (a.attname = 'user_id' or exists (
        select 1 from jsonb_array_elements(v_rows) e where e ? a.attname
      ));
    if v_cols is null or not ('id' = any(v_cols)) then
      raise exception 'Rows in % have no id', v_table using errcode = '22023';
    end if;

    v_insert_cols := (select string_agg(quote_ident(c), ', ') from unnest(v_cols) c);
    v_select_cols := (select string_agg(case when c = 'user_id' then '$2' else 'r.' || quote_ident(c) end, ', ')
                      from unnest(v_cols) c);

    if p_mode = 'merge' then
      execute format(
        'with ins as (insert into public.%1$I (%2$s) select %3$s from jsonb_populate_recordset(null::public.%1$I, $1) r '
        'on conflict do nothing returning 1) select count(*)::int from ins',
        v_table, v_insert_cols, v_select_cols
      ) into v_inserted using v_rows, v_uid;
      v_updated := 0;
    else
      v_update_set := (select string_agg(format('%1$I = excluded.%1$I', c), ', ')
                       from unnest(v_cols) c where c not in ('id', 'user_id', 'created_at'));
      execute format(
        'with up as (insert into public.%1$I (%2$s) select %3$s from jsonb_populate_recordset(null::public.%1$I, $1) r '
        'on conflict (id) do update set %4$s returning (xmax = 0) as inserted) '
        'select count(*) filter (where inserted)::int, count(*) filter (where not inserted)::int from up',
        v_table, v_insert_cols, v_select_cols, coalesce(v_update_set, 'id = excluded.id')
      ) into v_inserted, v_updated using v_rows, v_uid;
    end if;

    v_result := v_result || jsonb_build_object(v_table, jsonb_build_object(
      'total', v_total, 'inserted', v_inserted, 'updated', v_updated,
      'skipped', v_total - v_inserted - v_updated
    ));
  end loop;

  perform set_config('daylog.importing', 'off', true);

  for v_day in select d.id from public.days d where d.user_id = v_uid and d.deleted_at is null loop
    perform public.recompute_day_score(v_day.id);
    v_rescored := v_rescored + 1;
  end loop;

  return jsonb_build_object('tables', v_result, 'rescored', v_rescored);
end;
$$;

revoke all on function public.import_user_data(jsonb, text) from public, anon;
grant execute on function public.import_user_data(jsonb, text) to authenticated;

-- ---------------------------------------------------------------- usage_stats (FR-SET-5)
-- SECURITY DEFINER so it can read pg_database_size and storage.objects; only a signed-in owner may call
-- it, and it returns numbers only (sizes and the caller's own row counts). p_tables = false skips the
-- per-table counts (the nav only needs the two totals).
drop function if exists public.usage_stats();
create or replace function public.usage_stats(p_tables boolean default true)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_tables constant text[] := array[
    'profiles', 'days', 'categories', 'recurring_rules', 'tasks', 'time_entries', 'exercises',
    'workout_templates', 'workout_template_items', 'workouts', 'workout_sets', 'foods', 'meals',
    'meal_items', 'photos', 'day_metrics', 'habits', 'habit_logs', 'trackers', 'tracker_values', 'notes',
    'spend_categories', 'spends', 'tags', 'taggings', 'api_tokens', 'agent_audit_log'
  ];
  v_table text;
  v_rows bigint;
  v_list jsonb := '[]'::jsonb;
begin
  if v_uid is null or not exists (
    select 1 from public.profiles p where p.id = v_uid and p.role = 'owner'
  ) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  foreach v_table in array (case when p_tables then v_tables else array[]::text[] end) loop
    execute format('select count(*) from public.%I where %I = $1', v_table,
                   case when v_table = 'profiles' then 'id' else 'user_id' end)
      into v_rows using v_uid;
    v_list := v_list || jsonb_build_object(
      'table', v_table,
      'rows', v_rows,
      'bytes', pg_total_relation_size(format('public.%I', v_table)::regclass)
    );
  end loop;

  return jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'storage_user_bytes', (
      select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o
      where o.bucket_id = 'photos' and (storage.foldername(o.name))[1] = v_uid::text
    ),
    'storage_user_objects', (
      select count(*) from storage.objects o
      where o.bucket_id = 'photos' and (storage.foldername(o.name))[1] = v_uid::text
    ),
    'storage_bucket_bytes', (
      select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o where o.bucket_id = 'photos'
    ),
    'tables', v_list
  );
end;
$$;

revoke all on function public.usage_stats(boolean) from public, anon;
grant execute on function public.usage_stats(boolean) to authenticated;
