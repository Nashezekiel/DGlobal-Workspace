-- ============================================================================
-- Recurring tasks + due-date / overdue reminders, run once a day by pg_cron.
--
--   * task_templates: Admin sets up a duty (daily / weekly / monthly) and the
--     daily job creates the task automatically and alerts the person.
--   * task_reminders: a log so each reminder goes out once only.
--       - "due tomorrow"  the day before a task is due
--       - "overdue"       the day after it was due (to the person and Admin)
--     Tasks that were already overdue before this goes live are not alerted.
--   * pg_cron runs public.dgg_daily_jobs() at 06:00 Lagos time (05:00 UTC).
-- ============================================================================

create extension if not exists pg_cron;

-- ---------------------------------------------------------------------------
-- Templates
-- ---------------------------------------------------------------------------
create table if not exists public.task_templates (
  id            uuid primary key default gen_random_uuid(),
  title         text not null check (length(trim(title)) between 2 and 200),
  description   text not null default '',
  priority      text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  assigned_to   uuid references public.profiles(id) on delete cascade,
  assigned_role text check (assigned_role in ('worker', 'any')),
  frequency     text not null check (frequency in ('daily', 'weekly', 'monthly')),
  weekday       int  check (weekday between 1 and 7),        -- ISO: 1 = Monday
  month_day     int  check (month_day between 1 and 28),
  due_in_days   int  not null default 0 check (due_in_days between 0 and 60),
  skip_weekends boolean not null default true,              -- daily only
  active        boolean not null default true,
  next_run_on   date not null default public.dgg_today(),
  last_run_on   date,
  created_by    uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint task_templates_target check ((assigned_to is null) <> (assigned_role is null)),
  constraint task_templates_weekly check (frequency <> 'weekly' or weekday is not null),
  constraint task_templates_monthly check (frequency <> 'monthly' or month_day is not null)
);

alter table public.task_templates enable row level security;

create policy task_templates_admin on public.task_templates
  for all to authenticated
  using (public.dgg_is_admin())
  with check (public.dgg_is_admin());

-- Next date this template should run, strictly after `after_day`.
create or replace function public.dgg_template_next_run(t public.task_templates, after_day date)
returns date
language plpgsql
immutable
as $$
declare
  d date := after_day + 1;
  m date;
begin
  if t.frequency = 'daily' then
    while t.skip_weekends and extract(isodow from d) in (6, 7) loop
      d := d + 1;
    end loop;
    return d;
  elsif t.frequency = 'weekly' then
    return d + ((t.weekday - extract(isodow from d)::int + 7) % 7);
  else
    m := date_trunc('month', d)::date + (t.month_day - 1);
    if m < d then
      m := (date_trunc('month', d) + interval '1 month')::date + (t.month_day - 1);
    end if;
    return m;
  end if;
end;
$$;

-- Keep next_run_on sensible when a template is created or its schedule changes.
create or replace function public.dgg_task_template_schedule()
returns trigger
language plpgsql
as $$
begin
  if new.frequency = 'weekly' and new.weekday is null then
    raise exception 'Pick a day of the week for a weekly task.' using errcode = '22023';
  elsif new.frequency = 'monthly' and new.month_day is null then
    raise exception 'Pick a day of the month (1 to 28) for a monthly task.' using errcode = '22023';
  end if;
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
    new.next_run_on := public.dgg_template_next_run(new, public.dgg_today() - 1);
  elsif new.frequency is distinct from old.frequency
     or new.weekday is distinct from old.weekday
     or new.month_day is distinct from old.month_day
     or new.skip_weekends is distinct from old.skip_weekends
     or (new.active and not old.active) then
    new.next_run_on := public.dgg_template_next_run(new, public.dgg_today() - 1);
  end if;
  return new;
end;
$$;

drop trigger if exists dgg_task_template_schedule on public.task_templates;
create trigger dgg_task_template_schedule
  before insert or update on public.task_templates
  for each row execute function public.dgg_task_template_schedule();

-- ---------------------------------------------------------------------------
-- Reminder log (one row per task, per kind)
-- ---------------------------------------------------------------------------
create table if not exists public.task_reminders (
  task_id  uuid not null references public.tasks(id) on delete cascade,
  kind     text not null check (kind in ('due_soon', 'overdue')),
  sent_on  date not null default public.dgg_today(),
  primary key (task_id, kind)
);

alter table public.task_reminders enable row level security;

create policy task_reminders_admin_read on public.task_reminders
  for select to authenticated
  using (public.dgg_is_admin());

-- Tasks created from a template remember where they came from.
alter table public.tasks add column if not exists template_id uuid
  references public.task_templates(id) on delete set null;

-- ---------------------------------------------------------------------------
-- Jobs
-- ---------------------------------------------------------------------------
create or replace function public.dgg_run_recurring()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.task_templates;
  today date := public.dgg_today();
  new_task uuid;
  made int := 0;
