-- ============================================================================
-- Rollback for 20261230030000_cohort.sql
-- Removes attendance, welfare, members' voice, elections and announcements
-- (and their data), and restores the step 3 version of dgg_my_access.
-- Positions set by an election appointment stay as they are.
-- ============================================================================

begin;

drop table if exists public.announcement_reads cascade;
drop table if exists public.announcements cascade;
drop table if exists public.cohort_votes cascade;
drop table if exists public.cohort_nominations cascade;
drop table if exists public.cohort_elections cascade;
drop table if exists public.voice_votes cascade;
drop table if exists public.voice_posts cascade;
drop table if exists public.welfare_checkins cascade;
drop table if exists public.attendance cascade;

drop function if exists public.dgg_on_announcement();
drop function if exists public.dgg_announcement_seen(uuid);
drop function if exists public.dgg_in_audience(uuid);
drop function if exists public.dgg_can_announce(uuid);
drop function if exists public.dgg_election_appoint(uuid);
drop function if exists public.dgg_on_election();
drop function if exists public.dgg_election_turnout(uuid);
drop function if exists public.dgg_election_results(uuid);
drop function if exists public.dgg_voice_respond(uuid, text, text);
drop function if exists public.dgg_voice_list();
drop function if exists public.dgg_on_voice_post();
drop function if exists public.dgg_welfare_follow_up(uuid, text);
drop function if exists public.dgg_welfare_list(integer);
drop function if exists public.dgg_on_welfare();
drop function if exists public.dgg_attendance_summary(date);
drop function if exists public.dgg_attendance_register(date);
drop function if exists public.dgg_mark_attendance(uuid, date, text, text);
drop function if exists public.dgg_check_in(text, text);
drop function if exists public.dgg_people_lead_ids();
drop function if exists public.dgg_can_oversee(uuid);
drop function if exists public.dgg_is_people_lead(uuid);
drop function if exists public.dgg_is_cohort_lead(uuid);
drop function if exists public.dgg_today();
drop function if exists public.dgg_is_staff_member(uuid);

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
    'can_delegate', public.dgg_can_delegate(auth.uid())
  );
$$;


commit;
