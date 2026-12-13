-- 0066: fixes from the 2026-12-06 audit (docs: the r51 audit report).
--
-- Idempotent and additive: functions are CREATE OR REPLACE, the one new table
-- is CREATE TABLE IF NOT EXISTS, policies are DROP POLICY IF EXISTS + CREATE.
-- No row is changed or deleted. Safe to run twice.
--
-- The app keeps working BEFORE this runs: every new function is called with a
-- fallback to the old behaviour when the function is missing (PGRST202).
-- What only becomes atomic once this has run is listed per section.
--
-- Order: needs 0013 (commerce), 0012 (promotions), 0011 (offers), 0010
-- (seats), 0004 (create_booking) and 0044 (token_fresh).
--
--   1. cancel_paid_order ............ M4 + L7 (all benefits back, once)
--   2. promotion holds .............. M1 (per-customer limit under the lock)
--   3. reserve_checkout ............. M1 (uses 2 for orders)
--   4. create_booking_capped ........ L1 (Bronze monthly allowance, atomic)
--   5. offer quota .................. L2 + M2 (create/renew under one lock)
--   6. reserve_staff_seat ........... L2 (team limit, atomic)
--   7. purchase_offer_voucher ....... M5 (only an ACTIVE offer is sold)
--   8. clients policies, redeem_voucher  L6 (+ L9: staff may redeem)

do $$
begin
  if to_regprocedure('public.token_fresh()') is null then
    raise exception '0066: public.token_fresh() is missing - run 0044 first';
  end if;
  if to_regprocedure('public.create_booking(jsonb)') is null then
    raise exception '0066: public.create_booking(jsonb) is missing - run 0004 first';
  end if;
end $$;


-- ---------------------------------------------------------------------------
-- 1. cancel_paid_order (M4, L7)
--
-- A business cancelling a PAID order used to refund the card and restock,
-- but the gift-card balance, loyalty points or discount use the order spent
-- were never given back, the points it earned were kept, and two clicks at
-- once restocked twice. Now ONE call, under the order's row lock, refusing a
-- second cancel:
--   * physical stock back;
--   * the benefit the order spent back (gift-card balance, loyalty points,
--     or one discount use + its redemption row);
--   * the loyalty points the order earned taken back (never below what is
--     held for a checkout in progress, never below zero);
--   * when the payment was refunded (p_refund not null), gift cards the
--     order ISSUED are suspended;
--   * order_status = 'cancelled'.
-- The Stripe refund happens in the app BEFORE this (idempotency key per
-- order), so a refused refund leaves the order untouched.
-- ---------------------------------------------------------------------------
create or replace function public.cancel_paid_order(
  p_order    uuid,
  p_business uuid,
  p_refund   jsonb default null
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order   public.orders;
  v_line    jsonb;
  v_benefit jsonb;
  v_minor   integer;
  v_points  integer;
  v_earn    integer;
  v_now_ms  bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  select * into v_order from public.orders
   where id = p_order and business_id = p_business
   for update;
  if not found then
    raise exception 'order_not_found';
  end if;
  if v_order.order_status = 'cancelled' then
    raise exception 'order_already_cancelled';
  end if;
  if v_order.reservation_status <> 'fulfilled' and v_order.payment_status <> 'paid' then
    raise exception 'order_not_paid';
  end if;

  for v_line in select * from jsonb_array_elements(coalesce(v_order.lines, '[]'::jsonb)) loop
    if v_line->>'kind' = 'physical' then
      update public.products
         set stock = stock + coalesce((v_line->>'quantity')::integer, 0)
       where id = (v_line->>'productId')::uuid
         and business_id = v_order.business_id;
    end if;
  end loop;

  v_benefit := coalesce(v_order.benefit_reservation, '{}'::jsonb);
  v_minor   := coalesce((v_order.quote->>'benefitMinor')::integer, 0);
  if v_benefit->>'type' = 'gift_card' and v_minor > 0 then
    -- A balance INCREASE: the 0015 ledger trigger ignores it, so the entry is
    -- written here.
    update public.gift_cards
       set balance_minor = balance_minor + v_minor,
           status = case when status = 'redeemed' and (expires_at is null or expires_at > v_now_ms)
                         then 'active' else status end,
           history = coalesce(history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
             'type', 'refunded', 'amountMinor', v_minor, 'orderId', p_order::text, 'at', v_now_ms))
     where id = (v_benefit->>'giftCardId')::uuid;
  elsif v_benefit->>'type' = 'loyalty' then
    v_points := coalesce((v_benefit->>'points')::integer, 0);
    if v_points > 0 then
      update public.loyalty_accounts
         set points = points + v_points
       where id = (v_benefit->>'loyaltyAccountId')::uuid;
    end if;
  elsif v_benefit->>'type' = 'promotion' then
    update public.promotions
       set used_count = greatest(used_count - 1, 0)
     where id = (v_benefit->>'promotionId')::uuid;
    delete from public.promotion_redemptions
     where promotion_id = (v_benefit->>'promotionId')::uuid
       and order_id::text = p_order::text;
  end if;

  v_earn := coalesce((v_order.quote->>'loyaltyPointsToEarn')::integer, 0);
  if v_earn > 0 and v_order.customer_id is not null then
    update public.loyalty_accounts
       set points = greatest(points - v_earn, reserved_points, 0)
     where business_id = v_order.business_id
       and customer_id = v_order.customer_id;
  end if;

  if p_refund is not null then
    update public.gift_cards
       set status = 'suspended',
           history = coalesce(history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
             'type', 'suspended', 'reason', 'order_refunded', 'orderId', p_order::text, 'at', v_now_ms))
     where order_id::text = p_order::text
       and status = 'active';
  end if;

  update public.orders
     set order_status = 'cancelled',
         extra = coalesce(extra, '{}'::jsonb)
                 || jsonb_build_object('cancelledAt', v_now_ms, 'benefitsRestored', true)
                 || case when p_refund is not null
                         then jsonb_build_object('cancellationRefund', p_refund)
                         else '{}'::jsonb end
   where id = p_order
  returning * into v_order;

  return v_order;
