-- ============================================================================
-- DGG Workspace: profile privacy + staff alerts to Admin
-- Status: PROPOSED. Do NOT run on production until approved.
-- Rollback: supabase/rollbacks/20261229010000_profile_privacy.rollback.sql
-- Run AFTER: 20261229000000_access_guards.sql (uses public.dgg_is_admin)
--
-- Problems (from the live policies exported on 2026-12-29)
--   1. Policy "View All Profiles" (SELECT, using true) lets EVERY signed-in
--      user, even one still pending approval, read every profile row:
--      the admin account's email, everyone's phone numbers, etc.
--   2. Policy notifications_insert_admin_or_self only lets staff notify
--      themselves, so "task submitted for review" alerts to Admin fail.
--
-- Fix
--   * New view public.profile_directory: only id, display name, role,
--     job role, avatar. Admins appear as "Admin" with no avatar. Only approved
--     users (and Admin) get rows. No email, no phone.
--   * Drop "View All Profiles". The table is then readable only by the
--     owner of the row and by Admin (existing profiles_select_self_or_admin).
--   * Replace notifications_insert_admin_or_self so approved staff may also
--     notify admin accounts. (Link and content rules are in the guard trigger.)
--
-- No tables or columns are added or removed. No data is touched.
-- ============================================================================

begin;

-- Is this user id an admin account? (definer: works without reading profiles)
create or replace function public.dgg_is_admin_user(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles p where p.id = target and p.role = 'admin');
$$;

revoke all on function public.dgg_is_admin_user(uuid) from public;
grant execute on function public.dgg_is_admin_user(uuid) to authenticated, service_role;

-- Safe directory of people (runs as owner, so it can see all rows, but
-- exposes only these columns and only to approved users / Admin).
create or replace view public.profile_directory
with (security_barrier = true)
as
select
  p.id,
  case when p.role = 'admin' then 'Admin' else p.full_name end as display_name,
  p.role,
  case when p.role = 'admin' then null else p.job_role end as job_role,
  case when p.role = 'admin' then null else p.avatar_url end as avatar_url
from public.profiles p
where p.approval_status = 'approved'
  and (public.is_approved_user() or public.dgg_is_admin());

revoke all on public.profile_directory from public, anon;
grant select on public.profile_directory to authenticated;

-- 1. Stop everyone reading every profile
drop policy if exists "View All Profiles" on public.profiles;

-- 2. Let approved staff alert Admin
drop policy if exists notifications_insert_admin_or_self on public.notifications;
create policy notifications_insert_admin_or_self
  on public.notifications
  for insert
  to authenticated
  with check (
    is_admin()
    or user_id = auth.uid()
    or (is_approved_user() and public.dgg_is_admin_user(user_id))
  );

commit;
