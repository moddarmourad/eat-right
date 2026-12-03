create table if not exists public.sportlab_discipline_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  ziina_intent_id text not null unique,
  discipline text not null check (
    discipline in ('Muay Thai', 'BJJ', 'MMA', 'Wrestling', 'Boxing', 'CrossFit', 'Hyrox')
  ),
  amount integer not null check (amount = 12000),
  currency_code text not null check (currency_code = 'AED'),
  status text not null default 'pending' check (
    status in ('pending', 'completed', 'failed', 'canceled')
  ),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create index if not exists sportlab_discipline_purchases_user_id_idx
  on public.sportlab_discipline_purchases (user_id);

create table if not exists public.sportlab_discipline_entitlements (
  user_id uuid not null references auth.users (id) on delete cascade,
  discipline text not null check (
    discipline in ('Muay Thai', 'BJJ', 'MMA', 'Wrestling', 'Boxing', 'CrossFit', 'Hyrox')
  ),
  purchase_id uuid not null references public.sportlab_discipline_purchases (id) on delete restrict,
  granted_at timestamptz not null default now(),
  primary key (user_id, discipline)
);

alter table public.sportlab_discipline_purchases enable row level security;
alter table public.sportlab_discipline_entitlements enable row level security;