end;
$$;



-- ---------------------------------------------------------------------------
-- 2. Per-customer discount limit under the promotion's row lock (M1)
--
-- assertPerCustomerLimit counted only COMPLETED redemptions, outside any
-- lock, so three unpaid checkouts (or parallel bookings) with a
-- one-per-customer code all passed. A HOLD is now recorded under the
-- promotion's row lock when capacity is reserved, and the limit counts
-- redemptions + live holds:
--   * a hold whose ref is an ORDER counts while that order is 'reserved'
--     (fulfilled orders count through their redemption row instead,
--     released ones not at all);
--   * a hold whose ref is a BOOKING counts until the booking's redemption
--     row exists, or for 15 minutes at most (the booking request reserves,
--     creates and redeems within one call).
-- ---------------------------------------------------------------------------
create table if not exists public.promotion_holds (
  promotion_id uuid        not null references public.promotions(id) on delete cascade,
  customer_id  uuid        not null,
  ref          text        not null,
  created_at   timestamptz not null default now(),
  primary key (promotion_id, ref)
);
create index if not exists promotion_holds_customer_idx on public.promotion_holds (promotion_id, customer_id);
alter table public.promotion_holds enable row level security;
-- No policies: service role only.

create or replace function public.promotion_customer_uses(p_promotion uuid, p_customer uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select (
    (select count(*) from public.promotion_redemptions r
      where r.promotion_id = p_promotion and r.customer_id = p_customer)
    +
    (select count(*) from public.promotion_holds h
      where h.promotion_id = p_promotion
        and h.customer_id = p_customer
        and not exists (select 1 from public.promotion_redemptions r
                         where r.promotion_id = p_promotion
                           and (r.order_id::text = h.ref or r.booking_id::text = h.ref))
        and (exists (select 1 from public.orders o
                      where o.id::text = h.ref and o.reservation_status = 'reserved')
             or (not exists (select 1 from public.orders o where o.id::text = h.ref)
                 and h.created_at > now() - interval '15 minutes')))
  )::integer;
$$;

-- 'ok' | 'unavailable' (inactive / sold out) | 'customer_limit'
create or replace function public.reserve_promotion_for_customer(
  p_promotion uuid,
  p_customer  uuid,
  p_ref       text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_promo public.promotions%rowtype;
begin
  select * into v_promo from public.promotions where id = p_promotion for update;
  if not found or v_promo.status <> 'active' then
    return 'unavailable';
  end if;
  if v_promo.expires_at is not null and v_promo.expires_at <= (extract(epoch from now()) * 1000)::bigint then
    return 'unavailable';
  end if;
  if v_promo.maximum_uses is not null
     and v_promo.used_count + v_promo.reserved_count >= v_promo.maximum_uses then
    return 'unavailable';
  end if;
  if p_customer is not null and v_promo.per_customer_limit is not null
     and public.promotion_customer_uses(p_promotion, p_customer) >= v_promo.per_customer_limit then
    return 'customer_limit';
  end if;

  -- Tidy old holds of this promotion (they no longer count anyway).
  delete from public.promotion_holds
   where promotion_id = p_promotion and created_at < now() - interval '3 days';

  update public.promotions set reserved_count = reserved_count + 1 where id = p_promotion;
  if p_customer is not null and p_ref is not null then
    insert into public.promotion_holds (promotion_id, customer_id, ref)
    values (p_promotion, p_customer, p_ref)
    on conflict (promotion_id, ref) do nothing;
  end if;
  return 'ok';
end;
$$;

-- Gives a booking's hold back (the booking was not created).
create or replace function public.release_promotion_hold(p_promotion uuid, p_ref text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.promotion_holds where promotion_id = p_promotion and ref = p_ref;
  perform public.release_promotion(p_promotion);
end;
$$;



-- ---------------------------------------------------------------------------
-- 3. reserve_checkout (M1) - 0013's function, with the promotion hold taken
-- through reserve_promotion_for_customer (customer + order id), so parallel
-- unpaid checkouts with a one-per-customer code cannot all pass. Everything
-- else is 0013 unchanged.
-- ---------------------------------------------------------------------------
create or replace function public.reserve_checkout(p_order jsonb)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing      public.orders;
  v_new           public.orders;
  v_line          jsonb;
  v_product       public.products%rowtype;
  v_gift          public.gift_cards%rowtype;
  v_loyalty       public.loyalty_accounts%rowtype;
  v_benefit       jsonb  := p_order->'benefit_reservation';
  v_benefit_minor integer := coalesce((p_order->'quote'->>'benefitMinor')::integer, 0);
  v_promo_result  text;
begin
  if (p_order->>'id') is null then
    raise exception 'reserve_checkout requires an id';
  end if;

  select * into v_existing from public.orders
   where idempotency_key = p_order->>'idempotency_key';
  if found then
    return v_existing;
  end if;

  for v_line in select * from jsonb_array_elements(p_order->'lines') loop
    select * into v_product from public.products
     where id = (v_line->>'productId')::uuid
       and business_id = (p_order->>'business_id')::uuid
     for update;
    if not found or v_product.active is not true then
      raise exception '% is no longer available in the requested quantity.', v_line->>'name';
    end if;
    if v_product.kind = 'physical' then
      if v_product.stock - v_product.stock_reserved < (v_line->>'quantity')::integer then
        raise exception '% is no longer available in the requested quantity.', v_line->>'name';
      end if;
      update public.products
         set stock_reserved = stock_reserved + (v_line->>'quantity')::integer
       where id = v_product.id;
    end if;
  end loop;

  if v_benefit->>'type' = 'promotion' then
    v_promo_result := public.reserve_promotion_for_customer(
      (v_benefit->>'promotionId')::uuid,
      nullif(p_order->>'customer_id', '')::uuid,
      p_order->>'id');
    if v_promo_result = 'customer_limit' then
      raise exception 'You have already used this promotion the maximum number of times.';
    elsif v_promo_result <> 'ok' then
      raise exception 'This promotion is no longer available.';
    end if;
  elsif v_benefit->>'type' = 'gift_card' then
    select * into v_gift from public.gift_cards
     where id = (v_benefit->>'giftCardId')::uuid for update;
    if not found or v_gift.status <> 'active'
       or v_gift.balance_minor - v_gift.reserved_minor < v_benefit_minor then
      raise exception 'This gift-card balance is no longer available.';
    end if;
    update public.gift_cards
       set reserved_minor = reserved_minor + v_benefit_minor
     where id = v_gift.id;
  elsif v_benefit->>'type' = 'loyalty' then
    select * into v_loyalty from public.loyalty_accounts
     where id = (v_benefit->>'loyaltyAccountId')::uuid for update;
    if not found or v_loyalty.status <> 'active'
       or v_loyalty.points - v_loyalty.reserved_points < (v_benefit->>'points')::integer then
      raise exception 'This loyalty balance is no longer available.';
    end if;
    update public.loyalty_accounts
       set reserved_points = reserved_points + (v_benefit->>'points')::integer
     where id = v_loyalty.id;
  end if;

  insert into public.orders
  select (jsonb_populate_record(null::public.orders,
          jsonb_build_object(
            'created_at', now(),
            'updated_at', now(),
            'reservation_status', 'reserved',
            'issued_gift_card_codes', '[]'::jsonb,
            'extra', '{}'::jsonb
          ) || p_order)).*
  returning * into v_new;

  return v_new;
end;
$$;



-- ---------------------------------------------------------------------------
-- 4. create_booking_capped (L1)
--
-- The Bronze monthly allowance was "count, then insert", so five parallel
-- bookings at 49/50 all got in. This takes a per-business advisory lock,
-- counts as bookingsThisMonth does (src/lib/bookingServer.ts) PLUS fresh
-- unpaid holds (a card/deposit booking in its 30-minute payment window -
-- otherwise parallel deposit bookings would all pass and exceed once paid),
-- and only then calls create_booking. Raises 'plan_limit_reached'.
-- ---------------------------------------------------------------------------
create or replace function public.create_booking_capped(
  p_booking        jsonb,
  p_limit          integer,
  p_month_start_ms bigint,
  p_pending_ttl_ms bigint default 1800000
)
returns public.bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business uuid   := (p_booking->>'business_id')::uuid;
  v_now_ms   bigint := (extract(epoch from now()) * 1000)::bigint;
  v_used     integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('plan-bookings:' || v_business::text, 0));
  select count(*) into v_used
    from public.bookings b
   where b.business_id = v_business
     and b.created_at >= p_month_start_ms
     and b.status <> 'cancelled'
     and (coalesce(b.payment_status, '') not in ('pending', 'processing', 'failed')
          or (b.payment_status in ('pending', 'processing') and b.created_at > v_now_ms - p_pending_ttl_ms));
  if p_limit is not null and v_used >= p_limit then
    raise exception 'plan_limit_reached';
  end if;
  return public.create_booking(p_booking);
end;
$$;



-- ---------------------------------------------------------------------------
-- 5. Monthly offer quota, created AND renewed under one lock (L2, M2)
--
-- Uses this month = offers created since the 1st + renewals since the 1st
-- (each renewal appends its time to extra.renewedAtMs). A renewal while the
-- offer is still live tops it up to at most now + the plan's days (no
-- stacking past that); the app passes the new expiry.
-- ---------------------------------------------------------------------------
create or replace function public.offers_used_this_month(p_business uuid, p_month_start_ms bigint)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select (
    (select count(*) from public.special_offers
      where business_id = p_business
        and created_at >= to_timestamp(p_month_start_ms / 1000.0))
    +
    (select count(*) from public.special_offers o,
            jsonb_array_elements_text(
              case when jsonb_typeof(o.extra->'renewedAtMs') = 'array' then o.extra->'renewedAtMs' else '[]'::jsonb end) r(at)
      where o.business_id = p_business
        and r.at ~ '^[0-9]{1,15}$'
        and r.at::bigint >= p_month_start_ms)
  )::integer;
$$;

create or replace function public.create_offer_within_quota(
  p_business       uuid,
  p_offer          jsonb,
  p_quota          integer,
  p_month_start_ms bigint
)
returns public.special_offers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new public.special_offers;
begin
  perform pg_advisory_xact_lock(hashtextextended('offer-quota:' || p_business::text, 0));
  if p_quota is not null and public.offers_used_this_month(p_business, p_month_start_ms) >= p_quota then
    raise exception 'offer_quota_reached';
  end if;
  insert into public.special_offers
    (business_id, title, description, original_price, discounted_price, currency, offer_type,
     services, quantity, sold, is_flash_sale, session_count, image_url, status, expires_at, extra)
  values
    (p_business,
     p_offer->>'title',
     p_offer->>'description',
     (p_offer->>'original_price')::numeric,
     (p_offer->>'discounted_price')::numeric,
     coalesce(p_offer->>'currency', 'GBP'),
     coalesce(p_offer->>'offer_type', 'services'),
     coalesce(p_offer->'services', '[]'::jsonb),
     nullif(p_offer->>'quantity', '')::integer,
     0,
     coalesce((p_offer->>'is_flash_sale')::boolean, false),
     nullif(p_offer->>'session_count', '')::integer,
     nullif(p_offer->>'image_url', ''),
     'active',
     p_offer->>'expires_at',
     coalesce(p_offer->'extra', '{}'::jsonb))
  returning * into v_new;
  return v_new;
end;
$$;

create or replace function public.renew_offer_within_quota(
  p_offer          uuid,
  p_business       uuid,
  p_expires_at     text,
  p_quota          integer,
  p_month_start_ms bigint
)
returns public.special_offers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row    public.special_offers;
  v_now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('offer-quota:' || p_business::text, 0));
  if p_quota is not null and public.offers_used_this_month(p_business, p_month_start_ms) >= p_quota then
    raise exception 'offer_quota_reached';
  end if;
  update public.special_offers
     set status = 'active',
         expires_at = p_expires_at,
         extra = coalesce(extra, '{}'::jsonb) || jsonb_build_object(
           'renewedAtMs',
           (case when jsonb_typeof(extra->'renewedAtMs') = 'array' then extra->'renewedAtMs' else '[]'::jsonb end)
             || to_jsonb(v_now_ms))
   where id = p_offer and business_id = p_business
  returning * into v_row;
  if not found then
    raise exception 'offer_not_found';
  end if;
  return v_row;
