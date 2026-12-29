-- ============================================================================
-- Rollback for 20261229040000_calls.sql
-- Removes the Calls tables (and their data) and restores dgg_is_trusted().
-- Call-back tasks already created stay in public.tasks (they are normal tasks).
-- ============================================================================

begin;

do $$
begin
  if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'call_logs') then
    alter publication supabase_realtime drop table public.call_logs;
  end if;
end $$;

drop table if exists public.call_logs cascade;
drop table if exists public.call_access_requests cascade;
drop table if exists public.call_department_members cascade;
drop table if exists public.call_departments cascade;
drop table if exists public.call_settings cascade;

drop function if exists public.dgg_guard_call_logs();
drop function if exists public.dgg_call_missed_callback();
drop function if exists public.dgg_call_request_events();
drop function if exists public.dgg_call_lead_member();
drop function if exists public.dgg_calls_can_access(uuid);
drop function if exists public.dgg_calls_on();

create or replace function public.dgg_is_trusted()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is null or public.dgg_is_admin();
$$;

commit;
