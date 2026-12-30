-- ============================================================================
-- Rollback for 20261230020000_weekly_plans.sql
-- Removes weekly reports, delegated permissions and insights, and restores the
-- step 1 and step 2 versions of dgg_org_position_sync and dgg_is_approver.
-- ============================================================================

begin;

drop table if exists public.squad_weekly_reports cascade;

drop function if exists public.dgg_squad_people(uuid);
drop function if exists public.dgg_squad_stats();
drop function if exists public.dgg_on_weekly_report();
drop function if exists public.dgg_guard_weekly_reports();
drop function if exists public.dgg_is_squad_manager(uuid);
drop function if exists public.dgg_set_permission(uuid, text, boolean);
drop function if exists public.dgg_my_access();
drop function if exists public.dgg_can_delegate(uuid);
drop function if exists public.dgg_is_exec(uuid);

alter table public.org_positions drop constraint if exists org_positions_extra_perms_level;
alter table public.org_positions drop column if exists can_view_reports;
alter table public.org_positions drop column if exists can_delegate;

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
    -- Approver permission goes away if they move below Level 3
    if new.position not in ('ceo', 'managing_director', 'admin_desk', 'ops_manager') then
      new.can_approve := false;
    end if;
    -- Staff numbers never change
    new.staff_number := old.staff_number;
  end if;
  return new;
end;
$$;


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
    where o.user_id = uid and o.can_approve and p.approval_status = 'approved'
  );
$$;


commit;
