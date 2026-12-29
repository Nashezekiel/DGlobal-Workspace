-- Rollback for supabase/migrations/20261229010000_profile_privacy.sql
-- Restores the policies exactly as exported from production on 2026-12-29.

begin;

drop policy if exists notifications_insert_admin_or_self on public.notifications;
create policy notifications_insert_admin_or_self
  on public.notifications
  for insert
  to authenticated
  with check (is_admin() or (user_id = auth.uid()));

drop policy if exists "View All Profiles" on public.profiles;
create policy "View All Profiles"
  on public.profiles
  for select
  to authenticated
  using (true);

drop view if exists public.profile_directory;
drop function if exists public.dgg_is_admin_user(uuid);

commit;
