-- ============================================================================
-- Bookings: team-entered only, and linked to the "Schedule a Meeting" call line
--   * New source 'lms' for meetings already booked on the main website / LMS
--     that the team copies in.
--   * call_departments.handles_bookings: switch it on for the line that takes
--     meeting requests (IVR key 5). Its lead and members can then see and add
--     bookings, like Levels 1–3.
-- ============================================================================

alter table public.meeting_bookings drop constraint if exists meeting_bookings_source_check;
alter table public.meeting_bookings add constraint meeting_bookings_source_check
  check (source in ('website', 'call', 'manual', 'lms'));

drop policy if exists meeting_bookings_insert on public.meeting_bookings;
create policy meeting_bookings_insert on public.meeting_bookings
  for insert to authenticated
  with check (public.dgg_can_bookings(auth.uid()) and created_by = auth.uid() and source in ('call', 'manual', 'lms'));

alter table public.call_departments add column if not exists handles_bookings boolean not null default false;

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
      )
      or exists (
        select 1 from public.call_departments d
        join public.profiles p on p.id = uid and p.approval_status = 'approved'
        where d.handles_bookings
          and (d.lead_id = uid or exists (select 1 from public.call_department_members m where m.department_id = d.id and m.user_id = uid))
      );
$$;

create or replace function public.dgg_on_booking()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  when_text text;
begin
  when_text := to_char(coalesce(new.scheduled_at, new.preferred_at) at time zone 'Africa/Lagos', 'FMDy DD Mon, HH24:MI');
  perform set_config('dgg.system_write', 'on', true);

  if tg_op = 'INSERT' then
    insert into public.notifications (user_id, type, title, message, link, metadata)
    select p.id, 'system',
           case new.source when 'website' then 'New booking from the website'
                           when 'call' then 'New booking from a call'
                           when 'lms' then 'New booking from the LMS'
                           else 'New meeting booking' end,
           new.name || coalesce(' (' || nullif(trim(new.organisation), '') || ')', '') || ': ' || new.topic
             || coalesce(' · ' || when_text, ''),
           case when p.role = 'admin' then '/admin/bookings' else '/bookings' end,
           jsonb_build_object('booking_id', new.id)
    from public.profiles p
    left join public.org_positions o on o.user_id = p.id
    where p.approval_status = 'approved'
      and p.id is distinct from me
      and (p.role = 'admin' or o.level <= 2 or o.can_manage_bookings);
  end if;

  if new.assigned_to is not null
     and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to)
     and new.assigned_to is distinct from me then
    insert into public.notifications (user_id, type, title, message, link, metadata)
    values (new.assigned_to, 'system', 'You are hosting a meeting',
            new.topic || ' with ' || new.name || coalesce(' · ' || when_text, ''),
            '/bookings', jsonb_build_object('booking_id', new.id));
  end if;

  if tg_op = 'UPDATE' and new.assigned_to is not null and new.assigned_to is distinct from me
     and new.assigned_to = old.assigned_to
     and (new.scheduled_at is distinct from old.scheduled_at or (new.status = 'cancelled' and old.status <> 'cancelled')) then
    insert into public.notifications (user_id, type, title, message, link, metadata)
    values (new.assigned_to, 'system',
            case when new.status = 'cancelled' then 'Meeting cancelled' else 'Meeting time changed' end,
            new.topic || ' with ' || new.name || coalesce(' · ' || when_text, ''),
            '/bookings', jsonb_build_object('booking_id', new.id));
  end if;

  perform set_config('dgg.system_write', 'off', true);
  return new;
end;
$$;
