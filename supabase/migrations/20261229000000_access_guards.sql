-- ============================================================================
-- DGG Workspace: server-side access guards
-- Status: PROPOSED. Do NOT run on production until approved.
-- Rollback: supabase/rollbacks/20261229000000_access_guards.rollback.sql
--
-- What this does
--   The app writes to the database straight from the browser, so the browser
--   cannot be trusted. These BEFORE triggers enforce the rules in the database
--   itself, so they work no matter what the current RLS policies are:
--     * staff cannot change their own role, approval status or email
--     * staff can only move their own tasks along the allowed board steps
--       (they can never mark a task completed/rejected or edit its details)
--     * staff cannot create/delete tasks or approve/reject submissions
--     * staff notifications can only go to Admin or themselves, with an
--       in-app link (no outside links)
--     * messages, bug reports and submissions are always stamped with the
--       real sender
--   Admin, the service role and the SQL editor (auth.uid() is null) are not
--   affected.
--
-- Written against the live policies exported on 2026-12-29. These triggers
-- close gaps the policies leave open: staff could UPDATE any task column and
-- DELETE their own tasks (tasks_*_admin_or_assigned_worker), and could set
-- the status of their own bug reports (bug_reports_update_owner_or_admin).
--
-- What this does NOT change
--   * No tables or columns are added or removed. No data is touched.
--   * Read access (who can SELECT what) still depends on RLS. Review the
--     output of supabase/inspect_policies.sql before tightening reads.
-- ============================================================================

begin;

-- Helper: is the current user an active admin?
create or replace function public.dgg_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
      and coalesce(p.approval_status, 'approved') not in ('pending', 'rejected')
  );
$$;

revoke all on function public.dgg_is_admin() from public;
grant execute on function public.dgg_is_admin() to authenticated, service_role;

-- Helper: true when the change comes from a trusted context (admin, service role, SQL editor)
create or replace function public.dgg_is_trusted()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is null or public.dgg_is_admin();
$$;

revoke all on function public.dgg_is_trusted() from public;
grant execute on function public.dgg_is_trusted() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create or replace function public.dgg_guard_profiles()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.dgg_is_trusted() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.id is distinct from auth.uid() then
      raise exception 'You can only create your own profile.' using errcode = '42501';
    end if;
    new.role := 'worker';
    new.approval_status := 'pending';
    return new;
  end if;

  -- UPDATE
  if old.id is distinct from auth.uid() then
    raise exception 'You can only edit your own profile.' using errcode = '42501';
  end if;
  if new.id is distinct from old.id
     or new.role is distinct from old.role
     or new.approval_status is distinct from old.approval_status
     or new.email is distinct from old.email then
    raise exception 'Role, approval and email can only be changed by Admin.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists dgg_guard_profiles on public.profiles;
create trigger dgg_guard_profiles
  before insert or update on public.profiles
  for each row execute function public.dgg_guard_profiles();

-- ---------------------------------------------------------------------------
-- tasks
-- ---------------------------------------------------------------------------
create or replace function public.dgg_guard_tasks()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.dgg_is_trusted() then
    return coalesce(new, old);
  end if;

  if tg_op in ('INSERT', 'DELETE') then
    raise exception 'Only Admin can create or delete tasks.' using errcode = '42501';
  end if;

  -- UPDATE by staff: must be their task (or a task for all staff)
  if not (old.assigned_to = auth.uid() or (old.assigned_to is null and old.assigned_role = 'worker')) then
    raise exception 'This task is not assigned to you.' using errcode = '42501';
  end if;

  -- Staff may only change the status (and updated_at)
  if new.title        is distinct from old.title
     or new.description  is distinct from old.description
     or new.priority     is distinct from old.priority
     or new.assigned_to  is distinct from old.assigned_to
     or new.assigned_role is distinct from old.assigned_role
     or new.due_date     is distinct from old.due_date
     or new.admin_feedback is distinct from old.admin_feedback
     or new.created_by   is distinct from old.created_by
     or new.created_at   is distinct from old.created_at then
    raise exception 'Only Admin can edit task details.' using errcode = '42501';
  end if;

  -- Allowed board moves for staff (mirrors ALLOWED_TRANSITIONS in my-tasks)
  if new.status is distinct from old.status and not (
       (old.status = 'pending'     and new.status = 'in_progress')
    or (old.status = 'in_progress' and new.status in ('pending', 'under_review'))
    or (old.status = 'rejected'    and new.status = 'in_progress')
    or (old.status = 'completed'   and new.status = 'achieved')
  ) then
    raise exception 'That status change is not allowed.' using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists dgg_guard_tasks on public.tasks;
