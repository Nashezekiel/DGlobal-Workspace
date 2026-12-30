-- ============================================================================
-- Rollback for 20261230040000_recurring_reminders.sql
-- Stops the daily job and removes recurring templates and the reminder log.
-- Tasks already created from templates stay (only their template link goes).
-- The pg_cron extension is left installed (harmless, and other jobs may use it).
-- ============================================================================

begin;

select cron.unschedule('dgg-daily-jobs')
where exists (select 1 from cron.job where jobname = 'dgg-daily-jobs');

drop function if exists public.dgg_run_daily_jobs_now();
drop function if exists public.dgg_daily_jobs();
drop function if exists public.dgg_send_due_reminders();
drop function if exists public.dgg_run_recurring();

alter table public.tasks drop column if exists template_id;

drop table if exists public.task_reminders cascade;
drop table if exists public.task_templates cascade;
drop function if exists public.dgg_task_template_schedule();
drop function if exists public.dgg_template_next_run(public.task_templates, date);

commit;
