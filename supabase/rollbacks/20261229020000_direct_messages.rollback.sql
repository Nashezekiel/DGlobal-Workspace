-- Rollback for supabase/migrations/20261229020000_direct_messages.sql
-- WARNING: this deletes the direct_messages table and every direct message in it.
-- Export the table first (Table Editor → direct_messages → Export) if you need a copy.

begin;

do $$
begin
  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'direct_messages'
  ) then
    alter publication supabase_realtime drop table public.direct_messages;
  end if;
end $$;

drop table if exists public.direct_messages;
drop function if exists public.dgg_guard_direct_messages();

commit;
