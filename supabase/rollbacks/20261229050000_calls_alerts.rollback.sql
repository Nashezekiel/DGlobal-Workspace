-- ============================================================================
-- Rollback for 20261229050000_calls_alerts.sql
-- Removes the staff alerts and restores the original request trigger function.
-- ============================================================================

begin;

drop trigger if exists dgg_call_member_alert on public.call_department_members;
drop trigger if exists dgg_call_lead_alert on public.call_departments;
drop trigger if exists dgg_call_switch_alert on public.call_settings;
drop function if exists public.dgg_call_member_alert();
drop function if exists public.dgg_call_lead_alert();
drop function if exists public.dgg_call_switch_alert();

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

commit;