end;
$$;



-- ---------------------------------------------------------------------------
-- 6. reserve_staff_seat (L2) - the team limit, counted and taken under one
-- per-business lock. +1 for the owner, as in /api/invite-staff.
-- ---------------------------------------------------------------------------
create or replace function public.reserve_staff_seat(
  p_business uuid,
  p_invite   uuid,
  p_limit    integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('staff-seats:' || p_business::text, 0));
  if p_limit is not null and public.billable_seat_count(p_business) + 1 >= p_limit then
    return false;
  end if;
  insert into public.business_seats (business_id, invite_id, status)
  values (p_business, p_invite, 'pending');
  return true;
end;
$$;



-- ---------------------------------------------------------------------------
-- 7. purchase_offer_voucher (M5) - 0011's function, refusing an offer that
-- is no longer ACTIVE (archived, expired, unpublished) with the same
-- "no longer exists" message the app already refunds on.
-- ---------------------------------------------------------------------------
create or replace function public.purchase_offer_voucher(
  p_session_id text,
  p_offer uuid,
  p_customer uuid,
  p_customer_name text,
  p_customer_email text,
  p_amount numeric,
  p_code text,
  p_expires_at text
) returns public.vouchers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_offer public.special_offers%rowtype;
  v_voucher public.vouchers%rowtype;
  v_sessions integer;
