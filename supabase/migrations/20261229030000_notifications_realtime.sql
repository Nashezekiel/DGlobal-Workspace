-- ============================================================================
-- DGG Workspace: live notification updates
-- Rollback: supabase/rollbacks/20261229030000_notifications_realtime.rollback.sql
--
-- The notification bell subscribes to new rows, but the notifications table was
-- not part of Supabase Realtime, so new alerts only showed after a refresh.
-- Realtime still respects the existing RLS (each user only gets their own).
-- No tables, columns or data change.
-- ============================================================================

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
                     and schemaname = 'public' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;
