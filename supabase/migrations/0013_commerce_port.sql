-- Commerce port: the last Firestore surfaces (checkout orders, gift cards,
-- loyalty) move onto Supabase.
--
-- Firestore's runTransaction() around stock + benefit reservation becomes
-- three security-definer functions, mirroring 0004's booking functions:
-- supabase-js has no client-side transactions, so reserve / release / fulfil
-- must each be ONE database call or two concurrent checkouts can oversell
-- stock or double-spend a gift card. Unlike the Firestore version, the
-- promotion hold now lives INSIDE the same transaction (reserve_promotion and
-- friends are plpgsql functions in this database), so the JS-side
-- compensation dance in commerceServer.ts is gone.
--
-- jsonb payloads (order lines, quote, benefit_reservation, fulfillment) keep
-- their camelCase wire keys - they are stored request/response shapes, not
-- columns.

-- ---------------------------------------------------------------------------
-- 1. orders - columns the Firestore order docs carried that 0001 didn't model.
-- ---------------------------------------------------------------------------
alter table public.orders
  add column if not exists benefit_reservation    jsonb,
  add column if not exists reservation_status     text  not null default 'none',
  add column if not exists issued_gift_card_codes jsonb not null default '[]'::jsonb,
  add column if not exists extra                  jsonb not null default '{}'::jsonb;

alter table public.orders drop constraint if exists orders_reservation_status_check;
alter table public.orders add constraint orders_reservation_status_check
  check (reservation_status in ('none', 'reserved', 'released', 'fulfilled'));

-- ---------------------------------------------------------------------------
-- 2. gift_cards - in Firestore the sha256(code) WAS the document id. Postgres
-- ids are uuids, so the hash gets its own unique column (checkout redemption
-- looks cards up by it), plus the balance-adjustment history and the order
-- that issued the card.
-- ---------------------------------------------------------------------------
alter table public.gift_cards
  add column if not exists code_hash text,
  add column if not exists order_id  text,
  add column if not exists history   jsonb not null default '[]'::jsonb;

create unique index if not exists gift_cards_code_hash_idx
  on public.gift_cards (code_hash) where code_hash is not null;

-- ---------------------------------------------------------------------------
-- 3. businesses.trust_state - re-state the widened value set (0001 shipped
-- with pending/verified/rejected; the app writes contact_pending /
-- evidence_pending and admin review can suspend). Idempotent either way.
-- ---------------------------------------------------------------------------
alter table public.businesses drop constraint if exists businesses_trust_state_check;
alter table public.businesses add constraint businesses_trust_state_check
  check (trust_state in ('pending', 'contact_pending', 'evidence_pending',
                         'verified', 'rejected', 'suspended'));

