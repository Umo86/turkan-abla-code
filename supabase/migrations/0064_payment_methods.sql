-- 0064: no commission, one set of plans everywhere, and "How will your
-- customers pay?" (owner decision, 5 Dec 2026).
--
-- Turkan Abla now earns only from the plans it sells to businesses (Bronze
-- free, Silver, Gold - the same in the UK, Europe and Turkey, billed in GBP)
-- and never from their customers. Customers' card payments go to the
-- business's OWN Stripe account (Stripe Connect, owner-controlled), with no
-- application fee. This migration adds what the code needs for that:
--
--   1. public.businesses.payment_methods  'cash' | 'card' | 'both'
--        How the business's customers pay (asked during onboarding,
--        changeable in the dashboard). Default 'cash'.
--        BACKFILL (only on the run that ADDS the column, so a later re-run
--        never overwrites an owner's choice):
--          a Stripe Connect account with charges enabled  -> 'both'
--            (it already takes card deposits; it keeps doing so, and keeps
--             pay-at-the-salon for everything else - exactly what it had)
--          everyone else (incl. every Turkey business)    -> 'cash'
--        Same rule as backfillPaymentMethods() in src/lib/paymentMethods.ts.
--
--   2. public.businesses.stripe_connect_account_type  'express' | 'standard'
--        'standard' = an owner-controlled account created from now on
--        (direct charges on the business's account); 'express' = an account
--        created before (destination charges, transferred in full).
--        BACKFILL: every existing account id without a type -> 'express'.
--        Idempotent: new accounts are written as 'standard' by the app.
--
--   3. public.booking_payments.stripe_direct_account and
--      public.orders.stripe_direct_account
--        The business's Stripe account a DIRECT charge / Checkout session was
--        made on (null = on the platform, as every existing row was). Frozen
--        per charge so refunds go where the money is. No backfill: every
--        existing row is a platform charge, i.e. null is correct.
--
--   4. Retired Turkey membership -> Gold.
--        A business whose old Turkey membership subscription is live
--        (vendor_subscriptions.base_plan = 'tr_monthly', status active or
--        trialing) and whose plan_id is still 'free' gets plan_id = 'big'.
--        resolveBusinessPlan reads plan_id together with the mirrored
--        subscription status, so the business is on Gold while that
--        subscription stays active and falls back to Bronze if it ends -
--        the same as any lapsed plan. THE LIVE STRIPE SUBSCRIPTION ITSELF IS
--        NOT TOUCHED (still £40 or £25 a month): the owner moves or cancels
--        it in the Stripe Dashboard, or at its next renewal. Nothing else in
--        vendor_subscriptions changes.
--
-- Nothing is deleted. Commission columns stay (old rows still carry their
-- historical commission; new rows are written with 0).
--
-- Access (consistent with 0024 / 0046 / 0047):
--   * authenticated has no table-wide write grant on businesses (0024 left
--     only UPDATE (logo)), so the new columns are writable ONLY by the
--     service-role routes (/api/account/payment-methods, the onboarding
--     route, Stripe Connect routes). The column-level revokes below restate
--     that for the new columns and are no-ops when nothing was granted.
--   * reads of the new columns go through the existing row policies, which
--     already carry the session floor (public.token_fresh(), 0044/0046/0047):
--     "businesses owner read", "booking_payments business read" and the
--     orders owner policies. No new policy is created and none is widened.
--     The final block REPORTS (NOTICE only) any owner-scoped SELECT/ALL
--     policy on these three tables that lacks the floor.
--   * public listings never read these columns from the table: the public
--     API computes "can pay by card" server-side and exposes two booleans.
--
-- Idempotent: safe to run more than once.
--
-- BEFORE running it on the live database (READ-ONLY), see what it will do:
--
--   select count(*) filter (where stripe_connect_account_id is not null and stripe_connect_charges_enabled) as will_be_both,
--          count(*) filter (where not (stripe_connect_account_id is not null and coalesce(stripe_connect_charges_enabled, false))) as will_be_cash,
--          count(*) filter (where stripe_connect_account_id is not null) as express_accounts
--     from public.businesses;
--
--   select business_id, plan_id, status, base_plan
--     from public.vendor_subscriptions
--    where base_plan = 'tr_monthly';

-- ---------------------------------------------------------------------------
-- 1. businesses.payment_methods (+ backfill on first run only)
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'businesses' and column_name = 'payment_methods'
  ) then
    alter table public.businesses
      add column payment_methods text not null default 'cash';

    update public.businesses
       set payment_methods = 'both'
     where stripe_connect_account_id is not null
       and stripe_connect_charges_enabled is true;

    raise notice '0064: businesses.payment_methods added and backfilled';
  end if;
end $$;

alter table public.businesses drop constraint if exists businesses_payment_methods_check;
alter table public.businesses
  add constraint businesses_payment_methods_check
  check (payment_methods in ('cash', 'card', 'both'));

comment on column public.businesses.payment_methods is
  'How customers pay: cash (at the salon) | card (online, to the business''s own Stripe account) | both. '
  'See src/lib/paymentMethods.ts. Card needs a Stripe country and a charges-enabled account.';

-- ---------------------------------------------------------------------------
-- 2. businesses.stripe_connect_account_type (+ backfill)
-- ---------------------------------------------------------------------------
alter table public.businesses
  add column if not exists stripe_connect_account_type text;

alter table public.businesses drop constraint if exists businesses_stripe_connect_account_type_check;
alter table public.businesses
  add constraint businesses_stripe_connect_account_type_check
  check (stripe_connect_account_type is null or stripe_connect_account_type in ('express', 'standard'));

update public.businesses
   set stripe_connect_account_type = 'express'
 where stripe_connect_account_id is not null
   and stripe_connect_account_type is null;

comment on column public.businesses.stripe_connect_account_type is
  'standard = owner-controlled account, direct charges (all accounts created from 2026-12-05); '
  'express = legacy platform-controlled account, destination charges with no application fee. '
  'See src/lib/connectRouting.ts.';

-- ---------------------------------------------------------------------------
-- 3. Where a direct charge was made
-- ---------------------------------------------------------------------------
alter table public.booking_payments
  add column if not exists stripe_direct_account text;

comment on column public.booking_payments.stripe_direct_account is
  'The business''s own Stripe account this PaymentIntent was created on (direct charge), '
  'or null for a charge on the platform account. Refunds and reads use it.';

alter table public.orders
  add column if not exists stripe_direct_account text;

comment on column public.orders.stripe_direct_account is
  'The business''s own Stripe account this order''s Checkout session was created on, '
  'or null for a session on the platform account.';

-- ---------------------------------------------------------------------------
-- 4. Retired Turkey membership -> Gold (while its subscription stays live)
-- ---------------------------------------------------------------------------
update public.vendor_subscriptions
   set plan_id = 'big'
 where base_plan = 'tr_monthly'
   and status in ('active', 'trialing')
   and plan_id = 'free'
   and plan_expires_at is null;

-- ---------------------------------------------------------------------------
-- Access: the new business columns are server-written only
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in select rolname from pg_roles where rolname in ('anon', 'authenticated') loop
    execute format('revoke insert (payment_methods, stripe_connect_account_type), update (payment_methods, stripe_connect_account_type) on public.businesses from %I', r.rolname);
  end loop;
end $$;

-- Report (NOTICE only, changes nothing): owner-scoped read policies on the
-- tables this migration touched that do not carry the session floor.
do $$
declare
  p record;
begin
  for p in
    select tablename, policyname, cmd
      from pg_policies
     where schemaname = 'public'
       and tablename in ('businesses', 'booking_payments', 'orders')
       and cmd in ('SELECT', 'ALL')
       and coalesce(qual, '') ~ '(auth\.uid\(\)|auth\.jwt\(\)|is_business_owner)'
       and coalesce(qual, '') !~ 'token_fresh'
  loop
    raise notice '0064: policy % on public.% (%) has no token_fresh() floor - see 0046/0047', p.policyname, p.tablename, p.cmd;
  end loop;
end $$;
