-- Products added by Sportlab users from a nutrition label when a barcode is not in any database.
-- Server-only: RLS is on with no policies, so only the service role (API routes) can read or write.
create table if not exists public.sportlab_custom_foods (
  barcode text primary key check (barcode ~ '^[0-9]{6,14}$'),
  name text not null check (char_length(name) between 2 and 80),
  brand text not null default '' check (char_length(brand) <= 60),
  kcal numeric not null check (kcal >= 0 and kcal <= 950),
  protein numeric not null check (protein >= 0 and protein <= 100),
  carbs numeric not null check (carbs >= 0 and carbs <= 100),
  fat numeric not null check (fat >= 0 and fat <= 100),
  serving_label text check (char_length(serving_label) <= 40),
  serving_g numeric check (serving_g > 0 and serving_g <= 3000),
  created_at timestamptz not null default now()
);
alter table public.sportlab_custom_foods enable row level security;
revoke all on public.sportlab_custom_foods from anon, authenticated;
