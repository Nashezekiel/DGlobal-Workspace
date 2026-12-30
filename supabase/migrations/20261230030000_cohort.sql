-- ============================================================================
-- DGG Workspace: Cohort Leadership (attendance, welfare, members' voice,
-- monthly elections) and announcements
-- Rollback: supabase/rollbacks/20261230030000_cohort.rollback.sql
-- Run AFTER: 20261230020000_weekly_plans.sql
--
-- Adds NEW tables only. Existing tables and data are not touched.
--   attendance, welfare_checkins, voice_posts, voice_votes,
--   cohort_elections, cohort_nominations, cohort_votes,
--   announcements, announcement_reads
-- Who can do what:
--   * Everyone checks in daily (present / remote / leave / sick); after 10:00
--     Lagos time "present" is recorded as late.
--   * Cohort Lead + Assistant (current term), Admin and Level 1-2 see the full
--     register and mark people; Squad Leaders/Managers see their own squad.
--   * Welfare check-ins are private to the person, the Cohort Leads and Admin.
--   * Members' Voice posts can be anonymous: the author is never shown to anyone.
--   * Elections: Admin opens; everyone nominates, then votes in secret;
--     results show when closed; Admin appoints the winners for the month.
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.dgg_today()
returns date
language sql
stable
as $$
  select (now() at time zone 'Africa/Lagos')::date;
$$;

create or replace function public.dgg_is_cohort_lead(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.org_positions o
    join public.profiles p on p.id = o.user_id
    where o.user_id = uid and p.approval_status = 'approved'
      and o.position in ('cohort_lead', 'assistant_cohort_lead')
      and (o.term_ends_on is null or o.term_ends_on >= public.dgg_today())
  );
$$;

