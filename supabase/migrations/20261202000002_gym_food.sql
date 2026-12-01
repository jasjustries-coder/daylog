-- Phase 3 gym and food extras (FR-GYM-5/7, FR-FOOD-5/6). Safe to re-run.

-- ---------------------------------------------------------------- add_water (FR-FOOD-6)
-- Adds p_delta ml (negative to subtract) to the caller's day_metrics.water_ml in one statement, so quick taps
-- never lose an increment. Never goes below 0. Returns the new total. Creates the metrics row when missing.
create or replace function public.add_water(p_day_id uuid, p_delta integer)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_total integer;
begin
  if v_uid is null then
    raise exception 'add_water requires a signed-in user' using errcode = '42501';
  end if;
  if p_delta is null or p_delta < -5000 or p_delta > 5000 then
    raise exception 'water change must be between -5000 and 5000 ml' using errcode = '22023';
  end if;
  if not exists (select 1 from public.days d where d.id = p_day_id and d.user_id = v_uid) then
    raise exception 'unknown day' using errcode = '42501';
  end if;

  insert into public.day_metrics as m (user_id, day_id, water_ml)
  values (v_uid, p_day_id, greatest(0, p_delta))
  on conflict (day_id) do update
    set water_ml = greatest(0, coalesce(case when m.deleted_at is null then m.water_ml end, 0) + p_delta),
        deleted_at = null
  returning m.water_ml into v_total;

  return v_total;
end;
$$;

revoke all on function public.add_water(uuid, integer) from public, anon;
grant execute on function public.add_water(uuid, integer) to authenticated;

-- ---------------------------------------------------------------- indexes
-- Personal records and template prefill read an exercise's sets newest first.
create index if not exists workout_sets_exercise_created_idx
  on public.workout_sets (user_id, exercise_id, created_at desc)
  where deleted_at is null;

-- Open Food Facts saves are de-duplicated by barcode.
create index if not exists foods_user_barcode_idx
  on public.foods (user_id, barcode)
  where barcode is not null and deleted_at is null;
