-- ============================================================================
-- DGG Workspace: Calls alerts for staff
-- Rollback: supabase/rollbacks/20261229050000_calls_alerts.rollback.sql
-- Run AFTER: 20261229040000_calls.sql
--
-- No new tables, no data changes. Adds alerts so staff know when:
--   * Admin adds them to a department line, or makes them its lead
--   * Admin switches Calls on (everyone already added is told)
-- ============================================================================

begin;

-- Staff added to a line (or made lead) -> alert them
create or replace function public.dgg_call_member_alert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  dept public.call_departments%rowtype;
  calls_on boolean;
begin
  -- Approved requests send their own alert
  if coalesce(current_setting('dgg.skip_member_alert', true), '') = 'on' then
    return new;
  end if;
  if exists (select 1 from public.profiles p where p.id = new.user_id and p.role = 'admin') then
    return new;
  end if;

  select * into dept from public.call_departments where id = new.department_id;
  calls_on := public.dgg_calls_on();

  perform set_config('dgg.system_write', 'on', true);
  insert into public.notifications (user_id, type, title, message, link)
  values (
    new.user_id, 'system',
    case when dept.lead_id = new.user_id then 'You are the ' || dept.name || ' calls lead'
         else 'Added to ' || dept.name || ' calls' end,
    case when calls_on then 'Open Calls from your menu to make and log calls.'
         else 'Calls will show in your menu as soon as Admin switches it on.' end
    || case when dept.lead_id = new.user_id then ' Missed calls will come to you as call-back tasks.' else '' end,
    '/calls'
  );
  perform set_config('dgg.system_write', 'off', true);
  return new;
end;
$$;

drop trigger if exists dgg_call_member_alert on public.call_department_members;
create trigger dgg_call_member_alert
  after insert on public.call_department_members
  for each row execute function public.dgg_call_member_alert();

-- Existing member made lead -> tell them they are now lead
create or replace function public.dgg_call_lead_alert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.lead_id is null or new.lead_id is not distinct from old.lead_id then
    return new;
  end if;
  -- Only when they were already a member (new members are alerted by dgg_call_member_alert)
  if not exists (
    select 1 from public.call_department_members m
    where m.department_id = new.id and m.user_id = new.lead_id and m.created_at < now()
  ) then
    return new;
  end if;
  perform set_config('dgg.system_write', 'on', true);
  insert into public.notifications (user_id, type, title, message, link)
  values (new.lead_id, 'system', 'You are the ' || new.name || ' calls lead',
          'Missed calls for ' || new.name || ' will come to you as call-back tasks.', '/calls');
  perform set_config('dgg.system_write', 'off', true);
  return new;
end;
$$;

drop trigger if exists dgg_call_lead_alert on public.call_departments;
create trigger dgg_call_lead_alert
  after update of lead_id on public.call_departments
  for each row execute function public.dgg_call_lead_alert();

-- Calls switched on -> tell everyone who has a line
create or replace function public.dgg_call_switch_alert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.enabled and not old.enabled then
    perform set_config('dgg.system_write', 'on', true);
    insert into public.notifications (user_id, type, title, message, link)
    select distinct m.user_id, 'system', 'Calls is now on',
           'You can now open Calls from your menu.', '/calls'
    from public.call_department_members m
    join public.profiles p on p.id = m.user_id
    where p.role <> 'admin' and p.approval_status = 'approved';
    perform set_config('dgg.system_write', 'off', true);
  end if;
  return new;
end;
$$;

drop trigger if exists dgg_call_switch_alert on public.call_settings;
create trigger dgg_call_switch_alert
  after update of enabled on public.call_settings
  for each row execute function public.dgg_call_switch_alert();

-- Approving a request: skip the extra "added" alert (the approval alert is enough)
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
      perform set_config('dgg.skip_member_alert', 'on', true);
      insert into public.call_department_members (department_id, user_id, added_by)
      values (new.department_id, new.user_id, auth.uid())
      on conflict do nothing;
      perform set_config('dgg.skip_member_alert', 'off', true);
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

revoke all on function public.dgg_call_member_alert() from public;
revoke all on function public.dgg_call_lead_alert() from public;
revoke all on function public.dgg_call_switch_alert() from public;

commit;
