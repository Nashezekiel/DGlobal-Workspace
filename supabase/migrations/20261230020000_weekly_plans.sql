-- ============================================================================
-- DGG Workspace: delegated permissions, weekly plans & reports, squad insights
-- Rollback: supabase/rollbacks/20261230020000_weekly_plans.rollback.sql
-- Run AFTER: 20261230000000_org_structure.sql, 20261230010000_approval_chain.sql
--
-- Adds ONE new table and two columns on the new org_positions table.
-- Existing task, profile and submission data are not touched.
--   * The CEO (and Admin) can give Level 2-3 people permissions:
--       approve work · view all reports & insights · give permissions
--     People given "give permissions" can pass on the first two, never to themselves.
--   * The CEO counts as an Approver automatically.
--   * Operational Managers write a weekly plan + report per squad.
--     Level 1-2 (and anyone allowed) read and acknowledge them.
--   * Squad insights: tasks, review queue and overdue work per squad.
-- ============================================================================

begin;

alter table public.org_positions add column if not exists can_view_reports boolean not null default false;
alter table public.org_positions add column if not exists can_delegate boolean not null default false;

alter table public.org_positions drop constraint if exists org_positions_extra_perms_level;
alter table public.org_positions add constraint org_positions_extra_perms_level
  check ((not can_view_reports and not can_delegate) or position in ('ceo', 'managing_director', 'admin_desk', 'ops_manager'));

-- Permissions go away if someone moves below Level 3 (extends the step 1 function)
create or replace function public.dgg_org_position_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    new.updated_at := now();
    if old.position = 'squad_leader'
       and (new.position is distinct from 'squad_leader' or new.squad_id is distinct from old.squad_id) then
      update public.org_squads set leader_id = null
       where leader_id = new.user_id
         and (new.position is distinct from 'squad_leader' or id is distinct from new.squad_id);
    end if;
    if new.position is distinct from 'ops_manager' and old.position = 'ops_manager' then
      update public.org_squads set manager_id = null where manager_id = new.user_id;
    end if;
    if new.position not in ('ceo', 'managing_director', 'admin_desk', 'ops_manager') then
      new.can_approve := false;
      new.can_view_reports := false;
      new.can_delegate := false;
    end if;
    new.staff_number := old.staff_number;
  end if;
  return new;
end;
$$;

-- CEO approves automatically; others need Admin/CEO to switch it on
create or replace function public.dgg_is_approver(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.org_positions o
    join public.profiles p on p.id = o.user_id
    where o.user_id = uid and (o.can_approve or o.position = 'ceo') and p.approval_status = 'approved'
  );
$$;

-- Level 1-2, or given "view reports"
create or replace function public.dgg_is_exec(uid uuid)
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
          and (o.level <= 2 or o.can_view_reports)
      );
$$;

-- Admin, CEO, or given "give permissions"
create or replace function public.dgg_can_delegate(uid uuid)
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
          and (o.position = 'ceo' or o.can_delegate)
      );
$$;

-- What the signed-in person can do (for menus)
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

-- Give or remove a permission (CEO / Admin / delegates)
create or replace function public.dgg_set_permission(p_user uuid, p_perm text, p_on boolean)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  target public.org_positions%rowtype;
  me_admin boolean := public.dgg_is_admin();
  me_ceo boolean := exists (select 1 from public.org_positions o where o.user_id = me and o.position = 'ceo');
  label text;
