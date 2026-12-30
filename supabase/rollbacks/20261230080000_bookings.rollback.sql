-- ============================================================================
-- Rollback for 20261230080000_bookings.sql
-- Removes meeting bookings (and their data) and the "Manage bookings"
-- permission, and restores the previous dgg_my_access.
-- ============================================================================

begin;

create or replace function public.dgg_my_access()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'is_admin', public.dgg_is_admin(),
    'level', (select o.level from public.org_positions o where o.user_id = auth.uid()),
    'is_reviewer', public.dgg_is_reviewer(),
    'is_manager', exists (select 1 from public.org_squads s where s.manager_id = auth.uid()),
    'in_squad', exists (select 1 from public.org_positions o where o.user_id = auth.uid() and o.squad_id is not null)
                or exists (select 1 from public.org_squads s where s.leader_id = auth.uid() or s.manager_id = auth.uid()),
    'is_exec', public.dgg_is_exec(auth.uid()),
    'can_delegate', public.dgg_can_delegate(auth.uid()),
    'is_cohort_lead', public.dgg_is_cohort_lead(auth.uid()),
    'is_people_lead', public.dgg_is_people_lead(auth.uid()),
    'oversees_squad', exists (select 1 from public.org_squads s where s.leader_id = auth.uid() or s.manager_id = auth.uid()),
    'can_announce', public.dgg_is_people_lead(auth.uid())
                    or exists (select 1 from public.org_squads s where s.leader_id = auth.uid() or s.manager_id = auth.uid())
  );
$$;

drop table if exists public.meeting_bookings cascade;
drop function if exists public.dgg_on_booking();
drop function if exists public.dgg_guard_bookings();
drop function if exists public.dgg_set_booking_access(uuid, boolean);
drop function if exists public.dgg_can_bookings(uuid);
alter table public.org_positions drop column if exists can_manage_bookings;

commit;
