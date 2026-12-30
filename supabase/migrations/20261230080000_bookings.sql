-- ============================================================================
-- Meeting bookings
--   * Requests come from the public booking form (/book, linked from the main
--     website), from phone calls, or are typed in by the team.
--   * Who can see and manage them: Admin, Levels 1–3, and anyone Admin or the
--     CEO gives the "Manage bookings" permission. The host assigned to a
--     meeting can also see and update that meeting.
--   * Alerts: a new request alerts Admin, Level 1–2 and people with the
--     permission; the host is alerted when a meeting is given to them.
--   * Website requests are saved by the app's server (service role) after spam
--     checks; nobody signed out can read anything.
-- ============================================================================

alter table public.org_positions add column if not exists can_manage_bookings boolean not null default false;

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

create table if not exists public.meeting_bookings (
  id            uuid primary key default gen_random_uuid(),
  source        text not null default 'manual' check (source in ('website', 'call', 'manual')),
  status        text not null default 'new' check (status in ('new', 'confirmed', 'completed', 'cancelled', 'no_show')),
  name          text not null check (length(trim(name)) between 2 and 120),
  email         text check (email is null or (length(email) <= 200 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  phone         text check (phone is null or length(phone) <= 40),
  organisation  text check (organisation is null or length(organisation) <= 160),
  topic         text not null check (length(trim(topic)) between 2 and 200),
  message       text check (message is null or length(message) <= 3000),
  preferred_at  timestamptz,
  scheduled_at  timestamptz,
  duration_min  int not null default 30 check (duration_min between 10 and 480),
  meeting_link  text check (meeting_link is null or (length(meeting_link) <= 500 and meeting_link ~* '^https://')),
  location      text check (location is null or length(location) <= 200),
  notes         text check (notes is null or length(notes) <= 3000),
  assigned_to   uuid references public.profiles(id) on delete set null,
  created_by    uuid references public.profiles(id) on delete set null,
  ip_hash       text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint meeting_bookings_contact check (email is not null or phone is not null)
);

create index if not exists meeting_bookings_when on public.meeting_bookings (coalesce(scheduled_at, preferred_at, created_at));
create index if not exists meeting_bookings_ip on public.meeting_bookings (ip_hash, created_at);

alter table public.meeting_bookings enable row level security;

create policy meeting_bookings_select on public.meeting_bookings
  for select to authenticated
  using (public.dgg_can_bookings(auth.uid()) or assigned_to = auth.uid());

create policy meeting_bookings_insert on public.meeting_bookings
  for insert to authenticated
  with check (public.dgg_can_bookings(auth.uid()) and created_by = auth.uid() and source in ('call', 'manual'));

create policy meeting_bookings_update on public.meeting_bookings
  for update to authenticated
  using (public.dgg_can_bookings(auth.uid()) or assigned_to = auth.uid())
  with check (public.dgg_can_bookings(auth.uid()) or assigned_to = auth.uid());

create policy meeting_bookings_delete on public.meeting_bookings
  for delete to authenticated
  using (public.dgg_is_admin());

-- Keep who/where/when-created fixed; hosts can only change the meeting details.
create or replace function public.dgg_guard_bookings()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.source := old.source;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.ip_hash := old.ip_hash;
    if auth.uid() is not null and not public.dgg_can_bookings(auth.uid()) then
      -- the assigned host: may update status, time, link, location and notes only
      new.assigned_to := old.assigned_to;
      new.name := old.name;
      new.email := old.email;
      new.phone := old.phone;
      new.organisation := old.organisation;
      new.topic := old.topic;
      new.message := old.message;
    end if;
  elsif auth.uid() is not null then
    new.ip_hash := null;
  end if;
  return new;
end;
$$;

drop trigger if exists dgg_guard_bookings on public.meeting_bookings;
create trigger dgg_guard_bookings
  before insert or update on public.meeting_bookings
  for each row execute function public.dgg_guard_bookings();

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
           case new.source when 'website' then 'New booking from the website' when 'call' then 'New booking from a call' else 'New meeting booking' end,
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

drop trigger if exists dgg_on_booking on public.meeting_bookings;
create trigger dgg_on_booking
  after insert or update on public.meeting_bookings
  for each row execute function public.dgg_on_booking();

-- Admin or the CEO can give "Manage bookings" to anyone on the team.
create or replace function public.dgg_set_booking_access(p_user uuid, p_on boolean)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if not (public.dgg_is_admin() or exists (select 1 from public.org_positions o where o.user_id = me and o.position = 'ceo')) then
    raise exception 'Only the CEO or Admin can give booking access.' using errcode = '42501';
  end if;
  if p_user = me then
    raise exception 'You cannot change your own permissions.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_user and p.approval_status = 'approved' and p.role <> 'admin')
     or not exists (select 1 from public.org_positions o where o.user_id = p_user) then
    raise exception 'That person cannot hold permissions.' using errcode = '22023';
  end if;
  perform set_config('dgg.system_write', 'on', true);
  update public.org_positions set can_manage_bookings = p_on, updated_by = me where user_id = p_user;
  if p_on then
    insert into public.notifications (user_id, type, title, message, link)
    values (p_user, 'system', 'New permission', 'You can now see and manage meeting bookings.', '/bookings');
  end if;
  perform set_config('dgg.system_write', 'off', true);
end;
$$;

revoke all on function public.dgg_set_booking_access(uuid, boolean) from public, anon;
grant execute on function public.dgg_set_booking_access(uuid, boolean) to authenticated;
revoke all on function public.dgg_can_bookings(uuid) from public, anon;
grant execute on function public.dgg_can_bookings(uuid) to authenticated;

-- Same as before, plus can_bookings / can_grant_bookings.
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
                    or exists (select 1 from public.org_squads s where s.leader_id = auth.uid() or s.manager_id = auth.uid()),
    'can_bookings', public.dgg_can_bookings(auth.uid())
                    or exists (select 1 from public.meeting_bookings b where b.assigned_to = auth.uid()),
    'can_grant_bookings', public.dgg_is_admin()
                    or exists (select 1 from public.org_positions o where o.user_id = auth.uid() and o.position = 'ceo')
  );
$$;