begin
  if not public.dgg_can_delegate(me) then
    raise exception 'You cannot give permissions.' using errcode = '42501';
  end if;
  if p_perm not in ('approve_work', 'view_reports', 'delegate') then
    raise exception 'Unknown permission.' using errcode = '22023';
  end if;
  if p_user = me then
    raise exception 'You cannot change your own permissions.' using errcode = '42501';
  end if;
  if p_perm = 'delegate' and not (me_admin or me_ceo) then
    raise exception 'Only the CEO or Admin can give this permission.' using errcode = '42501';
  end if;

  select * into target from public.org_positions where user_id = p_user;
  if not found or target.level not in (2, 3) then
    raise exception 'Permissions are only for Level 2 and 3.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_user and p.approval_status = 'approved' and p.role <> 'admin') then
    raise exception 'That person cannot hold permissions.' using errcode = '22023';
  end if;

  -- Alerts below (and the appointment alert trigger) are written by the database itself
  perform set_config('dgg.system_write', 'on', true);

  update public.org_positions
     set can_approve      = case when p_perm = 'approve_work' then p_on else can_approve end,
         can_view_reports = case when p_perm = 'view_reports' then p_on else can_view_reports end,
         can_delegate     = case when p_perm = 'delegate' then p_on else can_delegate end,
         updated_by = me
   where user_id = p_user;

  -- approve_work alerts come from dgg_org_position_alert; tell them about the others here
  if p_on and p_perm <> 'approve_work' then
    label := case p_perm when 'view_reports' then 'view all weekly reports and insights' else 'give permissions to Level 2 and 3' end;
    insert into public.notifications (user_id, type, title, message, link)
    values (p_user, 'system', 'New permission', 'You can now ' || label || '.', '/structure');
  end if;
  perform set_config('dgg.system_write', 'off', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Weekly plans & reports (one per squad per week, written by its manager)
-- ---------------------------------------------------------------------------
create table if not exists public.squad_weekly_reports (
  id               uuid primary key default gen_random_uuid(),
  squad_id         uuid not null references public.org_squads(id) on delete cascade,
  author_id        uuid references public.profiles(id) on delete set null,
  week_start       date not null check (extract(isodow from week_start) = 1),
  plan             text check (plan is null or char_length(plan) <= 4000),
  progress         text check (progress is null or char_length(progress) <= 4000),
  blockers         text check (blockers is null or char_length(blockers) <= 2000),
  squad_meetings   smallint not null default 0 check (squad_meetings between 0 and 50),
  client_meetings  smallint not null default 0 check (client_meetings between 0 and 50),
  screenings       smallint not null default 0 check (screenings between 0 and 500),
  status           text not null default 'draft' check (status in ('draft', 'submitted', 'acknowledged')),
  submitted_at     timestamptz,
  acknowledged_by  uuid references public.profiles(id) on delete set null,
  acknowledged_at  timestamptz,
  ack_note         text check (ack_note is null or char_length(ack_note) <= 1000),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (squad_id, week_start)
);

create index if not exists squad_weekly_reports_week_idx on public.squad_weekly_reports (week_start desc);

alter table public.squad_weekly_reports enable row level security;

create or replace function public.dgg_is_squad_manager(p_squad uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.org_squads s where s.id = p_squad and s.manager_id = auth.uid());
$$;

create policy weekly_reports_select on public.squad_weekly_reports
  for select to authenticated
  using (
    public.dgg_is_exec(auth.uid())
    or author_id = auth.uid()
    or exists (select 1 from public.org_squads s where s.id = squad_id and (s.manager_id = auth.uid() or s.leader_id = auth.uid()))
    or (status <> 'draft' and exists (select 1 from public.org_positions o where o.user_id = auth.uid() and o.squad_id = squad_weekly_reports.squad_id))
  );

create policy weekly_reports_insert on public.squad_weekly_reports
  for insert to authenticated
  with check (
    author_id = auth.uid()
    and (public.dgg_is_admin() or public.dgg_is_squad_manager(squad_id))
    and status in ('draft', 'submitted')
    and acknowledged_by is null and acknowledged_at is null and ack_note is null
  );

create policy weekly_reports_update on public.squad_weekly_reports
  for update to authenticated
  using (public.dgg_is_exec(auth.uid()) or public.dgg_is_squad_manager(squad_id))
  with check (public.dgg_is_exec(auth.uid()) or public.dgg_is_squad_manager(squad_id));

create policy weekly_reports_delete on public.squad_weekly_reports
  for delete to authenticated
  using (public.dgg_is_admin() or (author_id = auth.uid() and status = 'draft'));

create or replace function public.dgg_guard_weekly_reports()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  is_mgr boolean;
  content_changed boolean;
  ack_changed boolean;
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.submitted_at := case when new.status = 'submitted' then now() else null end;
    return new;
  end if;
  is_mgr := public.dgg_is_squad_manager(old.squad_id);
  if public.dgg_is_admin() then
    if new.status = 'submitted' and old.status = 'draft' then new.submitted_at := now(); end if;
    if new.status = 'acknowledged' and old.status <> 'acknowledged' then
      new.acknowledged_by := auth.uid(); new.acknowledged_at := now();
    end if;
    return new;
  end if;

  content_changed := new.plan is distinct from old.plan or new.progress is distinct from old.progress
    or new.blockers is distinct from old.blockers or new.squad_meetings is distinct from old.squad_meetings
    or new.client_meetings is distinct from old.client_meetings or new.screenings is distinct from old.screenings
    or new.squad_id is distinct from old.squad_id or new.week_start is distinct from old.week_start
    or new.author_id is distinct from old.author_id or new.created_at is distinct from old.created_at;
  ack_changed := new.acknowledged_by is distinct from old.acknowledged_by
    or new.acknowledged_at is distinct from old.acknowledged_at or new.ack_note is distinct from old.ack_note;

  -- Acknowledging (Level 1-2 or allowed, but not on their own squad's report)
  if new.status = 'acknowledged' and old.status = 'submitted' and not content_changed and not is_mgr
     and public.dgg_is_exec(auth.uid()) then
    new.acknowledged_by := auth.uid();
    new.acknowledged_at := now();
    return new;
  end if;

  -- The squad's manager edits and submits their own plan until it is acknowledged
  if is_mgr and old.status <> 'acknowledged' and not ack_changed
     and new.status in ('draft', 'submitted')
     and new.squad_id = old.squad_id and new.week_start = old.week_start
     and new.author_id is not distinct from old.author_id then
    if new.status = 'submitted' and old.status = 'draft' then new.submitted_at := now(); end if;
    if new.status = 'draft' and old.status = 'submitted' then
      raise exception 'A submitted report cannot go back to draft.' using errcode = '42501';
    end if;
    return new;
  end if;

  raise exception 'You cannot change this report.' using errcode = '42501';
end;
$$;

drop trigger if exists dgg_guard_weekly_reports on public.squad_weekly_reports;
create trigger dgg_guard_weekly_reports
  before insert or update on public.squad_weekly_reports
  for each row execute function public.dgg_guard_weekly_reports();

create or replace function public.dgg_on_weekly_report()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  squad_name text;
  week text;
begin
  select name into squad_name from public.org_squads where id = new.squad_id;
  week := to_char(new.week_start, 'DD Mon');
  perform set_config('dgg.system_write', 'on', true);

  if new.status = 'submitted' and (tg_op = 'INSERT' or old.status = 'draft') then
    insert into public.notifications (user_id, type, title, message, link)
    select p.id, 'system', 'Weekly report: ' || squad_name,
           'The week of ' || week || ' plan and report is in.',
           case when p.role = 'admin' then '/admin/plans' else '/plans' end
    from public.profiles p
    where p.approval_status = 'approved'
      and p.id is distinct from new.author_id
      and public.dgg_is_exec(p.id);
  elsif tg_op = 'UPDATE' and new.status = 'acknowledged' and old.status = 'submitted' and new.author_id is not null then
    insert into public.notifications (user_id, type, title, message, link)
    values (new.author_id, 'system', 'Report acknowledged',
            squad_name || ' report for the week of ' || week || ' was acknowledged.' || coalesce(' Note: ' || new.ack_note, ''),
            '/plans');
  end if;

  perform set_config('dgg.system_write', 'off', true);
  return new;
end;
$$;

drop trigger if exists dgg_on_weekly_report on public.squad_weekly_reports;
create trigger dgg_on_weekly_report
  after insert or update of status on public.squad_weekly_reports
  for each row execute function public.dgg_on_weekly_report();

-- ---------------------------------------------------------------------------
-- Insights: per-squad numbers (executives: all squads; managers/leaders: their own)
-- ---------------------------------------------------------------------------
create or replace function public.dgg_squad_stats()
returns table (
  squad_id uuid, members integer, open_tasks integer, in_review integer,
  completed_30d integer, overdue integer, report_status text
)
language sql
stable
security definer
set search_path = public
as $$
  with visible as (
    select s.* from public.org_squads s
    where public.dgg_is_exec(auth.uid()) or s.manager_id = auth.uid() or s.leader_id = auth.uid()
  ),
  people as (
    select v.id as squad_id, o.user_id from visible v join public.org_positions o on o.squad_id = v.id
    union
    select v.id, v.leader_id from visible v where v.leader_id is not null
  ),
  today as (select (now() at time zone 'Africa/Lagos')::date as d)
  select v.id,
         (select count(distinct p.user_id) from people p where p.squad_id = v.id)::int,
         (select count(*) from public.tasks t join people p on p.user_id = t.assigned_to and p.squad_id = v.id
           where t.status in ('pending', 'in_progress', 'rejected'))::int,
         (select count(*) from public.tasks t join people p on p.user_id = t.assigned_to and p.squad_id = v.id
           where t.status = 'under_review')::int,
         (select count(*) from public.tasks t join people p on p.user_id = t.assigned_to and p.squad_id = v.id
           where t.status in ('completed', 'achieved') and t.updated_at > now() - interval '30 days')::int,
         (select count(*) from public.tasks t join people p on p.user_id = t.assigned_to and p.squad_id = v.id, today
           where t.due_date < today.d and t.status not in ('completed', 'achieved'))::int,
         (select r.status from public.squad_weekly_reports r
           where r.squad_id = v.id and r.week_start = date_trunc('week', (select d from today))::date)
  from visible v
  order by v.number;
$$;

create or replace function public.dgg_squad_people(p_squad uuid)
returns table (
  user_id uuid, name text, squad_position text, open_tasks integer, in_review integer,
  completed_30d integer, overdue integer
)
language sql
stable
security definer
set search_path = public
as $$
  with allowed as (
    select 1 from public.org_squads s
    where s.id = p_squad
      and (public.dgg_is_exec(auth.uid()) or s.manager_id = auth.uid() or s.leader_id = auth.uid())
  ),
  people as (
    select o.user_id from public.org_positions o where o.squad_id = p_squad
    union
    select s.leader_id from public.org_squads s where s.id = p_squad and s.leader_id is not null
  ),
  today as (select (now() at time zone 'Africa/Lagos')::date as d)
  select pe.user_id,
         coalesce(pr.full_name, 'Staff member'),
         coalesce(o.position, 'member'),
         (select count(*) from public.tasks t where t.assigned_to = pe.user_id and t.status in ('pending', 'in_progress', 'rejected'))::int,
         (select count(*) from public.tasks t where t.assigned_to = pe.user_id and t.status = 'under_review')::int,
         (select count(*) from public.tasks t where t.assigned_to = pe.user_id and t.status in ('completed', 'achieved') and t.updated_at > now() - interval '30 days')::int,
         (select count(*) from public.tasks t, today where t.assigned_to = pe.user_id and t.due_date < today.d and t.status not in ('completed', 'achieved'))::int
  from people pe
  join public.profiles pr on pr.id = pe.user_id and pr.role <> 'admin'
  left join public.org_positions o on o.user_id = pe.user_id
  where exists (select 1 from allowed)
  order by 2;
$$;

revoke all on function public.dgg_is_exec(uuid) from public, anon;
revoke all on function public.dgg_can_delegate(uuid) from public, anon;
revoke all on function public.dgg_my_access() from public, anon;
revoke all on function public.dgg_set_permission(uuid, text, boolean) from public, anon;
revoke all on function public.dgg_is_squad_manager(uuid) from public, anon;
revoke all on function public.dgg_guard_weekly_reports() from public, anon;
revoke all on function public.dgg_on_weekly_report() from public, anon;
revoke all on function public.dgg_squad_stats() from public, anon;
revoke all on function public.dgg_squad_people(uuid) from public, anon;

grant execute on function public.dgg_is_exec(uuid) to authenticated;
grant execute on function public.dgg_can_delegate(uuid) to authenticated;
grant execute on function public.dgg_my_access() to authenticated;
grant execute on function public.dgg_set_permission(uuid, text, boolean) to authenticated;
grant execute on function public.dgg_is_squad_manager(uuid) to authenticated;
grant execute on function public.dgg_squad_stats() to authenticated;
grant execute on function public.dgg_squad_people(uuid) to authenticated;

commit;
