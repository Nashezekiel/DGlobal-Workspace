-- ============================================================================
-- DGG Workspace: governance structure (units, squads, positions, staff IDs)
-- Rollback: supabase/rollbacks/20261230000000_org_structure.rollback.sql
-- Run AFTER: 20261229000000_access_guards.sql
--
-- Adds THREE new tables. Existing tables and data are not touched.
--   * org_units      : Growth & Clients, Capital & Funding, Impact & Learning, Brand
--   * org_squads     : the 8 squads, each with an Operational Manager and a Squad Leader
--   * org_positions  : one row per person: level, position, squad, staff number,
--                      and an "approver" permission Admin can give to Level 2 or 3
-- Everyone approved can view the structure; only Admin can change it.
-- Existing approved staff are placed as Level 5 members (no squad yet) so each
-- gets a staff number. That only inserts into the new table.
-- ============================================================================

begin;

create table if not exists public.org_units (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique check (char_length(btrim(name)) between 1 and 80),
  tagline    text check (tagline is null or char_length(tagline) <= 160),
  color      text not null default 'purple' check (color in ('purple', 'deep', 'gold', 'lavender')),
  sort_order smallint not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.org_squads (
  id          uuid primary key default gen_random_uuid(),
  unit_id     uuid not null references public.org_units(id) on delete restrict,
  number      smallint not null unique check (number between 1 and 99),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (description is null or char_length(description) <= 200),
  status      text not null default 'active' check (status in ('active', 'new', 'planned')),
  manager_id  uuid references public.profiles(id) on delete set null,
  leader_id   uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create sequence if not exists public.org_staff_number_seq start 1;

create table if not exists public.org_positions (
  user_id      uuid primary key references public.profiles(id) on delete cascade,
  position     text not null default 'member' check (position in (
                 'ceo', 'managing_director', 'admin_desk', 'ops_manager',
                 'cohort_lead', 'assistant_cohort_lead', 'squad_leader', 'member')),
  level        smallint generated always as (
                 case position
                   when 'ceo' then 1
                   when 'managing_director' then 2
                   when 'admin_desk' then 2
                   when 'ops_manager' then 3
                   when 'cohort_lead' then 4
                   when 'assistant_cohort_lead' then 4
                   else 5
                 end) stored,
  squad_id     uuid references public.org_squads(id) on delete set null,
  staff_number text not null unique default ('DGG-' || to_char(nextval('public.org_staff_number_seq'), 'FM0000')),
  can_approve  boolean not null default false,
  term_ends_on date,
  appointed_on date not null default (now() at time zone 'Africa/Lagos')::date,
  updated_by   uuid references public.profiles(id) on delete set null,
  updated_at   timestamptz not null default now(),
  -- Approval permission is only for Level 1-3 (CEO, Directorate, Operational Managers)
  check (not can_approve or position in ('ceo', 'managing_director', 'admin_desk', 'ops_manager'))
);

create index if not exists org_positions_squad_idx on public.org_positions (squad_id);

-- ---------------------------------------------------------------------------
-- Seed: units and squads exactly as the 2027 chart
-- ---------------------------------------------------------------------------
insert into public.org_units (name, tagline, color, sort_order) values
  ('Growth & Clients',  'Win, serve and grow our clients',      'purple',   1),
  ('Capital & Funding', 'Funding for growth and scholarships',  'deep',     2),
  ('Impact & Learning', 'Training that changes lives',          'gold',     3),
  ('Brand',             'One voice across every platform',      'lavender', 4)
on conflict (name) do nothing;

insert into public.org_squads (unit_id, number, name, description, status)
select u.id, s.number, s.name, s.description, s.status
from (values
  ('Growth & Clients',  1, 'NexusHub (CEOs & B2B)',   'Employers hire DGG talent',           'active'),
  ('Growth & Clients',  3, 'Enterprise Clients',      'Business & tech services',            'active'),
  ('Growth & Clients',  8, 'Client Success & Upsell', 'Follow-up, upsell, referrals',        'planned'),
  ('Capital & Funding', 6, 'Investor Relations',      'Investors, funds, pitches',           'new'),
  ('Capital & Funding', 7, 'Sponsorship',             'Sponsors for scholarships',           'new'),
  ('Impact & Learning', 2, 'Campus Programme',        'Free campus training, giving back',   'active'),
  ('Impact & Learning', 4, 'Syllabus & Tutoring',     'Tutors, syllabi, assessments',        'active'),
  ('Brand',             5, 'Media & Brand',           'Social media, blogs, content',        'active')
) as s(unit_name, number, name, description, status)
join public.org_units u on u.name = s.unit_name
on conflict (number) do nothing;

-- Every approved staff member gets a position row (no alerts: trigger is created below) (Level 5 member) and a staff number
insert into public.org_positions (user_id)
select p.id from public.profiles p
where p.approval_status = 'approved' and p.role <> 'admin'
order by p.created_at
on conflict (user_id) do nothing;

-- ---------------------------------------------------------------------------
-- Row level security: everyone approved can read, only Admin can change
-- ---------------------------------------------------------------------------
alter table public.org_units enable row level security;
alter table public.org_squads enable row level security;
alter table public.org_positions enable row level security;

create policy org_units_select on public.org_units
  for select to authenticated using (public.dgg_is_admin() or is_approved_user());
create policy org_units_admin_write on public.org_units
  for all to authenticated using (public.dgg_is_admin()) with check (public.dgg_is_admin());

create policy org_squads_select on public.org_squads
  for select to authenticated using (public.dgg_is_admin() or is_approved_user());
create policy org_squads_admin_write on public.org_squads
  for all to authenticated using (public.dgg_is_admin()) with check (public.dgg_is_admin());

create policy org_positions_select on public.org_positions
  for select to authenticated using (public.dgg_is_admin() or is_approved_user());
create policy org_positions_admin_write on public.org_positions
  for all to authenticated using (public.dgg_is_admin()) with check (public.dgg_is_admin());

grant usage on sequence public.org_staff_number_seq to authenticated;

-- ---------------------------------------------------------------------------
-- Keep squads and positions in step
--   * Setting a squad's leader makes them that squad's Squad Leader
--   * Setting a squad's manager makes them an Operational Manager
-- ---------------------------------------------------------------------------
create or replace function public.dgg_org_squad_roles()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.updated_at := now();

  if new.leader_id is not null and new.leader_id is distinct from old.leader_id then
    -- One squad per leader: clear them from any other squad first
    update public.org_squads set leader_id = null where leader_id = new.leader_id and id <> new.id;
    insert into public.org_positions (user_id, position, squad_id, updated_by)
    values (new.leader_id, 'squad_leader', new.id, auth.uid())
    on conflict (user_id) do update
      set squad_id = excluded.squad_id,
          position = case when public.org_positions.level >= 5 then 'squad_leader' else public.org_positions.position end,
          updated_by = excluded.updated_by,
          updated_at = now();
  end if;

  if new.manager_id is not null and new.manager_id is distinct from old.manager_id then
    insert into public.org_positions (user_id, position, updated_by)
    values (new.manager_id, 'ops_manager', auth.uid())
    on conflict (user_id) do update
      set position = case when public.org_positions.level >= 4 then 'ops_manager' else public.org_positions.position end,
          updated_by = excluded.updated_by,
          updated_at = now();
  end if;

  return new;
end;
$$;

drop trigger if exists dgg_org_squad_roles on public.org_squads;
create trigger dgg_org_squad_roles
  before update on public.org_squads
  for each row execute function public.dgg_org_squad_roles();

-- A person who stops being Squad Leader is removed as leader of their old squad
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

drop trigger if exists dgg_org_position_sync on public.org_positions;
create trigger dgg_org_position_sync
  before update on public.org_positions
  for each row execute function public.dgg_org_position_sync();

-- Tell people when they are appointed or given approval rights
create or replace function public.dgg_org_position_alert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  label text;
  squad_name text;
begin
  if exists (select 1 from public.profiles p where p.id = new.user_id and p.role = 'admin') then
    return new;
  end if;

  label := case new.position
    when 'ceo' then 'CEO'
    when 'managing_director' then 'Managing Director'
    when 'admin_desk' then 'Administrative Desk'
    when 'ops_manager' then 'Operational Manager'
    when 'cohort_lead' then 'Cohort Lead'
    when 'assistant_cohort_lead' then 'Assistant Cohort Lead'
    when 'squad_leader' then 'Squad Leader'
    else 'Member' end;
  select name into squad_name from public.org_squads where id = new.squad_id;

  if (tg_op = 'INSERT' and (new.position <> 'member' or new.squad_id is not null))
     or (tg_op = 'UPDATE' and (new.position is distinct from old.position or new.squad_id is distinct from old.squad_id)) then
    insert into public.notifications (user_id, type, title, message, link)
    values (new.user_id, 'system', 'New appointment: ' || label,
            'Your position is now ' || label || coalesce(' in ' || squad_name, '') || '. See where you sit in Our Structure.',
            '/structure');
  end if;

  if tg_op = 'UPDATE' and new.can_approve and not old.can_approve then
    insert into public.notifications (user_id, type, title, message, link)
    values (new.user_id, 'system', 'You can now approve work',
            'Admin has given you approval rights as ' || label || '.', '/structure');
  end if;

  return new;
end;
$$;

drop trigger if exists dgg_org_position_alert on public.org_positions;
create trigger dgg_org_position_alert
  after insert or update on public.org_positions
  for each row execute function public.dgg_org_position_alert();

revoke all on function public.dgg_org_squad_roles() from public;
revoke all on function public.dgg_org_position_sync() from public;
revoke all on function public.dgg_org_position_alert() from public;

commit;
