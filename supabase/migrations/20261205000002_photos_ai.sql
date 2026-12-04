-- Photo extras (Phase 3.5): photo of the day (FR-GYM-9) and meal photo suggestions (FR-FOOD-8). Safe to re-run.

-- ---------------------------------------------------------------- day photos: optional caption
-- Day photos reuse public.photos with entity_type = 'day' (already allowed by the check constraint).
alter table public.photos add column if not exists caption text;
alter table public.photos drop constraint if exists photos_caption_length;
alter table public.photos add constraint photos_caption_length check (char_length(caption) <= 300);

-- Lists the day photos of a date range without scanning meal photos.
create index if not exists photos_user_type_created_idx on public.photos (user_id, entity_type, created_at);

-- ---------------------------------------------------------------- photo suggestions: owner switch
alter table public.profiles add column if not exists photo_ai_enabled boolean not null default true;

-- ---------------------------------------------------------------- photo suggestions: daily call budget
-- One row per user and day (the owner's local date, passed in by the server) counting calls to the vision API,
-- so the free tier is never exceeded. Older days of the user are removed on every hit.
create table if not exists private.photo_ai_usage (
  user_id uuid not null references auth.users on delete cascade,
  day date not null,
  calls integer not null default 0,
  primary key (user_id, day)
);
revoke all on private.photo_ai_usage from public, anon, authenticated;

-- Counts one call. Returns whether it is within the limit and the count so far today.
-- Callable by the signed-in owner for themselves, and by the server (service role) for agent calls.
create or replace function public.photo_ai_hit(p_user_id uuid, p_day date, p_limit integer default 50)
returns table (allowed boolean, used integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_calls integer;
begin
  if auth.uid() is not null and auth.uid() <> p_user_id then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  insert into private.photo_ai_usage as u (user_id, day, calls)
  values (p_user_id, p_day, 1)
  on conflict (user_id, day) do update set calls = u.calls + 1
  returning u.calls into v_calls;

  delete from private.photo_ai_usage x where x.user_id = p_user_id and x.day < p_day;

  return query select v_calls <= p_limit, v_calls;
end;
$$;

revoke all on function public.photo_ai_hit(uuid, date, integer) from public, anon;
grant execute on function public.photo_ai_hit(uuid, date, integer) to authenticated, service_role;
