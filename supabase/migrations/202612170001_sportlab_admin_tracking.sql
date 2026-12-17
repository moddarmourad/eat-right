-- Sportlab accounts: people who signed up or signed in through Sportlab.
-- The auth users table may be shared with other apps, so the admin panel counts only these.
create table if not exists public.sportlab_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists sportlab_accounts_created_at_idx
  on public.sportlab_accounts (created_at);

-- Anonymous usage counts. No user id, IP address or personal data is stored.
create table if not exists public.sportlab_events (
  id bigint generated always as identity primary key,
  event text not null check (
    event in ('app_open', 'workout_generated', 'food_search', 'food_logged', 'meal_generated', 'macros_calculated', 'weight_logged')
  ),
  platform text not null default 'web' check (platform in ('web', 'play')),
  created_at timestamptz not null default now()
);

create index if not exists sportlab_events_created_at_idx
  on public.sportlab_events (created_at);

-- Only the server (service role) can read or write these tables.
alter table public.sportlab_accounts enable row level security;
alter table public.sportlab_events enable row level security;

-- Daily usage totals for the admin panel. security_invoker keeps the table's
-- row level security in force, so only the server can read it.
create or replace view public.sportlab_events_daily
with (security_invoker = true) as
select
  (created_at at time zone 'utc')::date as day,
  event,
  platform,
  count(*)::int as total
from public.sportlab_events
group by 1, 2, 3;

revoke all on public.sportlab_events_daily from anon, authenticated;
