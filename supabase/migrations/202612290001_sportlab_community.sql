-- Community: sport groups people join, a group chat with photos, and training sessions with RSVPs.
-- Only the server (service role) reads or writes these tables; RLS with no policies blocks everyone else.
create table if not exists public.sportlab_groups (
  id uuid primary key default gen_random_uuid(),
  sport text not null,
  name text not null check (char_length(name) between 3 and 60),
  city text not null default '' check (char_length(city) <= 40),
  description text not null default '' check (char_length(description) <= 300),
  created_by uuid,
  official boolean not null default false,
  hidden boolean not null default false,
  member_count integer not null default 0,
  last_activity_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists sportlab_groups_sport_idx on public.sportlab_groups (sport, last_activity_at desc) where not hidden;

create table if not exists public.sportlab_group_members (
  group_id uuid not null references public.sportlab_groups(id) on delete cascade,
  user_id uuid not null,
  display_name text not null,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index if not exists sportlab_group_members_user_idx on public.sportlab_group_members (user_id);

create table if not exists public.sportlab_group_posts (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.sportlab_groups(id) on delete cascade,
  user_id uuid not null,
  display_name text not null,
  body text not null default '' check (char_length(body) <= 1000),
  photo_path text,
  hidden boolean not null default false,
  report_count integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists sportlab_group_posts_group_idx on public.sportlab_group_posts (group_id, created_at desc);
create index if not exists sportlab_group_posts_user_idx on public.sportlab_group_posts (user_id, created_at desc);

create table if not exists public.sportlab_group_sessions (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.sportlab_groups(id) on delete cascade,
  user_id uuid not null,
  display_name text not null,
  title text not null check (char_length(title) between 3 and 80),
  place text not null default '' check (char_length(place) <= 120),
  notes text not null default '' check (char_length(notes) <= 300),
  starts_at timestamptz not null,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists sportlab_group_sessions_group_idx on public.sportlab_group_sessions (group_id, starts_at);

create table if not exists public.sportlab_session_rsvps (
  session_id uuid not null references public.sportlab_group_sessions(id) on delete cascade,
  user_id uuid not null,
  display_name text not null,
  created_at timestamptz not null default now(),
  primary key (session_id, user_id)
);

create table if not exists public.sportlab_community_reports (
  post_id uuid not null references public.sportlab_group_posts(id) on delete cascade,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

alter table public.sportlab_groups enable row level security;
alter table public.sportlab_group_members enable row level security;
alter table public.sportlab_group_posts enable row level security;
alter table public.sportlab_group_sessions enable row level security;
alter table public.sportlab_session_rsvps enable row level security;
alter table public.sportlab_community_reports enable row level security;
revoke all on public.sportlab_groups, public.sportlab_group_members, public.sportlab_group_posts,
  public.sportlab_group_sessions, public.sportlab_session_rsvps, public.sportlab_community_reports from anon, authenticated;

-- Keep member_count right whoever joins or leaves.
create or replace function public.sportlab_group_member_count() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.sportlab_groups g set member_count = (select count(*) from public.sportlab_group_members m where m.group_id = g.id)
  where g.id = coalesce(new.group_id, old.group_id);
  return null;
end $$;
revoke execute on function public.sportlab_group_member_count() from public, anon, authenticated;
drop trigger if exists sportlab_group_member_count on public.sportlab_group_members;
create trigger sportlab_group_member_count after insert or delete on public.sportlab_group_members
  for each row execute function public.sportlab_group_member_count();

-- Private photo store: the server uploads, members see photos through short-lived signed links.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sportlab-community', 'sportlab-community', false, 2097152, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg'];

-- One official group per sport so nobody lands on an empty page.
insert into public.sportlab_groups (sport, name, city, description, official)
select s, 'Sportlab ' || s || ' UAE', 'UAE', 'The official Sportlab ' || s || ' group. Find training partners, share sessions and ask questions.', true
from unnest(array['Boxing','Muay Thai','MMA','BJJ','Wrestling','CrossFit','Hyrox','Weightlifting','HIIT']) as s
where not exists (select 1 from public.sportlab_groups g where g.official and g.sport = s);
