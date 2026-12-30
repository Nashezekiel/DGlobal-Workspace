-- ============================================================================
-- Rollback for 20261230000000_org_structure.sql
-- Removes the structure tables (units, squads, positions and staff numbers).
-- Notifications already sent stay in public.notifications.
-- ============================================================================

begin;

drop table if exists public.org_positions cascade;
drop table if exists public.org_squads cascade;
drop table if exists public.org_units cascade;
drop sequence if exists public.org_staff_number_seq;

drop function if exists public.dgg_org_squad_roles();
drop function if exists public.dgg_org_position_sync();
drop function if exists public.dgg_org_position_alert();

commit;