begin
  select * into v_voucher from public.vouchers where stripe_session_id = p_session_id;
  if found then
    return v_voucher;
  end if;

  select * into v_offer from public.special_offers where id = p_offer for update;
  if not found or v_offer.status <> 'active' then
    raise exception 'This offer no longer exists.';
  end if;
  if v_offer.quantity is not null and v_offer.sold >= v_offer.quantity then
    raise exception 'This offer is sold out.';
  end if;

  v_sessions := case when v_offer.offer_type = 'package' and coalesce(v_offer.session_count, 0) > 0
                     then v_offer.session_count else null end;

  insert into public.vouchers (
    offer_id, offer_title, business_id, business_name,
    customer_id, customer_name, customer_email,
    code, amount_paid, original_price, status, stripe_session_id,
    purchased_at, expires_at, sessions_total, sessions_remaining
  )
  select
    v_offer.id, v_offer.title, v_offer.business_id,
    coalesce(b.business_name, b.company_name, ''),
    p_customer, p_customer_name, p_customer_email,
    p_code, p_amount, v_offer.original_price, 'valid', p_session_id,
    (extract(epoch from now()) * 1000)::bigint, p_expires_at, v_sessions, v_sessions
  from public.businesses b where b.id = v_offer.business_id
  returning * into v_voucher;

  update public.special_offers set sold = sold + 1 where id = p_offer;
  return v_voucher;
