-- ============================================================================
-- Rollback for 20261230070000_push.sql
-- Stops push alerts and forgets every registered device.
-- The pg_net extension is left installed (harmless).
-- ============================================================================

begin;

drop trigger if exists dgg_on_notification_push on public.notifications;
drop function if exists public.dgg_on_notification_push();
alter table public.notifications drop column if exists pushed_at;
drop table if exists public.push_subscriptions cascade;

commit;
