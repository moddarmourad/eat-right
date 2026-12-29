-- Admin controls for the community: who may post in each group, and muting or blocking people.
alter table public.sportlab_groups add column if not exists post_mode text not null default 'everyone';
alter table public.sportlab_groups drop constraint if exists sportlab_groups_post_mode_check;
alter table public.sportlab_groups add constraint sportlab_groups_post_mode_check check (post_mode in ('everyone', 'admins', 'closed'));

create table if not exists public.sportlab_community_restrictions (
  user_id uuid primary key,
  level text not null check (level in ('mute', 'ban')),
  reason text not null default '' check (char_length(reason) <= 200),
  until timestamptz,
  created_at timestamptz not null default now()
);
alter table public.sportlab_community_restrictions enable row level security;
revoke all on public.sportlab_community_restrictions from anon, authenticated;
