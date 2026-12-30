-- ============================================================================
-- DGG Workspace: approval chain (Member -> Squad Leader -> Operational Manager -> Admin)
-- Rollback: supabase/rollbacks/20261230010000_approval_chain.rollback.sql
-- Run AFTER: 20261229000000_access_guards.sql, 20261229040000_calls.sql,
--            20261230000000_org_structure.sql
--
-- Adds TWO new tables and some functions. Existing tables, policies and data
-- are not changed.
--   * task_review_stage : where each submitted task is in the chain
--   * task_reviews      : the trail of who checked it and what they decided
-- How it works:
--   * When staff submit work, it goes to their Squad Leader, then their squad's
--     Operational Manager, then Admin (steps with nobody set are skipped).
--   * Leaders and managers can pass work up or send it back with feedback.
--   * Admin, and people Admin has made Approvers (Level 1-3), give final approval.
--   * Nobody can check their own work.
--   * Work submitted before this goes straight to Admin, as today.
-- ============================================================================

begin;

create table if not exists public.task_review_stage (
  task_id      uuid primary key references public.tasks(id) on delete cascade,
  stage        text not null check (stage in ('squad_leader', 'manager', 'admin')),
  submitter_id uuid references public.profiles(id) on delete set null,
  squad_id     uuid references public.org_squads(id) on delete set null,
  updated_at   timestamptz not null default now()
);

create table if not exists public.task_reviews (
  id            uuid primary key default gen_random_uuid(),
  task_id       uuid not null references public.tasks(id) on delete cascade,
  submission_id uuid references public.submissions(id) on delete set null,
  reviewer_id   uuid references public.profiles(id) on delete set null,
  stage         text not null check (stage in ('squad_leader', 'manager', 'admin')),
  decision      text not null check (decision in ('passed', 'returned', 'approved')),
  note          text check (note is null or char_length(note) <= 2000),
  created_at    timestamptz not null default now()
);

create index if not exists task_reviews_task_idx on public.task_reviews (task_id, created_at desc);
create index if not exists task_reviews_reviewer_idx on public.task_reviews (reviewer_id, created_at desc);

alter table public.task_review_stage enable row level security;
alter table public.task_reviews enable row level security;

-- Reads only; all writes go through the functions below
create policy task_review_stage_select on public.task_review_stage
  for select to authenticated
  using (public.dgg_is_admin() or submitter_id = auth.uid());

create policy task_reviews_select on public.task_reviews
  for select to authenticated
  using (
    public.dgg_is_admin()
    or reviewer_id = auth.uid()
    or exists (select 1 from public.tasks t where t.id = task_id and t.assigned_to = auth.uid())
  );

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.dgg_word_count(t text)
returns integer
language sql
immutable
as $$
  select coalesce(array_length(regexp_split_to_array(btrim(coalesce(t, '')), '\s+'), 1), 0)
         - case when btrim(coalesce(t, '')) = '' then 1 else 0 end;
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