create trigger dgg_guard_tasks
  before insert or update or delete on public.tasks
  for each row execute function public.dgg_guard_tasks();

-- ---------------------------------------------------------------------------
-- submissions
-- ---------------------------------------------------------------------------
create or replace function public.dgg_guard_submissions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.dgg_is_trusted() then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    new.worker_id := auth.uid();
    new.status := 'pending_review';
    new.reviewed_at := null;
    new.reviewed_by := null;
    new.feedback := null;
    new.admin_feedback := null;
    return new;
  end if;

  raise exception 'Only Admin can review or remove submissions.' using errcode = '42501';
end;
$$;

drop trigger if exists dgg_guard_submissions on public.submissions;
create trigger dgg_guard_submissions
  before insert or update or delete on public.submissions
  for each row execute function public.dgg_guard_submissions();

-- ---------------------------------------------------------------------------
-- notifications
-- ---------------------------------------------------------------------------
create or replace function public.dgg_guard_notifications()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.dgg_is_trusted() then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    if new.user_id is distinct from auth.uid()
       and not exists (select 1 from public.profiles p where p.id = new.user_id and p.role = 'admin') then
      raise exception 'Staff can only notify Admin.' using errcode = '42501';
    end if;
    if new.link is not null and (left(new.link, 1) <> '/' or left(new.link, 2) = '//') then
      raise exception 'Notification links must be inside the workspace.' using errcode = '42501';
    end if;
    return new;
  end if;

  if old.user_id is distinct from auth.uid() then
    raise exception 'You can only manage your own notifications.' using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id
       or new.title is distinct from old.title
       or new.message is distinct from old.message
       or new.link is distinct from old.link
       or new.type is distinct from old.type then
      raise exception 'You can only mark notifications as read.' using errcode = '42501';
    end if;
    return new;
  end if;

  return old; -- DELETE of own notification
end;
$$;

drop trigger if exists dgg_guard_notifications on public.notifications;
create trigger dgg_guard_notifications
  before insert or update or delete on public.notifications
  for each row execute function public.dgg_guard_notifications();

-- ---------------------------------------------------------------------------
-- messages and rooms
-- ---------------------------------------------------------------------------
create or replace function public.dgg_guard_messages()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.dgg_is_trusted() then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    new.sender_id := auth.uid();
    return new;
  end if;

  if old.sender_id is distinct from auth.uid() then
    raise exception 'You can only change your own messages.' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  if new.sender_id is distinct from old.sender_id or new.room_id is distinct from old.room_id then
    raise exception 'Messages cannot be moved or re-assigned.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists dgg_guard_messages on public.messages;
create trigger dgg_guard_messages
  before insert or update or delete on public.messages
  for each row execute function public.dgg_guard_messages();

create or replace function public.dgg_guard_rooms()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.dgg_is_trusted() then
    return coalesce(new, old);
  end if;
  raise exception 'Only Admin can manage chat rooms.' using errcode = '42501';
end;
$$;

drop trigger if exists dgg_guard_rooms on public.rooms;
create trigger dgg_guard_rooms
  before insert or update or delete on public.rooms
  for each row execute function public.dgg_guard_rooms();

-- ---------------------------------------------------------------------------
-- bug_reports
-- ---------------------------------------------------------------------------
create or replace function public.dgg_guard_bug_reports()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.dgg_is_trusted() then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    new.reported_by := auth.uid();
    new.status := 'open';
    new.resolved_at := null;
    new.resolved_by := null;
    return new;
  end if;

  -- Staff may withdraw (delete) their own report, but not change its status.
  if tg_op = 'DELETE' and old.reported_by = auth.uid() then
    return old;
  end if;

  raise exception 'Only Admin can update bug reports.' using errcode = '42501';
end;
$$;

drop trigger if exists dgg_guard_bug_reports on public.bug_reports;
create trigger dgg_guard_bug_reports
  before insert or update or delete on public.bug_reports
  for each row execute function public.dgg_guard_bug_reports();

commit;
