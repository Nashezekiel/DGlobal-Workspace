-- ============================================================================
-- Shared calendar: events, meetings, holidays and key dates.
--   * Everyone sees company-wide events and events for their own squad.
--   * Admin, the CEO / Directorate / Cohort Leads (people leads), and a squad's
--     leader or manager (for their squad) can add events.
--   * Task due dates and election dates are shown alongside in the app; they are
--     read from their own tables, so nothing is copied here.
-- ============================================================================

create table if not exists public.calendar_events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(trim(title)) between 2 and 160),
  details     text not null default '',
  kind        text not null default 'event' check (kind in ('event', 'meeting', 'holiday', 'deadline', 'training')),
  starts_on   date not null,
  ends_on     date not null,
  start_time  time,
  end_time    time,
  location    text,
  squad_id    uuid references public.org_squads(id) on delete cascade,  -- null = everyone
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint calendar_events_dates check (ends_on >= starts_on and ends_on - starts_on <= 60)
);

create index if not exists calendar_events_range on public.calendar_events (starts_on, ends_on);

alter table public.calendar_events enable row level security;

create policy calendar_events_select on public.calendar_events
  for select to authenticated
  using (public.dgg_is_admin() or public.dgg_in_audience(squad_id));

create policy calendar_events_insert on public.calendar_events
  for insert to authenticated
  with check ((public.dgg_is_admin() or public.dgg_can_announce(squad_id)) and created_by = auth.uid());

create policy calendar_events_update on public.calendar_events
  for update to authenticated
  using (public.dgg_is_admin() or created_by = auth.uid())
  with check (public.dgg_is_admin() or (created_by = auth.uid() and public.dgg_can_announce(squad_id)));

create policy calendar_events_delete on public.calendar_events
  for delete to authenticated
  using (public.dgg_is_admin() or created_by = auth.uid());

create or replace function public.dgg_calendar_event_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

drop trigger if exists dgg_calendar_event_touch on public.calendar_events;
create trigger dgg_calendar_event_touch
  before insert or update on public.calendar_events
  for each row execute function public.dgg_calendar_event_touch();

-- Alert the audience when a new event is added (not for past events).
create or replace function public.dgg_on_calendar_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.ends_on < public.dgg_today() then
    return new;
  end if;
  perform set_config('dgg.system_write', 'on', true);
  insert into public.notifications (user_id, type, title, message, link, metadata)
  select p.id, 'system',
         'New on the calendar: ' || new.title,
         to_char(new.starts_on, 'FMDay DD Mon')
           || coalesce(' at ' || to_char(new.start_time, 'HH24:MI'), '')
           || coalesce(' · ' || nullif(trim(new.location), ''), ''),
         case when p.role = 'admin' then '/admin/calendar' else '/calendar' end,
         jsonb_build_object('event_id', new.id)
  from public.profiles p
  where p.approval_status = 'approved'
    and p.id <> coalesce(new.created_by, '00000000-0000-0000-0000-000000000000'::uuid)
    and (
      new.squad_id is null
      or p.role = 'admin'
      or exists (select 1 from public.org_positions o where o.user_id = p.id and (o.squad_id = new.squad_id or o.level <= 2))
      or exists (select 1 from public.org_squads s where s.id = new.squad_id and p.id in (s.leader_id, s.manager_id))
    );
  perform set_config('dgg.system_write', 'off', true);
  return new;
end;
$$;

drop trigger if exists dgg_on_calendar_event on public.calendar_events;
create trigger dgg_on_calendar_event
  after insert on public.calendar_events
  for each row execute function public.dgg_on_calendar_event();
