-- READ-ONLY. Run in the Supabase SQL editor and share the output (no data, no keys).
-- Shows which tables have RLS on, every policy, and any existing triggers,
-- so access rules can be reviewed before the guard migration is applied.

select c.relname as table_name, c.relrowsecurity as rls_enabled, c.relforcerowsecurity as rls_forced
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by 1;

select tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public'
order by tablename, policyname;

select event_object_table as table_name, trigger_name, action_timing, event_manipulation
from information_schema.triggers
where trigger_schema = 'public'
order by 1, 2;

select table_name, column_name, data_type
from information_schema.columns
where table_schema = 'public'
  and table_name in ('profiles','tasks','submissions','notifications','messages','rooms','bug_reports')
order by table_name, ordinal_position;