-- Admin, Level 1-2 / view-reports, or a current Cohort Lead
create or replace function public.dgg_is_people_lead(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.dgg_is_exec(uid) or public.dgg_is_cohort_lead(uid);
$$;

-- Can the signed-in person see / mark this person's attendance?
create or replace function public.dgg_can_oversee(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.dgg_is_people_lead(auth.uid())
      or exists (
        select 1 from public.org_positions o
        join public.org_squads s on s.id = o.squad_id
        where o.user_id = target and (s.leader_id = auth.uid() or s.manager_id = auth.uid())
      );
$$;

-- Approved, non-admin person (staff cannot read other profiles directly)
create or replace function public.dgg_is_staff_member(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles p where p.id = uid and p.approval_status = 'approved' and p.role <> 'admin');
$$;

-- Admins + current Cohort Leads (for alerts)
create or replace function public.dgg_people_lead_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select p.id from public.profiles p where p.role = 'admin' and p.approval_status = 'approved'
  union
  select o.user_id from public.org_positions o
  where o.position in ('cohort_lead', 'assistant_cohort_lead')
    and (o.term_ends_on is null or o.term_ends_on >= public.dgg_today());
$$;

-- ---------------------------------------------------------------------------
-- Attendance
-- ---------------------------------------------------------------------------
create table if not exists public.attendance (
  user_id     uuid not null references public.profiles(id) on delete cascade,
  day         date not null,
  status      text not null check (status in ('present', 'late', 'remote', 'leave', 'sick', 'absent')),
  check_in_at timestamptz,
  note        text check (note is null or char_length(note) <= 300),
  marked_by   uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (user_id, day)
);

create index if not exists attendance_day_idx on public.attendance (day);

alter table public.attendance enable row level security;

create policy attendance_select on public.attendance
  for select to authenticated
  using (user_id = auth.uid() or public.dgg_can_oversee(user_id));

-- Writes go through dgg_check_in / dgg_mark_attendance

-- Staff check themselves in for today
create or replace function public.dgg_check_in(p_status text, p_note text default null)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  st text := p_status;
  existing public.attendance%rowtype;
  lagos_time time := (now() at time zone 'Africa/Lagos')::time;
begin
  if me is null or not exists (select 1 from public.profiles p where p.id = me and p.approval_status = 'approved') then
    raise exception 'Please sign in.' using errcode = '42501';
  end if;
  if st not in ('present', 'remote', 'leave', 'sick') then
    raise exception 'Pick present, remote, leave or sick.' using errcode = '22023';
  end if;
  if st = 'present' and lagos_time > time '10:00' then
    st := 'late';
  end if;

  select * into existing from public.attendance where user_id = me and day = public.dgg_today();
  if found and existing.marked_by is not null and existing.marked_by <> me then
    raise exception 'Your attendance for today was already recorded by a Cohort Lead.' using errcode = '42501';
  end if;

  insert into public.attendance (user_id, day, status, check_in_at, note, marked_by, updated_at)
  values (me, public.dgg_today(), st,
          case when st in ('present', 'late', 'remote') then now() else null end,
          nullif(btrim(coalesce(p_note, '')), ''), me, now())
  on conflict (user_id, day) do update
    set status = excluded.status,
        check_in_at = coalesce(public.attendance.check_in_at, excluded.check_in_at),
        note = excluded.note, marked_by = me, updated_at = now();
  return st;
end;
$$;

-- Leads mark someone for a day (today or the past 14 days)
create or replace function public.dgg_mark_attendance(p_user uuid, p_day date, p_status text, p_note text default null)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if not public.dgg_can_oversee(p_user) or p_user = auth.uid() then
    raise exception 'You cannot mark this person.' using errcode = '42501';
  end if;
  if p_status not in ('present', 'late', 'remote', 'leave', 'sick', 'absent', 'clear') then
    raise exception 'Unknown status.' using errcode = '22023';
  end if;
  if p_day > public.dgg_today() or p_day < public.dgg_today() - 14 then
    raise exception 'You can only mark today or the last 14 days.' using errcode = '22023';
  end if;
  if p_status = 'clear' then
    delete from public.attendance where user_id = p_user and day = p_day;
    return;
  end if;
  insert into public.attendance (user_id, day, status, note, marked_by, updated_at)
  values (p_user, p_day, p_status, nullif(btrim(coalesce(p_note, '')), ''), auth.uid(), now())
  on conflict (user_id, day) do update
    set status = excluded.status, note = coalesce(excluded.note, public.attendance.note),
        marked_by = auth.uid(), updated_at = now();
end;
$$;

-- Register for a day: everyone the signed-in person may oversee
create or replace function public.dgg_attendance_register(p_day date)
returns table (user_id uuid, name text, squad_name text, status text, check_in_at timestamptz, note text, marked_by_lead boolean)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, coalesce(p.full_name, 'Staff member'), s.name, a.status, a.check_in_at, a.note,
         (a.marked_by is not null and a.marked_by <> p.id)
  from public.profiles p
  left join public.org_positions o on o.user_id = p.id
  left join public.org_squads s on s.id = o.squad_id
  left join public.attendance a on a.user_id = p.id and a.day = p_day
  where p.approval_status = 'approved' and p.role <> 'admin'
    and public.dgg_can_oversee(p.id)
  order by s.number nulls last, p.full_name;
$$;

-- Month summary per person
create or replace function public.dgg_attendance_summary(p_month date)
returns table (user_id uuid, name text, present integer, late integer, remote integer, leave integer, sick integer, absent integer)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, coalesce(p.full_name, 'Staff member'),
         count(*) filter (where a.status = 'present')::int,
         count(*) filter (where a.status = 'late')::int,
         count(*) filter (where a.status = 'remote')::int,
         count(*) filter (where a.status = 'leave')::int,
         count(*) filter (where a.status = 'sick')::int,
         count(*) filter (where a.status = 'absent')::int
  from public.profiles p
  left join public.attendance a on a.user_id = p.id
    and a.day >= date_trunc('month', p_month)::date
    and a.day < (date_trunc('month', p_month) + interval '1 month')::date
  where p.approval_status = 'approved' and p.role <> 'admin'
    and (p.id = auth.uid() or public.dgg_can_oversee(p.id))
  group by p.id, p.full_name
  order by p.full_name;
$$;

-- ---------------------------------------------------------------------------
-- Welfare check-ins (private: the person, Cohort Leads, Admin)
-- ---------------------------------------------------------------------------
create table if not exists public.welfare_checkins (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles(id) on delete cascade,
  mood            smallint not null check (mood between 1 and 5),
  needs_support   boolean not null default false,
  note            text check (note is null or char_length(note) <= 1000),
  followed_up_by  uuid references public.profiles(id) on delete set null,
  followed_up_at  timestamptz,
  follow_up_note  text check (follow_up_note is null or char_length(follow_up_note) <= 1000),
  created_at      timestamptz not null default now()
);

create index if not exists welfare_checkins_created_idx on public.welfare_checkins (created_at desc);

alter table public.welfare_checkins enable row level security;

create policy welfare_select on public.welfare_checkins
  for select to authenticated
  using (user_id = auth.uid() or public.dgg_is_cohort_lead(auth.uid()) or public.dgg_is_admin());

create policy welfare_insert_own on public.welfare_checkins
  for insert to authenticated
  with check (
    user_id = auth.uid() and is_approved_user()
    and followed_up_by is null and followed_up_at is null and follow_up_note is null
  );

create or replace function public.dgg_on_welfare()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  who text;
begin
  if new.needs_support or new.mood <= 2 then
    select coalesce(full_name, 'A team member') into who from public.profiles where id = new.user_id;
    perform set_config('dgg.system_write', 'on', true);
    insert into public.notifications (user_id, type, title, message, link)
    select l, 'system', 'Welfare check: please reach out',
           who || case when new.needs_support then ' asked for support.' else ' is having a hard day.' end,
           '/attendance#welfare'
    from public.dgg_people_lead_ids() l
    where l <> new.user_id;
    perform set_config('dgg.system_write', 'off', true);
  end if;
  return new;
end;
$$;

drop trigger if exists dgg_on_welfare on public.welfare_checkins;
create trigger dgg_on_welfare
  after insert on public.welfare_checkins
  for each row execute function public.dgg_on_welfare();

create or replace function public.dgg_welfare_list(p_days integer default 14)
returns table (id uuid, user_id uuid, name text, mood smallint, needs_support boolean, note text,
               created_at timestamptz, followed_up boolean, follow_up_note text, followed_up_by_name text)
language sql
stable
security definer
set search_path = public
as $$
  select w.id, w.user_id, coalesce(p.full_name, 'Staff member'), w.mood, w.needs_support, w.note, w.created_at,
         w.followed_up_at is not null, w.follow_up_note,
         case when f.role = 'admin' then 'Admin' else f.full_name end
  from public.welfare_checkins w
  join public.profiles p on p.id = w.user_id
  left join public.profiles f on f.id = w.followed_up_by
  where (public.dgg_is_cohort_lead(auth.uid()) or public.dgg_is_admin())
    and w.created_at > now() - make_interval(days => least(greatest(p_days, 1), 90))
  order by (w.needs_support or w.mood <= 2) and w.followed_up_at is null desc, w.created_at desc;
$$;

create or replace function public.dgg_welfare_follow_up(p_id uuid, p_note text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if not (public.dgg_is_cohort_lead(auth.uid()) or public.dgg_is_admin()) then
    raise exception 'Only Cohort Leads or Admin can follow up.' using errcode = '42501';
  end if;
  update public.welfare_checkins
     set followed_up_by = auth.uid(), followed_up_at = now(), follow_up_note = nullif(btrim(coalesce(p_note, '')), '')
   where id = p_id and user_id <> auth.uid();
end;
$$;

-- ---------------------------------------------------------------------------
-- Members' Voice (ideas, concerns, praise, questions)
-- ---------------------------------------------------------------------------
create table if not exists public.voice_posts (
  id            uuid primary key default gen_random_uuid(),
  author_id     uuid not null references public.profiles(id) on delete cascade,
  anonymous     boolean not null default false,
  category      text not null check (category in ('idea', 'concern', 'praise', 'question')),
  title         text not null check (char_length(btrim(title)) between 3 and 140),
  body          text check (body is null or char_length(body) <= 3000),
  status        text not null default 'open' check (status in ('open', 'in_review', 'responded', 'closed')),
  response      text check (response is null or char_length(response) <= 3000),
  responded_by  uuid references public.profiles(id) on delete set null,
  responded_at  timestamptz,
  created_at    timestamptz not null default now()
);

create table if not exists public.voice_votes (
  post_id    uuid not null references public.voice_posts(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

alter table public.voice_posts enable row level security;
alter table public.voice_votes enable row level security;

-- Direct reads only of your own posts (so anonymous authors stay hidden); everyone reads via dgg_voice_list
create policy voice_posts_select_own on public.voice_posts
  for select to authenticated using (author_id = auth.uid());
create policy voice_posts_insert_own on public.voice_posts
  for insert to authenticated
  with check (author_id = auth.uid() and is_approved_user() and status = 'open'
              and response is null and responded_by is null and responded_at is null);
create policy voice_posts_delete_own on public.voice_posts
  for delete to authenticated using ((author_id = auth.uid() and status = 'open') or public.dgg_is_admin());

create policy voice_votes_select_own on public.voice_votes
  for select to authenticated using (user_id = auth.uid());
create policy voice_votes_insert_own on public.voice_votes
  for insert to authenticated with check (user_id = auth.uid() and is_approved_user());
create policy voice_votes_delete_own on public.voice_votes
  for delete to authenticated using (user_id = auth.uid());

create or replace function public.dgg_on_voice_post()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform set_config('dgg.system_write', 'on', true);
  insert into public.notifications (user_id, type, title, message, link)
  select l, 'system', 'Members'' Voice: new ' || new.category,
         left(new.title, 140), '/voice'
  from public.dgg_people_lead_ids() l
  where l <> new.author_id;
  perform set_config('dgg.system_write', 'off', true);
  return new;
end;
$$;

drop trigger if exists dgg_on_voice_post on public.voice_posts;
create trigger dgg_on_voice_post
  after insert on public.voice_posts
  for each row execute function public.dgg_on_voice_post();

create or replace function public.dgg_voice_list()
returns table (id uuid, category text, title text, body text, status text, response text,
               responded_at timestamptz, responder_name text, created_at timestamptz,
               author_name text, is_mine boolean, votes integer, i_voted boolean)
language sql
stable
security definer
set search_path = public
as $$
  select v.id, v.category, v.title, v.body, v.status, v.response, v.responded_at,
         case when r.role = 'admin' then 'Admin' else r.full_name end,
         v.created_at,
         case when v.anonymous then null when a.role = 'admin' then 'Admin' else a.full_name end,
         v.author_id = auth.uid(),
         (select count(*) from public.voice_votes x where x.post_id = v.id)::int,
         exists (select 1 from public.voice_votes x where x.post_id = v.id and x.user_id = auth.uid())
  from public.voice_posts v
  join public.profiles a on a.id = v.author_id
  left join public.profiles r on r.id = v.responded_by
  where exists (select 1 from public.profiles me where me.id = auth.uid() and me.approval_status = 'approved')
  order by (v.status in ('open', 'in_review')) desc, v.created_at desc
  limit 300;
$$;

create or replace function public.dgg_voice_respond(p_post uuid, p_status text, p_response text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  post public.voice_posts%rowtype;
begin
  if not public.dgg_is_people_lead(auth.uid()) then
    raise exception 'Only Cohort Leads, Level 1-2 or Admin can respond.' using errcode = '42501';
  end if;
  if p_status not in ('open', 'in_review', 'responded', 'closed') then
    raise exception 'Unknown status.' using errcode = '22023';
  end if;
  update public.voice_posts
     set status = p_status,
         response = coalesce(nullif(btrim(coalesce(p_response, '')), ''), response),
         responded_by = case when nullif(btrim(coalesce(p_response, '')), '') is not null then auth.uid() else responded_by end,
         responded_at = case when nullif(btrim(coalesce(p_response, '')), '') is not null then now() else responded_at end
   where id = p_post
   returning * into post;
  if found and post.author_id <> auth.uid() and nullif(btrim(coalesce(p_response, '')), '') is not null then
    perform set_config('dgg.system_write', 'on', true);
    insert into public.notifications (user_id, type, title, message, link)
    values (post.author_id, 'system', 'Reply to your post', left(post.title, 140), '/voice');
    perform set_config('dgg.system_write', 'off', true);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Monthly Cohort elections
-- ---------------------------------------------------------------------------
create table if not exists public.cohort_elections (
  id           uuid primary key default gen_random_uuid(),
  term_month   date not null unique check (extract(day from term_month) = 1),
  status       text not null default 'nominating' check (status in ('nominating', 'voting', 'closed', 'appointed', 'cancelled')),
  closes_on    date,
  created_by   uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  appointed_at timestamptz
);

create table if not exists public.cohort_nominations (
  id           uuid primary key default gen_random_uuid(),
  election_id  uuid not null references public.cohort_elections(id) on delete cascade,
  nominee_id   uuid not null references public.profiles(id) on delete cascade,
  role         text not null check (role in ('cohort_lead', 'assistant_cohort_lead')),
  nominated_by uuid references public.profiles(id) on delete set null,
  statement    text check (statement is null or char_length(statement) <= 500),
  created_at   timestamptz not null default now(),
  unique (election_id, nominee_id, role)
);

create table if not exists public.cohort_votes (
  election_id uuid not null references public.cohort_elections(id) on delete cascade,
  role        text not null check (role in ('cohort_lead', 'assistant_cohort_lead')),
  voter_id    uuid not null references public.profiles(id) on delete cascade,
  nominee_id  uuid not null references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (election_id, role, voter_id),
  check (voter_id <> nominee_id)
);

alter table public.cohort_elections enable row level security;
alter table public.cohort_nominations enable row level security;
alter table public.cohort_votes enable row level security;

create policy elections_select on public.cohort_elections
  for select to authenticated using (public.dgg_is_admin() or is_approved_user());
create policy elections_admin_write on public.cohort_elections
  for all to authenticated using (public.dgg_is_admin()) with check (public.dgg_is_admin());

create policy nominations_select on public.cohort_nominations
  for select to authenticated using (public.dgg_is_admin() or is_approved_user());
create policy nominations_insert on public.cohort_nominations
  for insert to authenticated
  with check (
    nominated_by = auth.uid() and is_approved_user()
    and exists (select 1 from public.cohort_elections e where e.id = election_id and e.status = 'nominating')
    and public.dgg_is_staff_member(nominee_id)
  );
create policy nominations_delete on public.cohort_nominations
  for delete to authenticated
  using (
    public.dgg_is_admin()
    or ((nominated_by = auth.uid() or nominee_id = auth.uid())
        and exists (select 1 from public.cohort_elections e where e.id = election_id and e.status = 'nominating'))
  );

-- Votes are secret: you only ever see your own
create policy votes_select_own on public.cohort_votes
  for select to authenticated using (voter_id = auth.uid());
create policy votes_insert_own on public.cohort_votes
  for insert to authenticated
  with check (
    voter_id = auth.uid() and is_approved_user()
    and exists (select 1 from public.cohort_elections e where e.id = election_id and e.status = 'voting')
    and exists (select 1 from public.cohort_nominations n where n.election_id = cohort_votes.election_id
                and n.nominee_id = cohort_votes.nominee_id and n.role = cohort_votes.role)
  );
create policy votes_update_own on public.cohort_votes
  for update to authenticated
  using (voter_id = auth.uid() and exists (select 1 from public.cohort_elections e where e.id = election_id and e.status = 'voting'))
  with check (
    voter_id = auth.uid()
    and exists (select 1 from public.cohort_nominations n where n.election_id = cohort_votes.election_id
                and n.nominee_id = cohort_votes.nominee_id and n.role = cohort_votes.role)
  );

-- Results: Admin any time; everyone once voting has closed
create or replace function public.dgg_election_results(p_election uuid)
returns table (role text, nominee_id uuid, name text, votes integer)
language sql
stable
security definer
set search_path = public
as $$
  select n.role, n.nominee_id, coalesce(p.full_name, 'Staff member'),
         (select count(*) from public.cohort_votes v where v.election_id = n.election_id and v.role = n.role and v.nominee_id = n.nominee_id)::int
  from public.cohort_nominations n
  join public.profiles p on p.id = n.nominee_id
  join public.cohort_elections e on e.id = n.election_id
  where n.election_id = p_election
    and (public.dgg_is_admin() or (e.status in ('closed', 'appointed') and is_approved_user()))
  order by n.role, 4 desc, n.created_at;
$$;

create or replace function public.dgg_election_turnout(p_election uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(distinct voter_id)::int from public.cohort_votes
  where election_id = p_election and is_approved_user();
$$;

-- Alerts as the election moves along
create or replace function public.dgg_on_election()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  msg text;
  month_label text := to_char(new.term_month, 'FMMonth YYYY');
begin
  if tg_op = 'INSERT' then
    msg := 'Nominations are open for ' || month_label || ' Cohort Lead and Assistant.';
  elsif new.status is distinct from old.status and new.status = 'voting' then
    msg := 'Voting is open for ' || month_label || ' Cohort Leadership. Your vote is secret.';
  elsif new.status is distinct from old.status and new.status = 'closed' then
    msg := 'Voting has closed for ' || month_label || '. See the results.';
  elsif new.status is distinct from old.status and new.status = 'appointed' then
    msg := 'The new Cohort Leadership for ' || month_label || ' has been appointed.';
  end if;
  if msg is not null then
    insert into public.notifications (user_id, type, title, message, link)
    select p.id, 'system', 'Cohort election', msg, '/elections'
    from public.profiles p where p.approval_status = 'approved' and p.role <> 'admin';
  end if;
  return new;
end;
$$;

drop trigger if exists dgg_on_election on public.cohort_elections;
create trigger dgg_on_election
  after insert or update of status on public.cohort_elections
  for each row execute function public.dgg_on_election();

-- Admin appoints the winners: top vote for each role (earliest nomination wins a tie)
create or replace function public.dgg_election_appoint(p_election uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  e public.cohort_elections%rowtype;
  lead_id uuid;
  asst_id uuid;
  term_end date;
begin
  if not public.dgg_is_admin() then
    raise exception 'Only Admin can appoint.' using errcode = '42501';
  end if;
  select * into e from public.cohort_elections where id = p_election for update;
  if not found or e.status <> 'closed' then
    raise exception 'Close voting first.' using errcode = '22023';
  end if;
  term_end := (e.term_month + interval '1 month' - interval '1 day')::date;

  select r.nominee_id into lead_id from public.dgg_election_results(p_election) r
   where r.role = 'cohort_lead' and r.votes > 0 order by r.votes desc limit 1;
  select r.nominee_id into asst_id from public.dgg_election_results(p_election) r
   where r.role = 'assistant_cohort_lead' and r.votes > 0 and r.nominee_id is distinct from lead_id
   order by r.votes desc limit 1;

  -- Outgoing Cohort Leadership goes back to member (squads kept)
  update public.org_positions
     set position = 'member', term_ends_on = null, updated_by = auth.uid()
   where position in ('cohort_lead', 'assistant_cohort_lead')
     and user_id is distinct from lead_id and user_id is distinct from asst_id;

  if lead_id is not null then
    insert into public.org_positions (user_id, position, term_ends_on, updated_by)
    values (lead_id, 'cohort_lead', term_end, auth.uid())
    on conflict (user_id) do update set position = 'cohort_lead', term_ends_on = term_end, updated_by = auth.uid();
  end if;
  if asst_id is not null then
    insert into public.org_positions (user_id, position, term_ends_on, updated_by)
    values (asst_id, 'assistant_cohort_lead', term_end, auth.uid())
    on conflict (user_id) do update set position = 'assistant_cohort_lead', term_ends_on = term_end, updated_by = auth.uid();
  end if;

  update public.cohort_elections set status = 'appointed', appointed_at = now() where id = p_election;
end;
$$;

-- ---------------------------------------------------------------------------
-- Announcements (everyone, or one squad) with "seen"
-- ---------------------------------------------------------------------------
create table if not exists public.announcements (
  id         uuid primary key default gen_random_uuid(),
  author_id  uuid references public.profiles(id) on delete set null,
  squad_id   uuid references public.org_squads(id) on delete cascade,
  title      text not null check (char_length(btrim(title)) between 3 and 140),
  body       text not null check (char_length(btrim(body)) between 1 and 4000),
  pinned     boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.announcement_reads (
  announcement_id uuid not null references public.announcements(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  read_at         timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

alter table public.announcements enable row level security;
alter table public.announcement_reads enable row level security;

create or replace function public.dgg_can_announce(p_squad uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.dgg_is_people_lead(auth.uid())
      or (p_squad is not null and exists (
            select 1 from public.org_squads s where s.id = p_squad and (s.leader_id = auth.uid() or s.manager_id = auth.uid())));
$$;

create or replace function public.dgg_in_audience(p_squad uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_squad is null
      or public.dgg_is_exec(auth.uid())
      or exists (select 1 from public.org_positions o where o.user_id = auth.uid() and o.squad_id = p_squad)
      or exists (select 1 from public.org_squads s where s.id = p_squad and (s.leader_id = auth.uid() or s.manager_id = auth.uid()));
$$;

create policy announcements_select on public.announcements
  for select to authenticated
  using (public.dgg_is_admin() or (is_approved_user() and (author_id = auth.uid() or public.dgg_in_audience(squad_id))));
create policy announcements_insert on public.announcements
  for insert to authenticated
  with check (author_id = auth.uid() and public.dgg_can_announce(squad_id));
create policy announcements_update on public.announcements
  for update to authenticated
  using (public.dgg_is_admin() or author_id = auth.uid())
  with check ((public.dgg_is_admin() or author_id = auth.uid()) and public.dgg_can_announce(squad_id));
create policy announcements_delete on public.announcements
  for delete to authenticated using (public.dgg_is_admin() or author_id = auth.uid());

create policy announcement_reads_select on public.announcement_reads
  for select to authenticated using (user_id = auth.uid());
create policy announcement_reads_insert on public.announcement_reads
  for insert to authenticated
  with check (user_id = auth.uid()
              and exists (select 1 from public.announcements a where a.id = announcement_id));

-- How many have seen it (author, Admin, Level 1-2)
create or replace function public.dgg_announcement_seen(p_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::int from public.announcement_reads r
  where r.announcement_id = p_id
    and (public.dgg_is_exec(auth.uid())
         or exists (select 1 from public.announcements a where a.id = p_id and a.author_id = auth.uid()));
$$;

create or replace function public.dgg_on_announcement()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform set_config('dgg.system_write', 'on', true);
  insert into public.notifications (user_id, type, title, message, link)
  select p.id, 'system', 'Announcement: ' || left(new.title, 100), left(new.body, 160),
         case when p.role = 'admin' then '/admin/announcements' else '/announcements' end
  from public.profiles p
  where p.approval_status = 'approved'
    and p.id is distinct from new.author_id
    and (new.squad_id is null
         or p.role = 'admin'
         or exists (select 1 from public.org_positions o where o.user_id = p.id and o.squad_id = new.squad_id)
         or exists (select 1 from public.org_squads s where s.id = new.squad_id and (s.leader_id = p.id or s.manager_id = p.id)));
  perform set_config('dgg.system_write', 'off', true);
  return new;
end;
$$;

drop trigger if exists dgg_on_announcement on public.announcements;
create trigger dgg_on_announcement
  after insert on public.announcements
  for each row execute function public.dgg_on_announcement();

-- Extend "what can I do" with the cohort/announcement roles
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
                    or exists (select 1 from public.org_squads s where s.leader_id = auth.uid() or s.manager_id = auth.uid())
  );
$$;

-- ---------------------------------------------------------------------------
-- Function access
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'dgg_is_staff_member(uuid)', 'dgg_is_cohort_lead(uuid)', 'dgg_is_people_lead(uuid)', 'dgg_can_oversee(uuid)', 'dgg_people_lead_ids()',
    'dgg_check_in(text, text)', 'dgg_mark_attendance(uuid, date, text, text)',
    'dgg_attendance_register(date)', 'dgg_attendance_summary(date)',
    'dgg_welfare_list(integer)', 'dgg_welfare_follow_up(uuid, text)',
    'dgg_voice_list()', 'dgg_voice_respond(uuid, text, text)',
    'dgg_election_results(uuid)', 'dgg_election_turnout(uuid)', 'dgg_election_appoint(uuid)',
    'dgg_can_announce(uuid)', 'dgg_in_audience(uuid)', 'dgg_announcement_seen(uuid)', 'dgg_my_access()'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['dgg_on_welfare()', 'dgg_on_voice_post()', 'dgg_on_election()', 'dgg_on_announcement()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
  end loop;
end $$;

commit;
