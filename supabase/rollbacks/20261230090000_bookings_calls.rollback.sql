-- ============================================================================
-- Rollback for 20261230090000_bookings_calls.sql
-- Restores the step-before versions. Bookings saved with source 'lms' are
-- relabelled 'manual' so the old rule can come back (nothing is deleted).
-- ============================================================================

begin;

update public.meeting_bookings set source = 'manual' where source = 'lms';

alter table public.meeting_bookings drop constraint if exists meeting_bookings_source_check;
alter table public.meeting_bookings add constraint meeting_bookings_source_check
  check (source in ('website', 'call', 'manual'));

drop policy if exists meeting_bookings_insert on public.meeting_bookings;
create policy meeting_bookings_insert on public.meeting_bookings
  for insert to authenticated
  with check (public.dgg_can_bookings(auth.uid()) and created_by = auth.uid() and source in ('call', 'manual'));

create or replace function public.dgg_can_bookings(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles p where p.id = uid and p.role = 'admin' and p.approval_status = 'approved')
      or exists (
        select 1 from public.org_positions o
        join public.profiles p on p.id = o.user_id
        where o.user_id = uid and p.approval_status = 'approved'
          and (o.level <= 3 or o.can_manage_bookings)
      );
$$;

alter table public.call_departments drop column if exists handles_bookings;

-- dgg_on_booking keeps working as is ('lms' simply no longer occurs).

commit;
