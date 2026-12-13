-- Discount-code scoping (services + staff exclusions), concurrency-safe
-- promotion counters, and admin-curated partner offers ("Business Services").
--
-- Applied manually like 0008-0011 (db push is broken against this project):
--   npx supabase db query --linked -f supabase/migrations/0012_promo_scope_partner_offers.sql
--   npx supabase migration repair --status applied 0012
--
-- Re-runnable, same conventions as 0011: tables this migration owns are
-- dropped first; columns added to tables owned by earlier migrations use
-- "if not exists"; functions are create-or-replace.

-- ---------------------------------------------------------------------------
-- 1. Promotion scoping columns (promotions is owned by 0001).
--
-- eligible_service_ids: empty array = code works on every service. Mirrors the
-- existing eligible_product_ids semantics.
-- excluded_staff_ids: EXCLUDE list (owner decision 2026-07-29) - the code
-- applies to every staff member except those listed, so a stylist who doesn't
-- accept discounts can be opted out without touching anyone else.
-- ---------------------------------------------------------------------------
alter table public.promotions
  add column if not exists eligible_service_ids jsonb not null default '[]'::jsonb,
  add column if not exists excluded_staff_ids   jsonb not null default '[]'::jsonb;

-- Bookings can now redeem codes too.
alter table public.promotion_redemptions
  add column if not exists booking_id uuid references public.bookings(id) on delete set null;

-- Product orders live in Firestore whose document ids are NOT uuids; the
-- original uuid type would reject every product-checkout redemption.
alter table public.promotion_redemptions
  alter column order_id type text;


-- ---------------------------------------------------------------------------
-- 2. Concurrency-safe promotion counters.
--
-- The Firestore version did reserve/release/fulfil inside transactions; these
-- functions are the Postgres equivalent. All three lock the promotion row, so
-- two concurrent checkouts can never oversell a maximum_uses code.
--
-- SECURITY DEFINER + EXECUTE revoked from clients: only the service role
-- (API routes) may move the counters.
-- ---------------------------------------------------------------------------
create or replace function public.reserve_promotion(p_promotion uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_promo public.promotions%rowtype;
begin
  select * into v_promo from public.promotions where id = p_promotion for update;
  if not found or v_promo.status <> 'active' then
    return false;
  end if;
  if v_promo.maximum_uses is not null
     and v_promo.used_count + v_promo.reserved_count >= v_promo.maximum_uses then
    return false;
  end if;
  update public.promotions set reserved_count = reserved_count + 1 where id = p_promotion;
  return true;
end;
$$;

create or replace function public.release_promotion(p_promotion uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.promotions
     set reserved_count = greatest(reserved_count - 1, 0)
   where id = p_promotion;
$$;

-- Burns one use and records the redemption in ONE atomic statement.
-- p_from_reservation=true converts a prior reserve_promotion hold (product
-- checkout: reserve at session creation, redeem at fulfilment). false is the
-- direct path used by bookings, which have no reservation phase - capacity is
-- re-checked here so a raced-out code returns false instead of overselling.
create or replace function public.redeem_promotion(
  p_promotion        uuid,
  p_customer         uuid default null,
  p_order            text default null,
  p_booking          uuid default null,
  p_from_reservation boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_promo public.promotions%rowtype;
begin
  select * into v_promo from public.promotions where id = p_promotion for update;
  if not found then
    return false;
  end if;

  if p_from_reservation then
    update public.promotions
       set reserved_count = greatest(reserved_count - 1, 0),
           used_count     = used_count + 1
     where id = p_promotion;
  else
    if v_promo.status <> 'active'
       or (v_promo.maximum_uses is not null and v_promo.used_count >= v_promo.maximum_uses) then
      return false;
    end if;
    update public.promotions set used_count = used_count + 1 where id = p_promotion;
  end if;

  insert into public.promotion_redemptions (promotion_id, business_id, customer_id, order_id, booking_id)
  values (p_promotion, v_promo.business_id, p_customer, p_order, p_booking);
  return true;
end;
$$;

revoke all on function public.reserve_promotion(uuid)                             from public, anon, authenticated;
revoke all on function public.release_promotion(uuid)                             from public, anon, authenticated;
revoke all on function public.redeem_promotion(uuid, uuid, text, uuid, boolean)   from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 3. partner_offers - admin-curated "Business Services" (printing, SEO, web
-- design...) shown to business users, usually affiliate links that earn the
-- platform a commission. Click counts are the only tracking; the affiliate
-- network attributes the commission itself.
-- ---------------------------------------------------------------------------
drop table if exists public.partner_offers cascade;
create table public.partner_offers (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  description text,
  category    text,
  url         text not null,
  image_url   text,
  price_label text,
  sort_order  integer not null default 0,
  is_active   boolean not null default true,
  click_count integer not null default 0,
  extra       jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.partner_offers enable row level security;
create index partner_offers_active_idx on public.partner_offers (is_active, sort_order);

-- Businesses (any signed-in user) may read live offers; writes are
-- service-role only - the admin panel owns this catalogue.
create policy "partner_offers business read" on public.partner_offers
  for select to authenticated using (is_active);

create trigger partner_offers_touch_updated_at
  before update on public.partner_offers
  for each row execute function public.touch_updated_at();

-- Atomic click counter (PostgREST updates cannot express column = column + 1).
create or replace function public.increment_partner_offer_click(p_offer uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.partner_offers
     set click_count = click_count + 1
   where id = p_offer;
$$;

revoke all on function public.increment_partner_offer_click(uuid) from public, anon, authenticated;
