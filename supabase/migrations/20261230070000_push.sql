-- ============================================================================
-- Phone / desktop push alerts.
--   * push_subscriptions: one row per device that turned alerts on.
--   * When a notification is added for someone with a device, the database asks
--     the app (POST /api/push, via pg_net) to send it. The request carries only
--     the notification id; the app looks it up itself and marks it pushed_at,
--     so a repeated or forged call can never send anything twice or anything
--     that is not a real, fresh notification.
-- ============================================================================

create extension if not exists pg_net;

create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  endpoint    text not null unique check (endpoint like 'https://%'),
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now(),
  last_used_at timestamptz
);

create index if not exists push_subscriptions_user on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

create policy push_subscriptions_own on public.push_subscriptions
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

alter table public.notifications add column if not exists pushed_at timestamptz;

create or replace function public.dgg_on_notification_push()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.push_subscriptions where user_id = new.user_id) then
    perform net.http_post(
      url := 'https://workspace.dglobalgrowthfield.com/api/push',
      body := jsonb_build_object('id', new.id),
      headers := '{"Content-Type": "application/json"}'::jsonb,
      timeout_milliseconds := 5000
    );
  end if;
  return new;
exception when others then
  -- Never let a push problem block the notification itself.
  return new;
end;
$$;

drop trigger if exists dgg_on_notification_push on public.notifications;
create trigger dgg_on_notification_push
  after insert on public.notifications
  for each row execute function public.dgg_on_notification_push();