end;
$$;



-- ---------------------------------------------------------------------------
-- 8. Session floor on the clients WRITE policies and on redeem_voucher (L6)
--
-- 0046 floored only the clients READ policy; a token minted before the
-- account's floor (sessions_not_before) could still insert/update/delete
-- the business's clients through the Data API, and call redeem_voucher.
-- ---------------------------------------------------------------------------
drop policy if exists "clients owner insert" on public.clients;
drop policy if exists "clients owner update" on public.clients;
drop policy if exists "clients owner delete" on public.clients;
create policy "clients owner insert" on public.clients for insert to authenticated
  with check (public.is_business_owner(business_id) and (select public.token_fresh()));
create policy "clients owner update" on public.clients for update to authenticated
  using (public.is_business_owner(business_id) and (select public.token_fresh()))
  with check (public.is_business_owner(business_id) and (select public.token_fresh()));
create policy "clients owner delete" on public.clients for delete to authenticated
  using (public.is_business_owner(business_id) and (select public.token_fresh()));

-- redeem_voucher: the app now redeems through /api/vouchers/redeem (owner or
-- staff with an active seat). The RPC stays for any old browser tab still
-- calling it: it runs as owner (so it works without UPDATE grants, as on
-- Neon today), checks the caller is the business owner or active staff, and
-- refuses a stale token.
create or replace function public.redeem_voucher(p_code text, p_business uuid)
returns public.vouchers
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.vouchers;
  v_uid uuid := auth.uid();
  v_now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  if v_uid is null or not (select public.token_fresh()) then
    raise exception 'voucher_not_found';
  end if;
  if v_uid <> p_business and not exists (
       select 1 from public.business_seats s
        where s.business_id = p_business and s.staff_profile_id = v_uid and s.status = 'active') then
    raise exception 'voucher_not_found';
  end if;

  update public.vouchers
     set
       sessions_remaining = case
                              when sessions_total is not null
                                then greatest(0, coalesce(sessions_remaining, sessions_total) - 1)
                              else sessions_remaining end,
       status = case
                  when sessions_total is not null then
                    case when greatest(0, coalesce(sessions_remaining, sessions_total) - 1) = 0
                         then 'redeemed' else 'valid' end
                  else 'redeemed'
                end,
       redeemed_at = v_now_ms
   where code = p_code
     and business_id = p_business
     and status = 'valid'
     and (nullif(expires_at, '') is null or nullif(expires_at, '')::timestamptz > now())
     and (sessions_total is null or coalesce(sessions_remaining, sessions_total) > 0)
   returning * into v;

  if found then
    return v;
  end if;

  select * into v from public.vouchers where code = p_code and business_id = p_business;
  if not found then
    raise exception 'voucher_not_found';
  elsif v.status = 'redeemed' then
    raise exception 'voucher_already_redeemed:%', coalesce(v.redeemed_at, 0);
  elsif nullif(v.expires_at, '') is not null and v.expires_at::timestamptz <= now() then
    raise exception 'voucher_expired';
  else
    raise exception 'voucher_not_redeemable';
  end if;
