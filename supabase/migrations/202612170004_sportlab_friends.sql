-- Friend leaderboards: a public profile with a friend code, friendships, and daily activity scores.
-- Server-only: RLS is on with no policies, so only the service role (API routes) can read or write.
create table if not exists public.sportlab_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 24),
  emoji text not null default '💪' check (char_length(emoji) between 1 and 8),
  friend_code text not null unique check (friend_code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sportlab_friends (
  user_id uuid not null references auth.users (id) on delete cascade,
  friend_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  check (user_id <> friend_id)
);
create index if not exists sportlab_friends_friend_idx on public.sportlab_friends (friend_id);

create table if not exists public.sportlab_daily_scores (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  food_entries integer not null default 0 check (food_entries between 0 and 60),
  water_ml integer not null default 0 check (water_ml between 0 and 10000),
  water_goal integer not null default 2500 check (water_goal between 1500 and 4500),
  workouts integer not null default 0 check (workouts between 0 and 5),
  sessions integer not null default 0 check (sessions between 0 and 5),
  points integer not null default 0 check (points between 0 and 200),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);
create index if not exists sportlab_daily_scores_day_idx on public.sportlab_daily_scores (day);

alter table public.sportlab_profiles enable row level security;
alter table public.sportlab_friends enable row level security;
alter table public.sportlab_daily_scores enable row level security;
revoke all on public.sportlab_profiles from anon, authenticated;
revoke all on public.sportlab_friends from anon, authenticated;
revoke all on public.sportlab_daily_scores from anon, authenticated;

-- Usage events for the admin panel.
alter table public.sportlab_events drop constraint if exists sportlab_events_event_check;
alter table public.sportlab_events add constraint sportlab_events_event_check check (
  event in (
    'app_open', 'workout_generated', 'food_search', 'food_logged', 'meal_generated',
    'macros_calculated', 'weight_logged', 'water_logged', 'session_started', 'reminders_set',
    'session_finished', 'friend_added', 'leaderboard_viewed'
  )
);