-- First (or next) stage for a piece of work, skipping steps with nobody set
-- or where the reviewer would be the submitter.
create or replace function public.dgg_next_stage(p_from text, p_squad uuid, p_submitter uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  sq public.org_squads%rowtype;
begin
  select * into sq from public.org_squads where id = p_squad;
  if p_from is null and sq.leader_id is not null and sq.leader_id <> p_submitter then
    return 'squad_leader';
  end if;
  if (p_from is null or p_from = 'squad_leader') and sq.manager_id is not null and sq.manager_id <> p_submitter then
    return 'manager';
  end if;
  return 'admin';
end;
$$;

-- What the signed-in person may do with a task under review:
-- 'admin' | 'approver' | 'manager' | 'leader' | null
create or replace function public.dgg_review_role(p_task uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  t public.tasks%rowtype;
  st public.task_review_stage%rowtype;
  sq public.org_squads%rowtype;
  submitter uuid;
  stage text;
begin
  select * into t from public.tasks where id = p_task;
  if not found or t.status <> 'under_review' then
    return null;
  end if;
  select * into st from public.task_review_stage where task_id = p_task;
  stage := coalesce(st.stage, 'admin');
  submitter := coalesce(st.submitter_id, t.assigned_to);

  if public.dgg_is_admin() then
    return 'admin';
  end if;
  if me is null or me = submitter
     or not exists (select 1 from public.profiles p where p.id = me and p.approval_status = 'approved') then
    return null;
  end if;
  if public.dgg_is_approver(me) then
    return 'approver';
  end if;
  if st.squad_id is not null then
    select * into sq from public.org_squads where id = st.squad_id;
    if stage in ('squad_leader', 'manager') and sq.manager_id = me then
      return 'manager';
    end if;
    if stage = 'squad_leader' and sq.leader_id = me then
      return 'leader';
    end if;
  end if;
  return null;
end;
$$;

-- Does the signed-in person have any reviewing job? (for showing the menu)
create or replace function public.dgg_is_reviewer()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.dgg_is_admin()
      or public.dgg_is_approver(auth.uid())
      or exists (select 1 from public.org_squads s where s.leader_id = auth.uid() or s.manager_id = auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- Submitting work puts it at the first stage and tells that reviewer
-- ---------------------------------------------------------------------------
create or replace function public.dgg_on_submission()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  squad uuid;
  first_stage text;
  reviewer uuid;
  task_title text;
  who text;
begin
  select o.squad_id into squad from public.org_positions o where o.user_id = new.worker_id;
  first_stage := public.dgg_next_stage(null, squad, new.worker_id);

  insert into public.task_review_stage (task_id, stage, submitter_id, squad_id, updated_at)
  values (new.task_id, first_stage, new.worker_id, squad, now())
  on conflict (task_id) do update
    set stage = excluded.stage, submitter_id = excluded.submitter_id,
        squad_id = excluded.squad_id, updated_at = now();

  if first_stage in ('squad_leader', 'manager') then
    select case when first_stage = 'squad_leader' then s.leader_id else s.manager_id end
      into reviewer from public.org_squads s where s.id = squad;
    select title into task_title from public.tasks where id = new.task_id;
    select coalesce(full_name, 'A squad member') into who from public.profiles where id = new.worker_id;
    perform set_config('dgg.system_write', 'on', true);
    insert into public.notifications (user_id, type, title, message, link)
    values (reviewer, 'submission', 'Work to check',
            who || ' submitted "' || left(coalesce(task_title, 'a task'), 120) || '". Please check it and pass it up or send it back.',
            '/reviews');
    perform set_config('dgg.system_write', 'off', true);
  end if;
  return new;
end;
$$;

drop trigger if exists dgg_on_submission on public.submissions;
create trigger dgg_on_submission
  after insert on public.submissions
  for each row execute function public.dgg_on_submission();

-- ---------------------------------------------------------------------------
-- Admin approving or rejecting from the Review Queue page: record it in the trail
-- ---------------------------------------------------------------------------
create or replace function public.dgg_on_task_review_exit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  st text;
  sub uuid;
begin
  if old.status = 'under_review' and new.status is distinct from 'under_review' then
    if new.status in ('completed', 'rejected')
       and coalesce(current_setting('dgg.review_rpc', true), '') <> 'on'
       and auth.uid() is not null then
      select stage into st from public.task_review_stage where task_id = new.id;
      select id into sub from public.submissions where task_id = new.id order by submitted_at desc limit 1;
      insert into public.task_reviews (task_id, submission_id, reviewer_id, stage, decision, note)
      values (new.id, sub, auth.uid(), coalesce(st, 'admin'),
              case when new.status = 'completed' then 'approved' else 'returned' end,
              new.admin_feedback);
    end if;
    delete from public.task_review_stage where task_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists dgg_on_task_review_exit on public.tasks;
create trigger dgg_on_task_review_exit
  after update of status on public.tasks
  for each row execute function public.dgg_on_task_review_exit();

-- ---------------------------------------------------------------------------
-- Review queue for the signed-in person
-- ---------------------------------------------------------------------------
create or replace function public.dgg_review_queue()
returns table (
  task_id uuid, title text, description text, priority text, due_date date,
  worker_id uuid, worker_name text, stage text, my_role text,
  submission_id uuid, content text, submitted_at timestamptz, squad_name text
)
language sql
stable
security definer
set search_path = public
as $$
  select t.id, t.title, t.description, t.priority, t.due_date,
         coalesce(st.submitter_id, t.assigned_to),
         (select p.full_name from public.profiles p where p.id = coalesce(st.submitter_id, t.assigned_to)),
         coalesce(st.stage, 'admin'),
         public.dgg_review_role(t.id),
         s.id, s.content, s.submitted_at,
         (select q.name from public.org_squads q where q.id = st.squad_id)
  from public.tasks t
  left join public.task_review_stage st on st.task_id = t.id
  left join lateral (
    select x.id, x.content, x.submitted_at from public.submissions x
    where x.task_id = t.id order by x.submitted_at desc limit 1
  ) s on true
  where t.status = 'under_review'
    and public.dgg_review_role(t.id) is not null
  order by s.submitted_at asc nulls last;
$$;

-- ---------------------------------------------------------------------------
-- Pass up / send back / approve
-- ---------------------------------------------------------------------------
create or replace function public.dgg_review_task(p_task uuid, p_action text, p_note text default null)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  role text;
  t public.tasks%rowtype;
  st public.task_review_stage%rowtype;
  cur_stage text;
  next_stage text;
  sub uuid;
  submitter uuid;
  reviewer uuid;
  note text := nullif(btrim(coalesce(p_note, '')), '');
  my_label text;
begin
  role := public.dgg_review_role(p_task);
  if role is null then
    raise exception 'You cannot review this task.' using errcode = '42501';
  end if;
  if p_action not in ('pass', 'return', 'approve') then
    raise exception 'Unknown action.' using errcode = '22023';
  end if;

  select * into t from public.tasks where id = p_task for update;
  select * into st from public.task_review_stage where task_id = p_task;
  cur_stage := coalesce(st.stage, 'admin');
  submitter := coalesce(st.submitter_id, t.assigned_to);
  select id into sub from public.submissions where task_id = p_task order by submitted_at desc limit 1;
  my_label := case role when 'leader' then 'Squad Leader' when 'manager' then 'Operational Manager'
                        when 'approver' then 'Approver' else 'Admin' end;

  if p_action = 'approve' and role not in ('admin', 'approver') then
    raise exception 'Only Admin or an Approver can give final approval.' using errcode = '42501';
  end if;
  if p_action = 'approve' and public.dgg_word_count(note) < 5 then
    raise exception 'Please write an approval note of at least 5 words.' using errcode = '22023';
  end if;
  if p_action = 'return' and note is null then
    raise exception 'Please say what needs fixing.' using errcode = '22023';
  end if;
  if p_action = 'pass' and role not in ('leader', 'manager') then
    raise exception 'Use Approve or Send back.' using errcode = '22023';
  end if;

  perform set_config('dgg.system_write', 'on', true);
  perform set_config('dgg.review_rpc', 'on', true);

  insert into public.task_reviews (task_id, submission_id, reviewer_id, stage, decision, note)
  values (p_task, sub, me,
          case role when 'leader' then 'squad_leader' when 'manager' then 'manager' else 'admin' end,
          case p_action when 'pass' then 'passed' when 'return' then 'returned' else 'approved' end,
          note);

  if p_action = 'pass' then
    next_stage := public.dgg_next_stage(case role when 'leader' then 'squad_leader' else 'manager' end, st.squad_id, submitter);
    update public.task_review_stage set stage = next_stage, updated_at = now() where task_id = p_task;
    if not found then
      insert into public.task_review_stage (task_id, stage, submitter_id, squad_id) values (p_task, next_stage, submitter, st.squad_id);
    end if;

    if next_stage = 'manager' then
      select manager_id into reviewer from public.org_squads where id = st.squad_id;
      insert into public.notifications (user_id, type, title, message, link)
      values (reviewer, 'submission', 'Work to check',
              '"' || left(t.title, 120) || '" was checked by the Squad Leader and needs your review.', '/reviews');
    else
      insert into public.notifications (user_id, type, title, message, link)
      select p.id, 'submission', 'Ready for final approval',
             '"' || left(t.title, 120) || '" was checked by the ' || my_label || '.',
             case when p.role = 'admin' then '/admin/tasks/review' else '/reviews' end
      from public.profiles p
      where p.approval_status = 'approved'
        and p.id <> coalesce(submitter, '00000000-0000-0000-0000-000000000000'::uuid)
        and (p.role = 'admin' or public.dgg_is_approver(p.id));
    end if;

    if submitter is not null then
      insert into public.notifications (user_id, type, title, message, link)
      values (submitter, 'task', 'Your work moved up',
              'Your ' || my_label || ' checked "' || left(t.title, 120) || '" and passed it on.'
              || coalesce(' Note: ' || note, ''), '/my-tasks');
    end if;

  else
    update public.tasks
       set status = case when p_action = 'approve' then 'completed' else 'rejected' end,
           admin_feedback = note,
           updated_at = now()
     where id = p_task;
    if sub is not null then
      update public.submissions
         set status = case when p_action = 'approve' then 'approved' else 'rejected' end,
             feedback = note, admin_feedback = note, reviewed_at = now(), reviewed_by = me
       where id = sub;
    end if;
    delete from public.task_review_stage where task_id = p_task;
    if submitter is not null then
      insert into public.notifications (user_id, type, title, message, link)
      values (submitter, 'task',
              case when p_action = 'approve' then 'Submission Approved ✅' else 'Sent back to you' end,
              case when p_action = 'approve'
                   then 'Your work on "' || left(t.title, 120) || '" was approved by the ' || my_label || '. Note: ' || note
                   else 'Your ' || my_label || ' sent "' || left(t.title, 120) || '" back. Feedback: ' || note end,
              '/my-tasks');
    end if;
  end if;

  perform set_config('dgg.review_rpc', 'off', true);
  perform set_config('dgg.system_write', 'off', true);
  return p_action;
end;
$$;

-- Trail for one task (admin, the worker, or anyone who can review it)
create or replace function public.dgg_review_trail(p_task uuid)
returns table (stage text, decision text, note text, created_at timestamptz, reviewer_name text)
language sql
stable
security definer
set search_path = public
as $$
  select r.stage, r.decision, r.note, r.created_at,
         case when p.role = 'admin' then 'Admin' else coalesce(p.full_name, 'Staff member') end
  from public.task_reviews r
  left join public.profiles p on p.id = r.reviewer_id
  where r.task_id = p_task
    and (public.dgg_is_admin()
         or public.dgg_review_role(p_task) is not null
         or exists (select 1 from public.tasks t where t.id = p_task and t.assigned_to = auth.uid())
         or r.reviewer_id = auth.uid())
  order by r.created_at;
$$;

revoke all on function public.dgg_is_approver(uuid) from public;
revoke all on function public.dgg_next_stage(text, uuid, uuid) from public;
revoke all on function public.dgg_review_role(uuid) from public;
revoke all on function public.dgg_is_reviewer() from public;
revoke all on function public.dgg_on_submission() from public;
revoke all on function public.dgg_on_task_review_exit() from public;
revoke all on function public.dgg_review_queue() from public;
revoke all on function public.dgg_review_task(uuid, text, text) from public;
revoke all on function public.dgg_review_trail(uuid) from public;

revoke all on function public.dgg_review_queue() from anon;
revoke all on function public.dgg_review_task(uuid, text, text) from anon;
revoke all on function public.dgg_review_trail(uuid) from anon;
revoke all on function public.dgg_review_role(uuid) from anon;
revoke all on function public.dgg_is_reviewer() from anon;

grant execute on function public.dgg_is_reviewer() to authenticated;
grant execute on function public.dgg_review_queue() to authenticated;
grant execute on function public.dgg_review_task(uuid, text, text) to authenticated;
grant execute on function public.dgg_review_trail(uuid) to authenticated;
grant execute on function public.dgg_review_role(uuid) to authenticated;
grant execute on function public.dgg_is_approver(uuid) to authenticated;
grant execute on function public.dgg_next_stage(text, uuid, uuid) to authenticated;

commit;
