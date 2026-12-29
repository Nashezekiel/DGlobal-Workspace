-- Rollback for supabase/migrations/20261229000000_access_guards.sql
-- Removes only the guard triggers and helper functions added there.
-- No tables, columns or data are touched.

begin;

drop trigger if exists dgg_guard_profiles      on public.profiles;
drop trigger if exists dgg_guard_tasks         on public.tasks;
drop trigger if exists dgg_guard_submissions   on public.submissions;
drop trigger if exists dgg_guard_notifications on public.notifications;
drop trigger if exists dgg_guard_messages      on public.messages;
drop trigger if exists dgg_guard_rooms         on public.rooms;
drop trigger if exists dgg_guard_bug_reports   on public.bug_reports;

drop function if exists public.dgg_guard_profiles();
drop function if exists public.dgg_guard_tasks();
drop function if exists public.dgg_guard_submissions();
drop function if exists public.dgg_guard_notifications();
drop function if exists public.dgg_guard_messages();
drop function if exists public.dgg_guard_rooms();
drop function if exists public.dgg_guard_bug_reports();
drop function if exists public.dgg_is_trusted();
drop function if exists public.dgg_is_admin();

commit;
