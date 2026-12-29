-- ============================================================================
-- DGG Workspace: Calls section (departments, access requests, call log)
-- Rollback: supabase/rollbacks/20261229040000_calls.rollback.sql
-- Run AFTER: 20261229000000_access_guards.sql
--
-- Adds FIVE new tables. Existing tables and data are not touched.
-- One existing helper (dgg_is_trusted) gains a system-write flag so the
-- database itself can create call-back tasks and alerts.
--
--   * Calls is OFF until Admin switches it on (call_settings.enabled).
--   * Staff only see a department's calls after Admin adds them to it
--     (directly, or by approving their access request).
--   * Each department has one lead; missed calls become a "Call back" task
--     for that lead (or an alert to Admin if there is no lead yet).
--   * Live calling stays "waiting for Airtel" until provider_connected is set.
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- Trusted helper: also allow writes made by our own database triggers
-- (flag is transaction-local and set only inside SECURITY DEFINER functions)
-- ---------------------------------------------------------------------------
create or replace function public.dgg_is_trusted()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is null
      or public.dgg_is_admin()
      or coalesce(current_setting('dgg.system_write', true), '') = 'on';
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists public.call_settings (
  id                 smallint primary key default 1 check (id = 1),
  enabled            boolean not null default false,
  provider_connected boolean not null default false,
  provider_name      text not null default 'Airtel Business',
  main_number        text,
  updated_at         timestamptz not null default now()
);

insert into public.call_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.call_departments (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique check (char_length(btrim(name)) between 1 and 80),
  ivr_digit  smallint unique check (ivr_digit between 0 and 9),
  lead_id    uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

insert into public.call_departments (name, ivr_digit) values
  ('Programmes', 1),
  ('Business Services', 2),
  ('Tech', 3),
  ('Learning', 4),
  ('Reception', 0)
on conflict (name) do nothing;

create table if not exists public.call_department_members (
  department_id uuid not null references public.call_departments(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  added_by      uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  primary key (department_id, user_id)
);

create index if not exists call_department_members_user_idx on public.call_department_members (user_id);

create table if not exists public.call_access_requests (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles(id) on delete cascade,
  department_id uuid not null references public.call_departments(id) on delete cascade,
  reason        text check (reason is null or char_length(reason) <= 500),
  status        text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  reviewed_by   uuid references public.profiles(id) on delete set null,
  reviewed_at   timestamptz,
  created_at    timestamptz not null default now()
);

create unique index if not exists call_access_requests_one_pending
  on public.call_access_requests (user_id, department_id) where status = 'pending';

create table if not exists public.call_logs (
  id               uuid primary key default gen_random_uuid(),
  department_id    uuid not null references public.call_departments(id) on delete restrict,
  direction        text not null check (direction in ('inbound', 'outbound')),
  phone_number     text not null check (char_length(btrim(phone_number)) between 3 and 32),
  contact_name     text check (contact_name is null or char_length(contact_name) <= 120),
  status           text not null check (status in ('answered', 'missed', 'no_answer', 'busy', 'voicemail')),
  started_at       timestamptz not null default now(),
  duration_seconds integer check (duration_seconds is null or duration_seconds between 0 and 86400),
  handled_by       uuid references public.profiles(id) on delete set null,
  outcome          text check (outcome is null or char_length(outcome) <= 120),
  notes            text check (notes is null or char_length(notes) <= 2000),
  source           text not null default 'manual' check (source in ('manual', 'provider')),
  provider_call_id text unique,
  callback_task_id uuid references public.tasks(id) on delete set null,
  created_by       uuid references public.profiles(id) on delete set null,
  created_at       timestamptz not null default now()
);

create index if not exists call_logs_department_idx on public.call_logs (department_id, started_at desc);
create index if not exists call_logs_phone_idx on public.call_logs (phone_number);

-- ---------------------------------------------------------------------------
-- Access helpers
-- ---------------------------------------------------------------------------
create or replace function public.dgg_calls_on()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select enabled from public.call_settings where id = 1), false);
$$;