end;
$$;



-- ---------------------------------------------------------------------------
-- Privileges. Roles differ between databases (Supabase: anon; Neon Data
-- API: anonymous), so each is touched only if it exists. Everything above
-- is service-role only, except redeem_voucher (signed-in callers).
-- ---------------------------------------------------------------------------
do $$
declare
  f text;
  r text;
begin
  foreach f in array array[
    'public.cancel_paid_order(uuid, uuid, jsonb)',
    'public.promotion_customer_uses(uuid, uuid)',
    'public.reserve_promotion_for_customer(uuid, uuid, text)',
    'public.release_promotion_hold(uuid, text)',
    'public.reserve_checkout(jsonb)',
    'public.create_booking_capped(jsonb, integer, bigint, bigint)',
    'public.offers_used_this_month(uuid, bigint)',
    'public.create_offer_within_quota(uuid, jsonb, integer, bigint)',
    'public.renew_offer_within_quota(uuid, uuid, text, integer, bigint)',
    'public.reserve_staff_seat(uuid, uuid, integer)',
    'public.purchase_offer_voucher(text, uuid, uuid, text, text, numeric, text, text)',
    'public.redeem_voucher(text, uuid)'
  ] loop
    execute format('revoke all on function %s from public', f);
    foreach r in array array['anon', 'anonymous', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on function %s from %I', f, r);
      end if;
    end loop;
  end loop;

  foreach r in array array['anon', 'anonymous', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.promotion_holds from %I', r);
    end if;
  end loop;

  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.redeem_voucher(text, uuid) to authenticated;
  end if;
end $$;
