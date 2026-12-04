-- Agent access (PRD §4.11 FR-AGT-1/6/7, §5 Agent access tables). Idempotent: safe to re-run.
--
-- Agents call the app's REST and MCP routes with a bearer token. The route hashes the token, looks it up
-- with the server-only service-role client and runs the same lib/services/* functions as the UI with the
-- owner's user_id, filtering every query by it explicitly. The browser never sees token hashes and never
-- writes the audit log.

-- ---------------------------------------------------------------- ensure_day for a given user
-- ensure_day(date) relies on auth.uid(), which is null for the service-role client. ensure_day_for runs
-- the very same function for an explicit user:
--   * a signed-in browser user may only pass their own id (anything else raises 42501);
--   * the service role (server-side agent calls) may pass the owner's id: the JWT claims are switched to
--     that user for the duration of the call only, so ensure_day and its auth.uid() defaults see the owner.
-- Any other caller (anon, no JWT) is refused.
create or replace function public.ensure_day_for(p_user_id uuid, p_date date)
returns public.days
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_claims text;
  v_day public.days;
begin
  if p_user_id is null then
    raise exception 'ensure_day_for requires a user' using errcode = '22004';
  end if;

  if v_uid is not null then
    if v_uid <> p_user_id then
      raise exception 'ensure_day_for: not your day' using errcode = '42501';
    end if;
    return public.ensure_day(p_date);
  end if;

  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'ensure_day_for requires a signed-in user or the service role' using errcode = '42501';
  end if;

  v_claims := current_setting('request.jwt.claims', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user_id, 'role', 'service_role')::text, true);
  v_day := public.ensure_day(p_date);
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  return v_day;
end;
$$;

revoke all on function public.ensure_day_for(uuid, date) from public, anon;
grant execute on function public.ensure_day_for(uuid, date) to authenticated, service_role;

-- ---------------------------------------------------------------- api_tokens: browser never reads token_hash
-- Re-assert the Phase 1 column grants (another migration may have re-granted the table).
revoke all on public.api_tokens from anon;
revoke select, insert, update on public.api_tokens from authenticated;
grant select (id, user_id, name, token_prefix, scope, expires_at, last_used_at, revoked_at,
              created_at, updated_at, deleted_at) on public.api_tokens to authenticated;
grant update (revoked_at, deleted_at) on public.api_tokens to authenticated;
grant select, insert, update, delete on public.api_tokens to service_role;
revoke delete on public.api_tokens from authenticated;

-- Revoking or removing a token is one-way: nobody can clear revoked_at / deleted_at again.
create or replace function private.api_tokens_one_way()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.revoked_at is not null and new.revoked_at is null then
    raise exception 'A revoked token cannot be re-enabled' using errcode = '42501';
  end if;
  if old.deleted_at is not null and new.deleted_at is null then
    raise exception 'A removed token cannot be restored' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists api_tokens_one_way on public.api_tokens;
create trigger api_tokens_one_way
  before update on public.api_tokens
  for each row execute function private.api_tokens_one_way();

-- ---------------------------------------------------------------- agent_audit_log: insert-only from the server
revoke all on public.agent_audit_log from anon;
revoke insert, update, delete on public.agent_audit_log from authenticated;
grant select on public.agent_audit_log to authenticated;
grant select, insert, update, delete on public.agent_audit_log to service_role;
create index if not exists agent_audit_log_token_idx on public.agent_audit_log (token_id);

-- ---------------------------------------------------------------- rate limit (FR-AGT-7)
-- Fixed one-minute windows per token, counted in Postgres (no Redis). Old windows of the token are
-- removed on every hit, so the table holds at most one row per active token.
create table if not exists private.agent_rate_limits (
  token_id uuid not null references public.api_tokens on delete cascade,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (token_id, window_start)
);
revoke all on private.agent_rate_limits from public, anon, authenticated;

-- Counts one request and stamps last_used_at. Returns whether it is within the limit.
create or replace function public.agent_rate_hit(p_token_id uuid, p_limit integer default 60)
returns table (allowed boolean, used integer, reset_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window timestamptz := date_trunc('minute', now());
  v_hits integer;
begin
  insert into private.agent_rate_limits as r (token_id, window_start, hits)
  values (p_token_id, v_window, 1)
  on conflict (token_id, window_start) do update set hits = r.hits + 1
  returning r.hits into v_hits;

  delete from private.agent_rate_limits x where x.token_id = p_token_id and x.window_start < v_window;

  if v_hits <= p_limit then
    update public.api_tokens t set last_used_at = now() where t.id = p_token_id;
  end if;

  return query select v_hits <= p_limit, v_hits, v_window + interval '1 minute';
end;
$$;

revoke all on function public.agent_rate_hit(uuid, integer) from public, anon, authenticated;
grant execute on function public.agent_rate_hit(uuid, integer) to service_role;
