-- Two independent production defects found in the 2026-08-02 platform audit.
--
-- 1. REALTIME WAS NEVER ENABLED.
--    `subscribeBusinessBookings()` (src/lib/bookings.ts) is the app's only
--    realtime subscription and it drives the owner's calendar, clients list,
--    dashboard overview and growth panel. A live query showed the
--    `supabase_realtime` publication contained ZERO tables, so the
--    subscription silently never fired: those views only ever loaded on
--    mount and an owner watching their calendar never saw a new booking
--    appear. Nothing in the app errored - it just quietly went stale.
--
-- 2. GIFT-CARD SPEND LEFT NO LEDGER ENTRY.
--    `fulfill_order` decrements gift_cards.balance_minor directly. Only
--    issuance (fulfill_order) and admin overrides (/api/admin/gift-cards)
--    ever appended to gift_cards.history, so a customer spending £30 of a
--    £100 card produced a balance change with no record of what happened.
--    Money moving with no audit trail is the one thing a voucher ledger
--    exists to prevent.

-- ---------------------------------------------------------------------------
-- 1. Realtime publication
-- ---------------------------------------------------------------------------
-- Realtime still enforces RLS per subscriber, so adding a table here does not
-- widen read access: the owner's channel filters `business_id=eq.<own uid>`
-- and is backed by the "bookings business read" policy from 0001.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'bookings'
  ) then
    alter publication supabase_realtime add table public.bookings;
  end if;

  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'booking_slots'
  ) then
    alter publication supabase_realtime add table public.booking_slots;
  end if;
end
$$;

-- The subscription filters on business_id, which is NOT the primary key.
-- With the default replica identity Postgres only ships the key for
-- UPDATE/DELETE, so those events would arrive unfiltered-out (or not at all).
-- FULL ships the whole old row and makes the filter work on every event type.
alter table public.bookings      replica identity full;
alter table public.booking_slots replica identity full;


-- ---------------------------------------------------------------------------
-- 2. Gift-card redemption ledger
-- ---------------------------------------------------------------------------
-- A trigger rather than an edit to fulfill_order: this way EVERY balance
-- decrease is logged no matter which code path caused it (checkout today, an
-- in-person till redemption tomorrow, a manual fix), and the ledger cannot be
-- bypassed by forgetting to append in a new caller.
create or replace function public.log_gift_card_redemption()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_delta    integer := coalesce(old.balance_minor, 0) - coalesce(new.balance_minor, 0);
  v_order_id uuid;
begin
  -- Spends only. Top-ups and no-op updates are not redemptions.
  if v_delta <= 0 then
    return new;
  end if;

  -- The caller already wrote its own, richer entry inside this same UPDATE
  -- (the admin adjustment path does exactly that) - don't double-log it.
  if new.history is distinct from old.history then
    return new;
  end if;

  -- Which order is spending it. fulfill_order updates the card BEFORE it
  -- stamps the order as fulfilled, so the spending order is still the one
  -- holding a live reservation against this card.
  select o.id
    into v_order_id
    from public.orders o
   where o.benefit_reservation->>'giftCardId' = new.id::text
     and o.reservation_status = 'reserved'
   order by o.created_at desc
   limit 1;

  new.history := coalesce(new.history, '[]'::jsonb) || jsonb_build_object(
    'type',              'redeemed',
    'amountMinor',       v_delta,
    'balanceAfterMinor', new.balance_minor,
    'orderId',           v_order_id,
    'at',                (extract(epoch from now()) * 1000)::bigint
  );

  return new;
end;
$$;

drop trigger if exists gift_cards_log_redemption on public.gift_cards;
create trigger gift_cards_log_redemption
  before update of balance_minor on public.gift_cards
  for each row
  execute function public.log_gift_card_redemption();

-- Trigger functions are never called directly (0007 set this precedent).
revoke all on function public.log_gift_card_redemption() from public, anon, authenticated;
