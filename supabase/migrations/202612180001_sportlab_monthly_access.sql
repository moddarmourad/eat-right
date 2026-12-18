-- Disciplines become monthly: AED 50 buys 30 days. Ziina has no recurring billing, so each
-- payment extends access by 30 days from whichever is later, now or the current expiry.
alter table public.sportlab_discipline_purchases
  drop constraint if exists sportlab_discipline_purchases_amount_check;
alter table public.sportlab_discipline_purchases
  add constraint sportlab_discipline_purchases_amount_check check (amount in (5000, 12000));

alter table public.sportlab_discipline_entitlements
  add column if not exists expires_at timestamptz;

-- Marks a purchase paid and extends access, once per purchase even if the webhook and the
-- in-app check both arrive. Returns the new expiry, or null if it was already applied.
create or replace function public.sportlab_grant_month(p_purchase uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_discipline text;
  v_expiry timestamptz;
begin
  update sportlab_discipline_purchases
     set status = 'completed', paid_at = now()
   where id = p_purchase and status <> 'completed'
   returning user_id, discipline into v_user, v_discipline;
  if v_user is null then
    return null;
  end if;

  insert into sportlab_discipline_entitlements as e (user_id, discipline, purchase_id, granted_at, expires_at)
  values (v_user, v_discipline, p_purchase, now(), now() + interval '30 days')
  on conflict (user_id, discipline) do update
    set purchase_id = excluded.purchase_id,
        granted_at = now(),
        expires_at = greatest(coalesce(e.expires_at, now()), now()) + interval '30 days'
  returning expires_at into v_expiry;
  return v_expiry;
end;
$$;

revoke all on function public.sportlab_grant_month(uuid) from public, anon, authenticated;
grant execute on function public.sportlab_grant_month(uuid) to service_role;