begin
  perform set_config('dgg.system_write', 'on', true);
  for t in
    select * from public.task_templates
    where active and next_run_on <= today
    for update skip locked
  loop
    insert into public.tasks (title, description, status, priority, assigned_to, assigned_role, due_date, created_by, template_id)
    values (t.title, coalesce(nullif(t.description, ''), t.title), 'pending', t.priority,
            t.assigned_to, t.assigned_role, today + t.due_in_days, t.created_by, t.id)
    returning id into new_task;

    if t.assigned_to is not null then
      insert into public.notifications (user_id, type, title, message, link, metadata)
      values (t.assigned_to, 'task', 'New task: ' || t.title,
              case when t.due_in_days = 0 then 'Due today.'
                   else 'Due ' || to_char(today + t.due_in_days, 'FMDay DD Mon') || '.' end,
              '/my-tasks', jsonb_build_object('task_id', new_task, 'recurring', true));
    end if;

    update public.task_templates
       set last_run_on = today,
           next_run_on = public.dgg_template_next_run(t, today)
     where id = t.id;
    made := made + 1;
  end loop;
  perform set_config('dgg.system_write', 'off', true);
  return made;
end;
$$;

create or replace function public.dgg_send_due_reminders()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := public.dgg_today();
  sent int := 0;
  n int;
begin
  perform set_config('dgg.system_write', 'on', true);

  -- Due tomorrow
  with picked as (
    insert into public.task_reminders (task_id, kind, sent_on)
    select t.id, 'due_soon', today
    from public.tasks t
    where t.assigned_to is not null
      and t.due_date = today + 1
      and (t.created_at at time zone 'Africa/Lagos')::date < today
      and t.status in ('pending', 'in_progress', 'rejected')
    on conflict do nothing
    returning task_id
  )
  insert into public.notifications (user_id, type, title, message, link, metadata)
  select t.assigned_to, 'deadline', 'Due tomorrow: ' || t.title,
         'This task is due tomorrow. Submit it on time or tell your squad leader if you are stuck.',
         '/my-tasks', jsonb_build_object('task_id', t.id, 'reminder', 'due_soon')
  from picked p join public.tasks t on t.id = p.task_id;
  get diagnostics n = row_count;
  sent := sent + n;

  -- Overdue by one day: the person and Admin
  with picked as (
    insert into public.task_reminders (task_id, kind, sent_on)
    select t.id, 'overdue', today
    from public.tasks t
    where t.assigned_to is not null
      and t.due_date = today - 1
      and t.status in ('pending', 'in_progress', 'rejected')
    on conflict do nothing
    returning task_id
  ), people as (
    select t.id as task_id, t.title, t.assigned_to as user_id, true as is_owner
    from picked p join public.tasks t on t.id = p.task_id
    union all
    select t.id, t.title, a.id, false
    from picked p join public.tasks t on t.id = p.task_id
    cross join (select id from public.profiles where role = 'admin' and approval_status = 'approved') a
  )
  insert into public.notifications (user_id, type, title, message, link, metadata)
  select pe.user_id, 'deadline',
         'Overdue: ' || pe.title,
         case when pe.is_owner then 'This task was due yesterday. Please finish it or update your squad leader today.'
              else coalesce((select full_name from public.profiles where id = t.assigned_to), 'A team member')
                   || ' missed yesterday''s deadline.' end,
         case when pe.is_owner then '/my-tasks' else '/admin/tasks' end,
         jsonb_build_object('task_id', pe.task_id, 'reminder', 'overdue')
  from people pe join public.tasks t on t.id = pe.task_id;
  get diagnostics n = row_count;
  sent := sent + n;

  perform set_config('dgg.system_write', 'off', true);
  return sent;
end;
$$;

create or replace function public.dgg_daily_jobs()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  made int;
  sent int;
begin
  made := public.dgg_run_recurring();
  sent := public.dgg_send_due_reminders();
  return jsonb_build_object('tasks_created', made, 'reminders_sent', sent);
end;
$$;

revoke all on function public.dgg_run_recurring() from public, anon, authenticated;
revoke all on function public.dgg_send_due_reminders() from public, anon, authenticated;
revoke all on function public.dgg_daily_jobs() from public, anon, authenticated;

-- Admin can run the job by hand ("Run now" button); it is safe to run twice.
create or replace function public.dgg_run_daily_jobs_now()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.dgg_is_admin() then
    raise exception 'Only Admin can run this.' using errcode = '42501';
  end if;
  return public.dgg_daily_jobs();
end;
$$;

revoke all on function public.dgg_run_daily_jobs_now() from public, anon;
grant execute on function public.dgg_run_daily_jobs_now() to authenticated;

-- ---------------------------------------------------------------------------
-- Schedule: 05:00 UTC = 06:00 Lagos, every day
-- ---------------------------------------------------------------------------
select cron.schedule('dgg-daily-jobs', '0 5 * * *', $$select public.dgg_daily_jobs();$$);