-- ---------------------------------------------------------------------------
-- 4. reserve_checkout - idempotent, conflict-checked order creation.
--
-- p_order keys are public.orders column names (id supplied by the caller so
-- it can double as the Stripe idempotency key). Locks every product row,
-- re-checks stock, takes the stock / gift-card / loyalty / promotion holds,
-- and inserts the order - all or nothing.
--
-- Replay contract: if an order with the same idempotency_key already exists
-- it is returned UNCHANGED - the caller detects the replay by comparing the
-- returned id with the one it generated. A concurrent duplicate that slips
-- past the initial select dies on the orders_idempotency_idx unique index,
-- rolling back its own holds with it.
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
    if not public.reserve_promotion((v_benefit->>'promotionId')::uuid) then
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

  -- jsonb_populate_record yields NULL (not the column default) for any key
  -- the payload omits, so the not-null defaults are merged UNDER p_order.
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
-- 5. release_order_reservation - gives every hold back and cancels the order.
-- A no-op unless the order is currently 'reserved', so webhook retries and the
-- checkout route's catch-all compensation can call it blindly.
-- ---------------------------------------------------------------------------
create or replace function public.release_order_reservation(
  p_order          uuid,
  p_payment_status text default 'failed'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_line  jsonb;
begin
  select * into v_order from public.orders where id = p_order for update;
  if not found or v_order.reservation_status <> 'reserved' then
    return;
  end if;

  for v_line in select * from jsonb_array_elements(v_order.lines) loop
    if v_line->>'kind' = 'physical' then
      update public.products
         set stock_reserved = greatest(stock_reserved - (v_line->>'quantity')::integer, 0)
       where id = (v_line->>'productId')::uuid;
    end if;
  end loop;

  if v_order.benefit_reservation->>'type' = 'promotion' then
    perform public.release_promotion((v_order.benefit_reservation->>'promotionId')::uuid);
  elsif v_order.benefit_reservation->>'type' = 'gift_card' then
    update public.gift_cards
       set reserved_minor = greatest(reserved_minor - coalesce((v_order.quote->>'benefitMinor')::integer, 0), 0)
     where id = (v_order.benefit_reservation->>'giftCardId')::uuid;
  elsif v_order.benefit_reservation->>'type' = 'loyalty' then
    update public.loyalty_accounts
       set reserved_points = greatest(reserved_points - coalesce((v_order.benefit_reservation->>'points')::integer, 0), 0)
     where id = (v_order.benefit_reservation->>'loyaltyAccountId')::uuid;
  end if;

  update public.orders
     set reservation_status = 'released',
         payment_status     = p_payment_status,
         order_status       = 'cancelled'
   where id = p_order;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. fulfill_order - converts the reservation into the sale.
--
-- Decrements real stock, issues purchased gift cards (p_gift_cards is an
-- array of {code, codeHash, maskedCode, amountMinor} the caller pre-generated
-- - Postgres shouldn't be minting secrets the app then has to re-derive),
-- settles the benefit (including the promotion redemption row, via
-- redeem_promotion's from-reservation path), awards loyalty points, and marks
-- the order paid. Idempotent: an already-paid order is returned unchanged and
-- no cards are re-issued.
--
-- The plain codes end up ONLY on orders.issued_gift_card_codes (shown once on
-- the success page, exactly as the Firestore version did); the gift_cards
-- rows store the hash.
-- ---------------------------------------------------------------------------
create or replace function public.fulfill_order(
  p_order          uuid,
  p_payment_intent text  default null,
  p_gift_cards     jsonb default '[]'::jsonb
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order  public.orders;
  v_line   jsonb;
  v_card   jsonb;
  v_codes  jsonb  := '[]'::jsonb;
  v_earn   integer;
  v_now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  select * into v_order from public.orders where id = p_order for update;
  if not found then
    raise exception 'Order not found.';
  end if;
  if v_order.payment_status = 'paid' or v_order.order_status = 'processing' then
    return v_order;
  end if;
  if v_order.reservation_status <> 'reserved' then
    raise exception 'Order reservation is no longer active.';
  end if;

  for v_line in select * from jsonb_array_elements(v_order.lines) loop
    if v_line->>'kind' = 'physical' then
      update public.products
         set stock          = stock - (v_line->>'quantity')::integer,
             stock_reserved = greatest(stock_reserved - (v_line->>'quantity')::integer, 0)
       where id = (v_line->>'productId')::uuid;
    end if;
  end loop;

  for v_card in select * from jsonb_array_elements(p_gift_cards) loop
    insert into public.gift_cards
      (business_id, currency, code_hash, masked_code, initial_balance_minor,
       balance_minor, reserved_minor, status, purchaser_id, owner_id,
       recipient_name, recipient_email, message, order_id, expires_at, history)
    values
      (v_order.business_id,
       coalesce(v_order.quote->>'currency', 'GBP'),
       v_card->>'codeHash',
       v_card->>'maskedCode',
       (v_card->>'amountMinor')::integer,
       (v_card->>'amountMinor')::integer,
       0, 'active',
       v_order.customer_id, v_order.customer_id,
       coalesce(v_order.fulfillment->'recipient'->>'name', ''),
       coalesce(v_order.fulfillment->'recipient'->>'email', ''),
       coalesce(v_order.fulfillment->'recipient'->>'message', ''),
       p_order::text,
       v_now_ms + 365 * 24 * 60 * 60 * 1000::bigint,
       jsonb_build_array(jsonb_build_object(
         'type', 'issued',
         'amountMinor', (v_card->>'amountMinor')::integer,
         'at', v_now_ms)));
    v_codes := v_codes || to_jsonb(v_card->>'code');
  end loop;

  if v_order.benefit_reservation->>'type' = 'promotion' then
    perform public.redeem_promotion(
      (v_order.benefit_reservation->>'promotionId')::uuid,
      v_order.customer_id,
      p_order::text,
      null,
      true);
  elsif v_order.benefit_reservation->>'type' = 'gift_card' then
    update public.gift_cards
       set reserved_minor = greatest(reserved_minor - coalesce((v_order.quote->>'benefitMinor')::integer, 0), 0),
           balance_minor  = balance_minor - coalesce((v_order.quote->>'benefitMinor')::integer, 0),
           status         = case when balance_minor - coalesce((v_order.quote->>'benefitMinor')::integer, 0) > 0
                                 then 'active' else 'redeemed' end
     where id = (v_order.benefit_reservation->>'giftCardId')::uuid;
  elsif v_order.benefit_reservation->>'type' = 'loyalty' then
    update public.loyalty_accounts
       set points          = points - coalesce((v_order.benefit_reservation->>'points')::integer, 0),
           reserved_points = greatest(reserved_points - coalesce((v_order.benefit_reservation->>'points')::integer, 0), 0)
     where id = (v_order.benefit_reservation->>'loyaltyAccountId')::uuid;
  end if;

  v_earn := coalesce((v_order.quote->>'loyaltyPointsToEarn')::integer, 0);
  if v_earn > 0 and v_order.customer_id is not null then
    perform public.award_loyalty_points(
      v_order.business_id, v_order.customer_id, v_earn,
      coalesce(v_order.quote->>'currency', 'GBP'));
  end if;

  update public.orders
     set payment_status           = 'paid',
         order_status             = 'processing',
         reservation_status       = 'fulfilled',
         stripe_payment_intent_id = p_payment_intent,
         issued_gift_card_codes   = v_codes
   where id = p_order
  returning * into v_order;

  return v_order;
end;
$$;

-- Service-role only: called from trusted API routes that have already done
-- their own authorization checks.
revoke all on function public.reserve_checkout(jsonb)                    from public, anon, authenticated;
revoke all on function public.release_order_reservation(uuid, text)      from public, anon, authenticated;
revoke all on function public.fulfill_order(uuid, text, jsonb)           from public, anon, authenticated;
