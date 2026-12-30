-- ============================================================================
-- Rollback for 20261230010000_approval_chain.sql
-- Removes the approval chain. Work still "under review" goes back to Admin only,
-- as before. Task statuses, submissions and notifications are left as they are.
-- ============================================================================

begin;

drop trigger if exists dgg_on_submission on public.submissions;
drop trigger if exists dgg_on_task_review_exit on public.tasks;

drop function if exists public.dgg_review_trail(uuid);
drop function if exists public.dgg_review_task(uuid, text, text);
drop function if exists public.dgg_review_queue();
drop function if exists public.dgg_on_task_review_exit();
drop function if exists public.dgg_on_submission();
drop function if exists public.dgg_is_reviewer();
drop function if exists public.dgg_review_role(uuid);
drop function if exists public.dgg_next_stage(text, uuid, uuid);
drop function if exists public.dgg_is_approver(uuid);
drop function if exists public.dgg_word_count(text);

drop table if exists public.task_reviews;
drop table if exists public.task_review_stage;

commit;
