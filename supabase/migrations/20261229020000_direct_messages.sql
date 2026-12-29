-- ============================================================================
-- DGG Workspace: private direct messages between Admin and staff
-- Status: PROPOSED. Do NOT run on production until approved.
-- Rollback: supabase/rollbacks/20261229020000_direct_messages.rollback.sql
-- Run AFTER: 20261229000000_access_guards.sql and 20261229010000_profile_privacy.sql
--
-- Adds ONE new table. Existing tables and data are not touched.
--   * Admin can message any staff member; staff can reply to Admin.
--   * Staff cannot message other staff here (team chat stays in rooms).
--   * Each person sees only their own conversations; Admin sees all.
--   * Messages cannot be edited or deleted (only "read" is recorded).
-- ============================================================================

begin;

create table if not exists public.direct_messages (
  id           uuid primary key default gen_random_uuid(),
  sender_id    uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  content      text not null check (char_length(btrim(content)) between 1 and 4000),
  created_at   timestamptz not null default now(),
  read_at      timestamptz,
  check (sender_id <> recipient_id)
);

create index if not exists direct_messages_recipient_idx on public.direct_messages (recipient_id, created_at desc);
create index if not exists direct_messages_sender_idx    on public.direct_messages (sender_id, created_at desc);

alter table public.direct_messages enable row level security;

create policy direct_messages_select_own_or_admin
  on public.direct_messages for select to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid() or is_admin());

create policy direct_messages_insert_admin_or_reply_to_admin
  on public.direct_messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and (
      is_admin()
      or (is_approved_user() and public.dgg_is_admin_user(recipient_id))
    )
  );

create policy direct_messages_update_recipient_read
  on public.direct_messages for update to authenticated
  using (recipient_id = auth.uid() or is_admin())
  with check (recipient_id = auth.uid() or is_admin());

-- Only read_at may change after sending
create or replace function public.dgg_guard_direct_messages()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.sender_id is distinct from old.sender_id
     or new.recipient_id is distinct from old.recipient_id
     or new.content is distinct from old.content
     or new.created_at is distinct from old.created_at then
    raise exception 'Messages cannot be edited.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists dgg_guard_direct_messages on public.direct_messages;
create trigger dgg_guard_direct_messages
  before update on public.direct_messages
  for each row execute function public.dgg_guard_direct_messages();

-- Live updates (Supabase Realtime respects the policies above)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.direct_messages;
  end if;
end $$;

commit;
