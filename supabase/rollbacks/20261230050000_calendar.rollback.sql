-- ============================================================================
-- Rollback for 20261230050000_calendar.sql
-- Removes the shared calendar and its events.
-- ============================================================================

begin;

drop table if exists public.calendar_events cascade;
drop function if exists public.dgg_on_calendar_event();
drop function if exists public.dgg_calendar_event_touch();

commit;
