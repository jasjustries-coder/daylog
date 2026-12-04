-- Offline write queue (PRD §6 "Offline", FR-MOB-7).
-- Every logging action the app sends carries a client-generated operation id. Once the action succeeds the id
-- and its result are stored here, so replaying the same queued operation after a lost response returns the
-- stored result instead of writing again (e.g. +250 ml water twice). Rows older than 30 days are pruned on write.
-- Safe to re-run.

create table if not exists public.offline_ops (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  op_id uuid not null,
  kind text not null check (char_length(kind) between 1 and 40),
  result jsonb,
  created_at timestamptz not null default now(),
  primary key (user_id, op_id)
);
create index if not exists offline_ops_user_created_idx on public.offline_ops (user_id, created_at);

alter table public.offline_ops enable row level security;

drop policy if exists "owner select" on public.offline_ops;
create policy "owner select" on public.offline_ops for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "owner insert" on public.offline_ops;
create policy "owner insert" on public.offline_ops for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists "owner delete" on public.offline_ops;
create policy "owner delete" on public.offline_ops for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.offline_ops from anon;
revoke update on public.offline_ops from authenticated;
grant select, insert, delete on public.offline_ops to authenticated;
grant select, insert, update, delete on public.offline_ops to service_role;

-- Records an applied operation (first write wins) and prunes the caller's entries older than 30 days.
create or replace function public.record_offline_op(p_op_id uuid, p_kind text, p_result jsonb)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.offline_ops (user_id, op_id, kind, result)
  values (auth.uid(), p_op_id, p_kind, p_result)
  on conflict (user_id, op_id) do nothing;
  delete from public.offline_ops
  where user_id = auth.uid() and created_at < now() - interval '30 days';
$$;

revoke all on function public.record_offline_op(uuid, text, jsonb) from public, anon;
grant execute on function public.record_offline_op(uuid, text, jsonb) to authenticated;