create or replace function public.dgg_calls_can_access(dept uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.dgg_is_admin()
      or (
        public.dgg_calls_on()
        and exists (select 1 from public.profiles p where p.id = auth.uid() and p.approval_status = 'approved')
        and (
          exists (select 1 from public.call_department_members m where m.department_id = dept and m.user_id = auth.uid())
          or exists (select 1 from public.call_departments d where d.id = dept and d.lead_id = auth.uid())
        )
      );
$$;

revoke all on function public.dgg_calls_on() from public;
revoke all on function public.dgg_calls_can_access(uuid) from public;
grant execute on function public.dgg_calls_on() to authenticated, service_role;
grant execute on function public.dgg_calls_can_access(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.call_settings enable row level security;
alter table public.call_departments enable row level security;
alter table public.call_department_members enable row level security;
alter table public.call_access_requests enable row level security;
alter table public.call_logs enable row level security;

create policy call_settings_select on public.call_settings
  for select to authenticated using (true);
create policy call_settings_update_admin on public.call_settings
  for update to authenticated using (public.dgg_is_admin()) with check (public.dgg_is_admin());

create policy call_departments_select on public.call_departments
  for select to authenticated using (public.dgg_is_admin() or is_approved_user());
create policy call_departments_admin_write on public.call_departments
  for all to authenticated using (public.dgg_is_admin()) with check (public.dgg_is_admin());

create policy call_members_select on public.call_department_members
  for select to authenticated using (public.dgg_is_admin() or user_id = auth.uid());
create policy call_members_admin_write on public.call_department_members
  for all to authenticated using (public.dgg_is_admin()) with check (public.dgg_is_admin());

create policy call_requests_select on public.call_access_requests
  for select to authenticated using (public.dgg_is_admin() or user_id = auth.uid());
create policy call_requests_insert_own on public.call_access_requests
  for insert to authenticated
  with check (
    user_id = auth.uid() and status = 'pending' and reviewed_by is null and reviewed_at is null
    and is_approved_user() and not public.dgg_is_admin()
  );
create policy call_requests_update_admin on public.call_access_requests
  for update to authenticated using (public.dgg_is_admin()) with check (public.dgg_is_admin());
create policy call_requests_delete on public.call_access_requests
  for delete to authenticated using (public.dgg_is_admin() or (user_id = auth.uid() and status = 'pending'));

create policy call_logs_select on public.call_logs
  for select to authenticated using (public.dgg_calls_can_access(department_id));
create policy call_logs_insert on public.call_logs
  for insert to authenticated
  with check (
    public.dgg_is_admin()
    or (public.dgg_calls_can_access(department_id) and created_by = auth.uid() and source = 'manual'
        and provider_call_id is null)
  );
create policy call_logs_update on public.call_logs
  for update to authenticated
  using (public.dgg_calls_can_access(department_id))
  with check (public.dgg_calls_can_access(department_id));
create policy call_logs_delete_admin on public.call_logs
  for delete to authenticated using (public.dgg_is_admin());

-- ---------------------------------------------------------------------------
-- Guard: staff may only edit the notes side of a call
-- ---------------------------------------------------------------------------
create or replace function public.dgg_guard_call_logs()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.dgg_is_trusted() then
    return new;
  end if;
  if new.department_id    is distinct from old.department_id
     or new.direction     is distinct from old.direction
     or new.phone_number  is distinct from old.phone_number
     or new.started_at    is distinct from old.started_at
     or new.source        is distinct from old.source
     or new.provider_call_id is distinct from old.provider_call_id
     or new.callback_task_id is distinct from old.callback_task_id
     or new.created_by    is distinct from old.created_by
     or new.created_at    is distinct from old.created_at
     or (new.handled_by is distinct from old.handled_by and new.handled_by is distinct from auth.uid()) then
    raise exception 'You can only update the notes, outcome or status of a call.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists dgg_guard_call_logs on public.call_logs;
create trigger dgg_guard_call_logs
  before update on public.call_logs
  for each row execute function public.dgg_guard_call_logs();

-- ---------------------------------------------------------------------------
-- Missed call -> "Call back" task for the department lead
-- (re-uses an open call-back task for the same number in the same department)
-- ---------------------------------------------------------------------------
create or replace function public.dgg_call_missed_callback()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  dept   public.call_departments%rowtype;
  open_task uuid;
  new_task  uuid;
  who    text;
begin
  -- Staff cannot link a call to a task themselves
  if tg_op = 'INSERT' and not public.dgg_is_trusted() then
    new.callback_task_id := null;
  end if;

  if new.status <> 'missed' or new.callback_task_id is not null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'missed' then
    return new;
  end if;

  select * into dept from public.call_departments where id = new.department_id;
  who := coalesce(nullif(btrim(new.contact_name), ''), new.phone_number);

  perform set_config('dgg.system_write', 'on', true);

  select l.callback_task_id into open_task
  from public.call_logs l
  join public.tasks t on t.id = l.callback_task_id
  where l.department_id = new.department_id
    and l.phone_number = new.phone_number
    and l.id <> new.id
    and t.status not in ('completed', 'achieved')
  order by l.started_at desc
  limit 1;

  if open_task is not null then
    update public.tasks
       set description = coalesce(description, '') || E'\n' || 'Missed again at '
                         || to_char(new.started_at at time zone 'Africa/Lagos', 'DD Mon YYYY HH24:MI') || '.',
           priority = 'high',
           updated_at = now()
     where id = open_task;
    new.callback_task_id := open_task;
  elsif dept.lead_id is not null then
    insert into public.tasks (title, description, status, priority, assigned_to, assigned_role, due_date, created_by)
    values (
      left('Call back ' || who || ' (' || dept.name || ')', 200),
      'Missed ' || new.direction || ' call from ' || new.phone_number || ' to ' || dept.name || ' at '
        || to_char(new.started_at at time zone 'Africa/Lagos', 'DD Mon YYYY HH24:MI') || '.'
        || case when new.notes is not null then E'\n' || new.notes else '' end,
      'pending', 'high', dept.lead_id, 'worker', (now() at time zone 'Africa/Lagos')::date, null
    )
    returning id into new_task;
    new.callback_task_id := new_task;

    insert into public.notifications (user_id, type, title, message, link)
    values (dept.lead_id, 'task', 'Missed call: ' || dept.name,
            'Please call back ' || who || '.', '/calls');
  else
    insert into public.notifications (user_id, type, title, message, link)
    select p.id, 'task', 'Missed call: ' || dept.name,
           'No lead is set for ' || dept.name || '. Please call back ' || who || '.', '/admin/calls'
    from public.profiles p
    where p.role = 'admin' and p.approval_status = 'approved';
  end if;

  perform set_config('dgg.system_write', 'off', true);
  return new;
end;
$$;

-- Named so it fires after dgg_guard_call_logs (triggers run in name order)
drop trigger if exists dgg_on_call_missed on public.call_logs;
create trigger dgg_on_call_missed
  before insert or update of status on public.call_logs
  for each row execute function public.dgg_call_missed_callback();

-- ---------------------------------------------------------------------------
-- Access requests: alert Admin; approving adds the person to the department
-- ---------------------------------------------------------------------------
create or replace function public.dgg_call_request_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  dept_name text;
  requester text;
begin
  select name into dept_name from public.call_departments where id = new.department_id;

  perform set_config('dgg.system_write', 'on', true);

  if tg_op = 'INSERT' then
    select coalesce(full_name, 'A staff member') into requester from public.profiles where id = new.user_id;
    insert into public.notifications (user_id, type, title, message, link)
    select p.id, 'system', 'Calls access request',
           requester || ' asked to join ' || dept_name || ' calls.', '/admin/calls#access'
    from public.profiles p
    where p.role = 'admin' and p.approval_status = 'approved';
  elsif new.status is distinct from old.status and new.status in ('approved', 'declined') then
    if new.status = 'approved' then
      insert into public.call_department_members (department_id, user_id, added_by)
      values (new.department_id, new.user_id, auth.uid())
      on conflict do nothing;
    end if;
    insert into public.notifications (user_id, type, title, message, link)
    values (new.user_id, 'system',
            case when new.status = 'approved' then 'Calls access approved' else 'Calls access declined' end,
            case when new.status = 'approved' then 'You can now use Calls for ' || dept_name || '.'
                 else 'Your request to join ' || dept_name || ' calls was declined.' end,
            '/calls');
  end if;

  perform set_config('dgg.system_write', 'off', true);
  return new;
end;
$$;

drop trigger if exists dgg_call_request_events on public.call_access_requests;
create trigger dgg_call_request_events
  after insert or update of status on public.call_access_requests
  for each row execute function public.dgg_call_request_events();

-- Department lead is always a member of their department
create or replace function public.dgg_call_lead_member()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.lead_id is not null then
    insert into public.call_department_members (department_id, user_id, added_by)
    values (new.id, new.lead_id, auth.uid())
    on conflict do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists dgg_call_lead_member on public.call_departments;
create trigger dgg_call_lead_member
  after insert or update of lead_id on public.call_departments
  for each row execute function public.dgg_call_lead_member();

revoke all on function public.dgg_guard_call_logs() from public;
revoke all on function public.dgg_call_missed_callback() from public;
revoke all on function public.dgg_call_request_events() from public;
revoke all on function public.dgg_call_lead_member() from public;

-- Live updates for the call log
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.call_logs;
  end if;
end $$;

commit;
