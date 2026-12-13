-- Combined migrations 0008-0014 for pasting into the Supabase SQL editor.
-- Generated 2026-08-02. Runs in one transaction per paste.

-- ============================================================
-- 0008_restrict_business_public_read.sql
-- ============================================================
-- Stop anonymous clients reading vendor private data off public.businesses.
--
-- THE PROBLEM (reproduced against the live database before writing this)
--
-- 0001 grants:
--   create policy "businesses public read published" on public.businesses
--     for select to anon, authenticated using (listing_status = 'published');
--
-- Postgres RLS is ROW-level. There is no column-level filter, so `select *`
-- with nothing but the publishable key returns the entire row - including the
-- `extra` jsonb, which /api/account/onboarding fills with:
--
--   legalName, registrationNumber, businessEmail, businessAddress,
--   and the publishEmail / publishPhone / publishAddress flags
--
-- Verified: `businessEmail` came back for a business whose `publishEmail` was
-- FALSE. The business explicitly said not to publish it.
--
-- Until now this only affected rows published under the local emulator bypass.
-- Onboarding now auto-publishes on completion, which would turn a one-row
-- curiosity into "every vendor leaks their company registration number".
--
-- THE FIX
--
-- Revoke anon access to the base table and expose a view carrying only the
-- columns a listing actually needs. Server routes use the service-role client,
-- which bypasses RLS and grants entirely, so they are unaffected.
--
-- Re-runnable.

-- The old row-level-only policy is superseded by the view below.
drop policy if exists "businesses public read published" on public.businesses;

-- anon must not touch the base table at all. `authenticated` keeps its access
-- for owner-scoped policies (a business reading its own row).
revoke select on public.businesses from anon;

drop view if exists public.businesses_public;

-- security_invoker = off (the default for views) means this runs as the view
-- owner, so it can read the base table that anon can no longer reach. The
-- column list IS the security boundary - `extra` is deliberately absent, with
-- only the two genuinely public keys lifted out of it.
create view public.businesses_public as
  select
    id,
    business_name,
    slug,
    logo,
    header_image,
    borough,
    listing_status,
    trust_state,
    rating_sum,
    rating_count,
    matching_profile,
    extra ->> 'primaryCategory'      as primary_category,
    extra ->  'secondaryCategories'  as secondary_categories
  from public.businesses
  where listing_status = 'published'
    and trust_state not in ('rejected', 'suspended');

grant select on public.businesses_public to anon, authenticated;

comment on view public.businesses_public is
  'Publicly readable business listing fields. Anonymous clients must use this, '
  'never public.businesses - RLS cannot filter columns, so the base table would '
  'expose the extra jsonb (legal name, registration number, unpublished contact '
  'details). Server routes use the service role and read the base table directly.';


-- ============================================================
-- 0009_marketplace_payments.sql
-- ============================================================
-- Marketplace split payments, Klarna booking payments and vendor SaaS billing.
--
-- Money is stored in minor units (integer/bigint), matching 0001. The platform
-- takes its commission OUT of the booking value as a Stripe Connect application
-- fee: the customer pays the listed price, the vendor receives the remainder.
-- See src/lib/commission.ts for the rates (12% new customer / 6% repeat).
--
-- Re-runnable, same convention as 0001: the tables this migration owns are
-- dropped first (which also drops their policies, indexes and triggers), while
-- columns added to tables owned by 0001 use "if not exists".

-- The FK from bookings must go before the table it points at.
alter table public.bookings drop constraint if exists bookings_payment_id_fkey;

drop table if exists public.subscription_invoices cascade;
drop table if exists public.vendor_subscriptions cascade;
drop table if exists public.stripe_webhook_events cascade;
drop table if exists public.payment_refunds cascade;
drop table if exists public.booking_payments cascade;
drop table if exists public.customer_vendor_relationships cascade;
drop function if exists public.resolve_customer_tier(uuid, uuid) cascade;
drop function if exists public.record_successful_payment(uuid, uuid, uuid, bigint, bigint) cascade;


-- ---------------------------------------------------------------------------
-- Stripe Connect state on the vendor
--
-- These columns did not exist: the Connect routes were still writing them to
-- Firestore. Kept as first-class columns (not settings jsonb) because the
-- payment routes must filter on stripe_connect_charges_enabled on every charge.
-- ---------------------------------------------------------------------------
alter table public.businesses
  add column if not exists stripe_connect_account_id        text,
  add column if not exists stripe_connect_charges_enabled   boolean not null default false,
  add column if not exists stripe_connect_payouts_enabled   boolean not null default false,
  add column if not exists stripe_connect_details_submitted boolean not null default false,
  add column if not exists stripe_connect_updated_at        timestamptz;

create unique index if not exists businesses_connect_account_idx
  on public.businesses (stripe_connect_account_id)
  where stripe_connect_account_id is not null;


-- ---------------------------------------------------------------------------
-- Plan tiers: free / tier1 (Â£15, 5 staff) / tier2 (Â£25, unlimited)
-- Replaces the old free/solo/business/multi ladder. See src/lib/plans.ts.
-- ---------------------------------------------------------------------------
alter table public.businesses drop constraint if exists businesses_plan_id_check;

update public.businesses set plan_id = case plan_id
    when 'solo'     then 'tier1'   -- Â£9.99, 1 staff   -> Â£15, 5 staff
    when 'business' then 'tier2'   -- Â£24.99, 10 staff -> Â£25, unlimited
    when 'multi'    then 'tier2'   -- Â£59.99, 50 staff -> Â£25, unlimited
    else plan_id
  end
  where plan_id in ('solo','business','multi');

-- Anything unrecognised (including a replay of this migration) lands on free.
update public.businesses set plan_id = 'free'
  where plan_id is null or plan_id not in ('free','tier1','tier2');

alter table public.businesses
  add constraint businesses_plan_id_check check (plan_id in ('free','tier1','tier2'));


-- ---------------------------------------------------------------------------
-- customer_vendor_relationships
--
-- Answers "is this customer new or repeat AT THIS SALON?", which selects the
-- commission rate. A customer only becomes 'repeat' once a payment has actually
-- SUCCEEDED at that business - an abandoned or failed first booking must not
-- burn the 12% new-customer rate. The promotion is written exclusively by the
-- Stripe webhook (payment_intent.succeeded); nothing else may set status.
-- ---------------------------------------------------------------------------
create table public.customer_vendor_relationships (
  id                        uuid primary key default gen_random_uuid(),
  customer_id               uuid not null references public.profiles(id) on delete cascade,
  business_id               uuid not null references public.businesses(id) on delete cascade,
  status                    text not null default 'new' check (status in ('new','repeat')),
  first_paid_booking_id     uuid references public.bookings(id) on delete set null,
  first_paid_at             timestamptz,
  last_paid_at              timestamptz,
  paid_booking_count        integer not null default 0,
  lifetime_gross_minor      bigint not null default 0,
  lifetime_commission_minor bigint not null default 0,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  unique (customer_id, business_id)
);
alter table public.customer_vendor_relationships enable row level security;
create index cvr_business_idx on public.customer_vendor_relationships (business_id);
create index cvr_customer_idx on public.customer_vendor_relationships (customer_id);

create policy "cvr customer read" on public.customer_vendor_relationships
  for select to authenticated using ((select auth.uid()) = customer_id);
create policy "cvr business read" on public.customer_vendor_relationships
  for select to authenticated using (public.is_business_owner(business_id));
-- Writes are service-role only (no insert/update/delete policy exists).


-- ---------------------------------------------------------------------------
-- booking_payments - the money ledger for appointment payments
--
-- customer_tier and commission_rate are FROZEN at PaymentIntent creation and
-- must never be recomputed afterwards: a refund has to reverse exactly what was
-- charged, and the customer may have become 'repeat' in the meantime.
-- ---------------------------------------------------------------------------
create table public.booking_payments (
  id                        uuid primary key default gen_random_uuid(),
  booking_id                uuid references public.bookings(id) on delete set null,
  business_id               uuid not null references public.businesses(id) on delete cascade,
  customer_id               uuid references public.profiles(id) on delete set null,

  stripe_payment_intent_id  text,
  stripe_charge_id          text,
  stripe_connect_account_id text,

  currency                  text not null default 'gbp',
  gross_minor               bigint not null,
  customer_tier             text not null check (customer_tier in ('new','repeat')),
  commission_rate           numeric(5,4) not null,
  commission_minor          bigint not null,
  vendor_net_minor          bigint not null,

  payment_method_type       text,
  status                    text not null default 'requires_payment_method'
                              check (status in ('requires_payment_method','requires_action','processing',
                                                'succeeded','failed','canceled','refunded','partially_refunded')),
  last_error_code           text,
  last_error_message        text,

  refunded_minor            bigint not null default 0,
  refunded_commission_minor bigint not null default 0,

  idempotency_key           text,
  metadata                  jsonb not null default '{}'::jsonb,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),

  -- The split must always reconcile, or Stripe would reject the transfer.
  constraint booking_payments_split_balances
    check (commission_minor + vendor_net_minor = gross_minor),
  constraint booking_payments_refund_within_gross
    check (refunded_minor >= 0 and refunded_minor <= gross_minor)
);
alter table public.booking_payments enable row level security;
create index booking_payments_business_idx on public.booking_payments (business_id);
create index booking_payments_customer_idx on public.booking_payments (customer_id);
create index booking_payments_booking_idx  on public.booking_payments (booking_id);
create index booking_payments_status_idx   on public.booking_payments (status);
create unique index booking_payments_intent_idx
  on public.booking_payments (stripe_payment_intent_id) where stripe_payment_intent_id is not null;
create unique index booking_payments_idempotency_idx
  on public.booking_payments (idempotency_key) where idempotency_key is not null;

create policy "booking_payments customer read" on public.booking_payments
  for select to authenticated using ((select auth.uid()) = customer_id);
create policy "booking_payments business read" on public.booking_payments
  for select to authenticated using (public.is_business_owner(business_id));
-- Writes are service-role only: only the payment routes and webhook may write.


-- ---------------------------------------------------------------------------
-- payment_refunds - written solely by the charge.refunded webhook so the
-- ledger has exactly one writer.
-- ---------------------------------------------------------------------------
create table public.payment_refunds (
  id                        uuid primary key default gen_random_uuid(),
  payment_id                uuid not null references public.booking_payments(id) on delete cascade,
  stripe_refund_id          text not null unique,
  amount_minor              bigint not null,
  commission_reversed_minor bigint not null default 0,
  reason                    text,
  status                    text not null default 'pending'
                              check (status in ('pending','succeeded','failed','canceled')),
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now()
);
alter table public.payment_refunds enable row level security;
create index payment_refunds_payment_idx on public.payment_refunds (payment_id);

create policy "payment_refunds business read" on public.payment_refunds
  for select to authenticated using (
    exists (
      select 1 from public.booking_payments p
       where p.id = payment_refunds.payment_id
         and public.is_business_owner(p.business_id)
    )
  );


-- ---------------------------------------------------------------------------
-- stripe_webhook_events - idempotency guard.
--
-- Stripe redelivers on any non-2xx and can deliver the same event twice even on
-- success. Handlers claim an event by inserting here; a conflict means it was
-- already handled and the delivery is a no-op. A claim that fails mid-handler is
-- deleted by the route so Stripe's retry can pick it up again.
-- ---------------------------------------------------------------------------
create table public.stripe_webhook_events (
  id           text primary key,
  type         text not null,
  received_at  timestamptz not null default now(),
  processed_at timestamptz,
  error        text
);
alter table public.stripe_webhook_events enable row level security;
create index stripe_webhook_events_type_idx on public.stripe_webhook_events (type);
-- Service-role only: no policies.


-- ---------------------------------------------------------------------------
-- vendor_subscriptions - the SaaS side (Â£15 / Â£25 per month)
-- ---------------------------------------------------------------------------
create table public.vendor_subscriptions (
  business_id            uuid primary key references public.businesses(id) on delete cascade,
  plan_id                text not null default 'free' check (plan_id in ('free','tier1','tier2')),
  stripe_customer_id     text,
  stripe_subscription_id text unique,
  stripe_price_id        text,
  status                 text not null default 'incomplete'
                           check (status in ('trialing','active','past_due','canceled','incomplete','unpaid')),
  current_period_end     timestamptz,
  cancel_at_period_end   boolean not null default false,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
alter table public.vendor_subscriptions enable row level security;
create index vendor_subscriptions_customer_idx on public.vendor_subscriptions (stripe_customer_id);

create policy "vendor_subscriptions owner read" on public.vendor_subscriptions
  for select to authenticated using (public.is_business_owner(business_id));
-- Writes are service-role only: the plan route and webhook own this table.


create table public.subscription_invoices (
  id                 uuid primary key default gen_random_uuid(),
  business_id        uuid not null references public.businesses(id) on delete cascade,
  stripe_invoice_id  text not null unique,
  amount_paid_minor  bigint not null default 0,
  currency           text not null default 'gbp',
  status             text,
  period_start       timestamptz,
  period_end         timestamptz,
  hosted_invoice_url text,
  created_at         timestamptz not null default now()
);
alter table public.subscription_invoices enable row level security;
create index subscription_invoices_business_idx on public.subscription_invoices (business_id);

create policy "subscription_invoices owner read" on public.subscription_invoices
  for select to authenticated using (public.is_business_owner(business_id));


-- ---------------------------------------------------------------------------
-- Payment columns on bookings
--
-- 0001 has `price` (major units) but the write path already produces priceMinor;
-- price_minor closes that gap and is the amount actually charged.
-- ---------------------------------------------------------------------------
alter table public.bookings
  add column if not exists price_minor    bigint,
  add column if not exists currency       text not null default 'gbp',
  add column if not exists payment_id     uuid,
  add column if not exists payment_status text not null default 'not_required',
  -- Catch-all for booking fields without a dedicated column (e.g.
  -- offPeakDiscountPercent), same convention as profiles.extra in 0001.
  add column if not exists extra          jsonb not null default '{}'::jsonb;

-- Re-attached here (not inline) because the drop at the top removes it.
alter table public.bookings
  add constraint bookings_payment_id_fkey
  foreign key (payment_id) references public.booking_payments(id) on delete set null;

alter table public.bookings drop constraint if exists bookings_payment_status_check;
update public.bookings set payment_status = 'not_required'
  where payment_status is null
     or payment_status not in ('not_required','pending','processing','paid','failed','refunded','partially_refunded');
alter table public.bookings
  add constraint bookings_payment_status_check
  check (payment_status in ('not_required','pending','processing','paid','failed','refunded','partially_refunded'));

-- Backfill price_minor from the existing major-unit column.
update public.bookings set price_minor = (price * 100)::bigint where price_minor is null;

create index if not exists bookings_payment_status_idx on public.bookings (business_id, payment_status);


-- ---------------------------------------------------------------------------
-- resolve_customer_tier - the single source of truth for "new vs repeat".
--
-- Read at PaymentIntent creation and then frozen onto booking_payments. Two
-- concurrent first-bookings can both read 'new' and both be charged 12%; that
-- errs in the platform's favour and is rare enough not to warrant locking.
-- ---------------------------------------------------------------------------
create function public.resolve_customer_tier(p_customer uuid, p_business uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select r.status
       from public.customer_vendor_relationships r
      where r.customer_id = p_customer
        and r.business_id = p_business),
    'new');
$$;

revoke all on function public.resolve_customer_tier(uuid, uuid) from public, anon;


-- ---------------------------------------------------------------------------
-- record_successful_payment - promotes the relationship to 'repeat' and rolls
-- up lifetime totals in ONE atomic statement.
--
-- Called only from the payment_intent.succeeded webhook handler. Doing this as
-- a read-modify-write from JS would race with a second concurrent payment and
-- lose an increment; the upsert below cannot.
-- ---------------------------------------------------------------------------
create function public.record_successful_payment(
  p_customer   uuid,
  p_business   uuid,
  p_booking    uuid,
  p_gross      bigint,
  p_commission bigint
)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.customer_vendor_relationships as cvr (
    customer_id, business_id, status, first_paid_booking_id, first_paid_at,
    last_paid_at, paid_booking_count, lifetime_gross_minor, lifetime_commission_minor
  )
  values (
    p_customer, p_business, 'repeat', p_booking, now(),
    now(), 1, p_gross, p_commission
  )
  on conflict (customer_id, business_id) do update set
    status                    = 'repeat',
    first_paid_booking_id     = coalesce(cvr.first_paid_booking_id, excluded.first_paid_booking_id),
    first_paid_at             = coalesce(cvr.first_paid_at, excluded.first_paid_at),
    last_paid_at              = excluded.last_paid_at,
    paid_booking_count        = cvr.paid_booking_count + 1,
    lifetime_gross_minor      = cvr.lifetime_gross_minor + excluded.lifetime_gross_minor,
    lifetime_commission_minor = cvr.lifetime_commission_minor + excluded.lifetime_commission_minor;
$$;

revoke all on function public.record_successful_payment(uuid, uuid, uuid, bigint, bigint) from public, anon, authenticated;


-- updated_at triggers, matching the convention in 0001.
do $$
declare t text;
begin
  foreach t in array array[
    'customer_vendor_relationships','booking_payments','payment_refunds',
    'vendor_subscriptions'
  ] loop
    execute format('drop trigger if exists touch_%1$s on public.%1$s;', t);
    execute format(
      'create trigger touch_%1$s before update on public.%1$s
         for each row execute function public.touch_updated_at();', t);
  end loop;
end $$;


-- ============================================================
-- 0010_usage_billing.sql
-- ============================================================
-- Usage-based monetisation.
--
-- The flat Studio/Salon tiers from 0003 are replaced by: free forever with the
-- owner's own seat, then pay as you grow â€”
--
--   * Â£8/month per additional staff seat  (public.business_seats)
--   * prepaid SMS credits, email stays free (public.sms_credit_*)
--   * booking commission on MARKETPLACE bookings only (booking_payments.channel)
--   * deposits and no-show fees            (booking_payments.kind)
--   * a fee on same-day payouts            (public.payout_requests)
--
-- Re-runnable, same convention as 0001/0003: tables this migration owns are
-- dropped first; columns on tables owned by earlier migrations use "if not exists".

drop table if exists public.payout_requests cascade;
drop table if exists public.sms_credit_ledger cascade;
drop table if exists public.sms_credit_balances cascade;
drop table if exists public.business_seats cascade;
drop function if exists public.consume_sms_credit(uuid, text, uuid) cascade;
drop function if exists public.refund_sms_credit(uuid, uuid, text) cascade;
drop function if exists public.add_sms_credits(uuid, integer, text) cascade;
drop function if exists public.billable_seat_count(uuid) cascade;


-- ---------------------------------------------------------------------------
-- Plan tiers are gone. Everyone is on the free base; entitlements now come from
-- what they have PURCHASED (seats, credits), not from a tier.
--
-- The columns are kept rather than dropped so existing reads don't explode
-- mid-deploy, but they are pinned to 'free' and the tier check constraints go.
-- ---------------------------------------------------------------------------
alter table public.businesses           drop constraint if exists businesses_plan_id_check;
alter table public.vendor_subscriptions drop constraint if exists vendor_subscriptions_plan_id_check;

update public.businesses           set plan_id = 'free' where plan_id is distinct from 'free';
update public.vendor_subscriptions set plan_id = 'free' where plan_id is distinct from 'free';

alter table public.businesses
  add constraint businesses_plan_id_check check (plan_id = 'free');
alter table public.vendor_subscriptions
  add constraint vendor_subscriptions_plan_id_check check (plan_id = 'free');


-- ---------------------------------------------------------------------------
-- business_seats â€” the billing record for staff seats.
--
-- profiles.role='staff' is the functional truth, but it carries businessId
-- inside the `extra` jsonb blob, which is a poor thing to invoice from. This
-- table is the auditable record billing reads.
--
-- BILLABLE = 'pending' + 'active'. Pending must count, or a vendor could queue
-- unlimited invitations for free. The owner's own seat is never a row here â€” it
-- is the free allowance.
-- ---------------------------------------------------------------------------
create table public.business_seats (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null references public.businesses(id) on delete cascade,
  staff_profile_id uuid references public.profiles(id) on delete set null,
  invite_id        uuid references public.staff_invites(id) on delete set null,
  status           text not null default 'pending'
                     check (status in ('pending','active','released')),
  activated_at     timestamptz,
  released_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
alter table public.business_seats enable row level security;
create index business_seats_business_idx on public.business_seats (business_id, status);

-- One live seat per staff member per business; released rows are history.
create unique index business_seats_active_staff_idx
  on public.business_seats (business_id, staff_profile_id)
  where staff_profile_id is not null and status <> 'released';

-- One live seat per invite, so a resend can't double-bill.
create unique index business_seats_invite_idx
  on public.business_seats (invite_id)
  where invite_id is not null and status <> 'released';

create policy "business_seats owner read" on public.business_seats
  for select to authenticated using (public.is_business_owner(business_id));
-- Writes are service-role only: seats are a billing record.

-- Backfill from existing staff so live vendors are neither over- nor
-- under-charged on the first invoice. businessId lives in profiles.extra.
insert into public.business_seats (business_id, staff_profile_id, status, activated_at)
select (p.extra->>'businessId')::uuid, p.id, 'active', now()
  from public.profiles p
 where p.role = 'staff'
   and p.extra->>'businessId' is not null
   and exists (select 1 from public.businesses b where b.id = (p.extra->>'businessId')::uuid)
on conflict do nothing;

-- Pending invites that were never accepted also occupy a seat.
insert into public.business_seats (business_id, invite_id, status)
select i.business_id, i.id, 'pending'
  from public.staff_invites i
 where i.status = 'pending'
   and (i.expires_at is null or i.expires_at > (extract(epoch from now()) * 1000)::bigint)
on conflict do nothing;


create function public.billable_seat_count(p_business uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(count(*), 0)::integer
    from public.business_seats
   where business_id = p_business
     and status in ('pending','active');
$$;


-- Seat subscription state. One Stripe subscription item whose QUANTITY is the
-- seat count, so Stripe handles proration on every add/remove.
alter table public.vendor_subscriptions
  add column if not exists seat_quantity      integer not null default 0,
  add column if not exists stripe_seat_item_id text;


-- ---------------------------------------------------------------------------
-- SMS credits. Email is free and unmetered â€” nothing below touches it.
--
-- Prepaid: the balance is decremented BEFORE dispatch and refunded if the
-- provider fails. Debiting after a successful send would give away SMS whenever
-- the process died in between.
-- ---------------------------------------------------------------------------
create table public.sms_credit_balances (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  balance     integer not null default 0 check (balance >= 0),
  updated_at  timestamptz not null default now()
);
alter table public.sms_credit_balances enable row level security;
create policy "sms balance owner read" on public.sms_credit_balances
  for select to authenticated using (public.is_business_owner(business_id));

create table public.sms_credit_ledger (
  id                  uuid primary key default gen_random_uuid(),
  business_id         uuid not null references public.businesses(id) on delete cascade,
  delta               integer not null,   -- + purchases/grants/refunds, - sends
  reason              text not null
                        check (reason in ('purchase','grant','reminder','manual_reminder','refund','adjustment')),
  balance_after       integer not null,
  stripe_session_id   text,
  booking_id          uuid references public.bookings(id) on delete set null,
  provider_message_id text,
  created_at          timestamptz not null default now()
);
alter table public.sms_credit_ledger enable row level security;
create index sms_ledger_business_idx on public.sms_credit_ledger (business_id, created_at desc);
-- A replayed Stripe webhook must never top up twice.
create unique index sms_ledger_session_idx on public.sms_credit_ledger (stripe_session_id)
  where stripe_session_id is not null;

create policy "sms ledger owner read" on public.sms_credit_ledger
  for select to authenticated using (public.is_business_owner(business_id));


-- Atomic debit. Returns false when there is nothing left to spend, so the
-- caller skips the send rather than sending on credit.
create function public.consume_sms_credit(
  p_business uuid,
  p_reason   text,
  p_booking  uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
begin
  -- Row lock serialises concurrent sends for one business, so the balance can
  -- never be driven negative by two cron workers racing.
  select balance into v_balance
    from public.sms_credit_balances
   where business_id = p_business
     for update;

  if v_balance is null or v_balance < 1 then
    return false;
  end if;

  update public.sms_credit_balances
     set balance = balance - 1, updated_at = now()
   where business_id = p_business
  returning balance into v_balance;

  insert into public.sms_credit_ledger (business_id, delta, reason, balance_after, booking_id)
  values (p_business, -1, p_reason, v_balance, p_booking);

  return true;
end;
$$;


-- Puts a credit back when the provider rejected the message after we debited.
create function public.refund_sms_credit(
  p_business uuid,
  p_booking  uuid default null,
  p_reason   text default 'refund'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
begin
  update public.sms_credit_balances
     set balance = balance + 1, updated_at = now()
   where business_id = p_business
  returning balance into v_balance;

  if v_balance is null then
    return;
  end if;

  insert into public.sms_credit_ledger (business_id, delta, reason, balance_after, booking_id)
  values (p_business, 1, p_reason, v_balance, p_booking);
end;
$$;


-- Idempotent top-up. p_session_id is the Stripe Checkout Session; the unique
-- partial index on the ledger makes a redelivered webhook a no-op.
create function public.add_sms_credits(
  p_business   uuid,
  p_quantity   integer,
  p_session_id text default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
begin
  if p_quantity is null or p_quantity < 1 then
    raise exception 'add_sms_credits requires a positive quantity';
  end if;

  if p_session_id is not null and exists (
    select 1 from public.sms_credit_ledger where stripe_session_id = p_session_id
  ) then
    select balance into v_balance from public.sms_credit_balances where business_id = p_business;
    return coalesce(v_balance, 0);
  end if;

  insert into public.sms_credit_balances (business_id, balance)
  values (p_business, p_quantity)
  on conflict (business_id) do update
    set balance = public.sms_credit_balances.balance + excluded.balance,
        updated_at = now()
  returning balance into v_balance;

  insert into public.sms_credit_ledger
    (business_id, delta, reason, balance_after, stripe_session_id)
  values
    (p_business, p_quantity, case when p_session_id is null then 'grant' else 'purchase' end,
     v_balance, p_session_id);

  return v_balance;
end;
$$;


-- ---------------------------------------------------------------------------
-- Deposits, no-show fees and acquisition channel on the payment ledger.
--
-- Reusing booking_payments rather than building a parallel table means refunds,
-- the webhook and the commission split all keep working unchanged.
-- ---------------------------------------------------------------------------
alter table public.booking_payments
  add column if not exists kind    text not null default 'full',
  add column if not exists channel text not null default 'marketplace';

alter table public.booking_payments drop constraint if exists booking_payments_kind_check;
alter table public.booking_payments
  add constraint booking_payments_kind_check check (kind in ('full','deposit','no_show_fee'));

alter table public.booking_payments drop constraint if exists booking_payments_channel_check;
alter table public.booking_payments
  add constraint booking_payments_channel_check check (channel in ('marketplace','widget','direct'));


-- ---------------------------------------------------------------------------
-- Cron dedupe markers.
--
-- The crons are moving off Firestore, where these lived as document fields.
-- Claimed with a conditional `update ... where <marker> is null returning id`,
-- which is as safe against concurrent runs as the Firestore transaction was.
-- ---------------------------------------------------------------------------
alter table public.bookings
  add column if not exists reminder_sent_at       bigint,
  add column if not exists rebook_nudge_sent_at   bigint,
  add column if not exists winback_nudge_sent_at  bigint;

-- Supports the reminder sweep's "next 24h, not yet reminded" window.
create index if not exists bookings_reminder_window_idx
  on public.bookings (start_ms) where reminder_sent_at is null;


-- ---------------------------------------------------------------------------
-- payout_requests â€” same-day payouts.
--
-- The fee is NOT netted off the payout: the funds sit in the CONNECTED
-- account's balance and Stripe has no connected->platform transfer. It is billed
-- as an invoice item on the vendor's subscription customer instead.
-- ---------------------------------------------------------------------------
create table public.payout_requests (
  id                     uuid primary key default gen_random_uuid(),
  business_id            uuid not null references public.businesses(id) on delete cascade,
  stripe_payout_id       text unique,
  stripe_invoice_item_id text,
  amount_minor           bigint not null,
  fee_minor              bigint not null default 0,
  currency               text not null default 'gbp',
  status                 text not null default 'pending'
                           check (status in ('pending','paid','failed','canceled')),
  failure_message        text,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
alter table public.payout_requests enable row level security;
create index payout_requests_business_idx on public.payout_requests (business_id, created_at desc);

create policy "payout_requests owner read" on public.payout_requests
  for select to authenticated using (public.is_business_owner(business_id));


-- Trusted API routes call these with the service role; they must never be
-- reachable from a browser session.
revoke all on function public.billable_seat_count(uuid)              from public, anon, authenticated;
revoke all on function public.consume_sms_credit(uuid, text, uuid)   from public, anon, authenticated;
revoke all on function public.refund_sms_credit(uuid, uuid, text)    from public, anon, authenticated;
revoke all on function public.add_sms_credits(uuid, integer, text)   from public, anon, authenticated;


-- updated_at triggers, matching the convention in 0001.
do $$
declare t text;
begin
  foreach t in array array['business_seats','sms_credit_balances','payout_requests'] loop
    execute format('drop trigger if exists touch_%1$s on public.%1$s;', t);
    execute format(
      'create trigger touch_%1$s before update on public.%1$s
         for each row execute function public.touch_updated_at();', t);
  end loop;
end $$;


-- ============================================================
-- 0011_offers_billing_campaigns.sql
-- ============================================================
-- Country-split billing (TR Â£25/month membership), paid offer listings, and
-- email campaigns. One migration because the three features ship together and
-- the user applies these by hand (db push is broken against this project).
--
-- Re-runnable, same conventions as 0001/0009: owned tables drop first, columns
-- added to tables owned elsewhere use "if not exists".

-- ---------------------------------------------------------------------------
-- 1. TR membership state on vendor_subscriptions (0009 owns the table).
--
-- One Stripe subscription per vendor now carries up to TWO items: the TR
-- Â£25/month base membership and the Â£8/month seat item. `plan_id` is pinned to
-- its own CHECK by 0009's tier machinery, so the membership gets its own
-- columns instead of fighting that constraint.
-- ---------------------------------------------------------------------------
alter table public.vendor_subscriptions
  add column if not exists base_plan text not null default 'none',
  add column if not exists stripe_base_item_id text;

alter table public.vendor_subscriptions drop constraint if exists vendor_subscriptions_base_plan_check;
alter table public.vendor_subscriptions
  add constraint vendor_subscriptions_base_plan_check check (base_plan in ('none', 'tr_monthly'));


-- ---------------------------------------------------------------------------
-- 2. Offers become paid listings (Â£7 / 7 days).
--
-- Writes move entirely to service-role API routes. The old "owner all" policy
-- let a business set status='active' itself through supabase-js - once
-- activation costs Â£7 that is a free-publication loophole, so owners keep only
-- SELECT on their own rows (all statuses; the public policy only shows
-- 'active').
-- ---------------------------------------------------------------------------
drop policy if exists "special_offers owner all" on public.special_offers;
drop policy if exists "special_offers owner read" on public.special_offers;
create policy "special_offers owner read" on public.special_offers
  for select to authenticated using (public.is_business_owner(business_id));

-- Offer prices are major-unit decimals in the app (e.g. 59.99); the integer
-- columns from 0001 would silently round them. Same for voucher amounts.
alter table public.special_offers
  alter column original_price type numeric(10,2),
  alter column discounted_price type numeric(10,2);
alter table public.vouchers
  alter column amount_paid type numeric(10,2),
  alter column original_price type numeric(10,2);

-- Lifecycle: created unpaid -> Â£7 payment -> active for 7 days -> expired.
update public.special_offers set status = 'active'
  where status not in ('pending_payment', 'active', 'archived', 'expired');
alter table public.special_offers drop constraint if exists special_offers_status_check;
alter table public.special_offers
  add constraint special_offers_status_check
  check (status in ('pending_payment', 'active', 'archived', 'expired'));

-- Webhook idempotency for boost grants (the Firestore version used the session
-- id as the doc id; the unique index is the Postgres equivalent).
create unique index if not exists offer_boosts_session_idx
  on public.offer_boosts ((extra->>'sessionId'))
  where extra->>'sessionId' is not null;

-- Voucher issuance is idempotent on the Stripe Checkout session.
create unique index if not exists vouchers_session_idx
  on public.vouchers (stripe_session_id)
  where stripe_session_id is not null;

-- Replaces the Firestore transaction in /api/checkout/confirm: one atomic
-- voucher insert + sold increment, safe to replay. SECURITY DEFINER and
-- revoked from clients - only the service role may issue vouchers.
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
  -- Replay: hand back the voucher that already exists for this session.
  select * into v_voucher from public.vouchers where stripe_session_id = p_session_id;
  if found then
    return v_voucher;
  end if;

  select * into v_offer from public.special_offers where id = p_offer for update;
  if not found then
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

revoke execute on function public.purchase_offer_voucher(text, uuid, uuid, text, text, numeric, text, text) from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 3. Email campaigns (Â£50 blast to the opted-in mailing list).
-- ---------------------------------------------------------------------------
drop table if exists public.email_campaigns cascade;
create table public.email_campaigns (
  id                uuid primary key default gen_random_uuid(),
  business_id       uuid not null references public.businesses(id) on delete cascade,
  subject           text not null,
  body              text not null,
  status            text not null default 'pending_payment'
    check (status in ('pending_payment', 'pending_approval', 'approved', 'rejected', 'sent', 'failed')),
  stripe_session_id text unique,
  audience_count    integer,
  rejection_reason  text,
  sent_at           timestamptz,
  extra             jsonb not null default '{}'::jsonb,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
alter table public.email_campaigns enable row level security;
create policy "email_campaigns owner read" on public.email_campaigns
  for select to authenticated using (public.is_business_owner(business_id));
-- Writes are service-role only: payment and moderation state must never be
-- client-writable.

-- One open campaign per business keeps the moderation queue and the Â£50
-- purchase flow simple; finished campaigns (sent/rejected/failed) don't block.
create unique index if not exists email_campaigns_one_open_idx
  on public.email_campaigns (business_id)
  where status in ('pending_payment', 'pending_approval', 'approved');

create trigger email_campaigns_touch_updated_at
  before update on public.email_campaigns
  for each row execute function public.touch_updated_at();


-- ---------------------------------------------------------------------------
-- 4. Offer photos move from Firebase Storage to Supabase Storage.
--
-- Public-read bucket; authenticated businesses may only write inside their own
-- uid folder (offer-images/<uid>/...), mirroring the old Firebase rules.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('offer-images', 'offer-images', true)
on conflict (id) do update set public = true;

drop policy if exists "offer images public read" on storage.objects;
create policy "offer images public read" on storage.objects
  for select to public using (bucket_id = 'offer-images');

drop policy if exists "offer images owner upload" on storage.objects;
create policy "offer images owner upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'offer-images' and (storage.foldername(name))[1] = (select auth.uid()::text));

drop policy if exists "offer images owner delete" on storage.objects;
create policy "offer images owner delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'offer-images' and (storage.foldername(name))[1] = (select auth.uid()::text));


-- ============================================================
-- 0012_promo_scope_partner_offers.sql
-- ============================================================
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


-- ============================================================
-- 0013_commerce_port.sql
-- ============================================================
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


-- ============================================================
-- 0014_email_only_verification.sql
-- ============================================================
-- Email-only verification (owner decision 2026-08-01): the app sends NO SMS -
-- no OTP texts ever go out, so auth.users.phone_confirmed_at can never be set
-- for new users and the 0002 "email AND phone" rule blocked every signup from
-- ever getting a profiles row. Profile creation is now gated on EMAIL
-- confirmation alone.
--
-- Unchanged security invariants from 0002/0005:
--   * Verification is decided EXCLUSIVELY by auth.users.email_confirmed_at /
--     phone_confirmed_at. raw_user_meta_data is attacker-controlled and is
--     never consulted for a verification decision.
--   * The claimed role is clamped to customer/business via
--     public.claimed_signup_role - 'staff' and 'admin' stay unreachable.
--   * phone_verified is still only mirrored from a REAL phone_confirmed_at;
--     a merely stored phone number is not verification. With SMS off it
--     simply stays false, and the phone number is plain contact info.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Email confirmed is the only gate. Normally email_confirmed_at is null at
  -- insert time, so this branch is taken only when email confirmations are
  -- disabled in the project settings; the update trigger below does the real
  -- work.
  if new.email_confirmed_at is not null then
    insert into public.profiles (
      id, email, role, display_name, phone_number, accepted_terms,
      email_verified, email_verified_at, phone_verified, phone_verified_at
    )
    values (
      new.id,
      new.email,
      public.claimed_signup_role(new.raw_user_meta_data),
      coalesce(new.raw_user_meta_data->>'displayName', new.raw_user_meta_data->>'display_name'),
      coalesce(new.phone, new.raw_user_meta_data->>'phoneNumber'),
      coalesce((new.raw_user_meta_data->>'acceptedTerms')::boolean, false),
      true,
      (extract(epoch from new.email_confirmed_at) * 1000)::bigint,
      new.phone_confirmed_at is not null,
      case when new.phone_confirmed_at is not null
           then (extract(epoch from new.phone_confirmed_at) * 1000)::bigint
           end
    )
    on conflict (id) do nothing;

    -- If the signup metadata says this is a business, seed a businesses row too.
    if public.claimed_signup_role(new.raw_user_meta_data) = 'business' then
      insert into public.businesses (id, owner_id, company_name, business_phone)
      values (
        new.id,
        new.id,
        new.raw_user_meta_data->>'companyName',
        coalesce(new.phone, new.raw_user_meta_data->>'phoneNumber')
      )
      on conflict (id) do nothing;
    end if;
  end if;

  return new;
end;
$$;


create or replace function public.handle_user_verification_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email_confirmed_at is not null then
    insert into public.profiles (
      id, email, role, display_name, phone_number, accepted_terms,
      email_verified, email_verified_at, phone_verified, phone_verified_at
    )
    values (
      new.id,
      new.email,
      public.claimed_signup_role(new.raw_user_meta_data),
      coalesce(new.raw_user_meta_data->>'displayName', new.raw_user_meta_data->>'display_name'),
      coalesce(new.phone, new.raw_user_meta_data->>'phoneNumber'),
      coalesce((new.raw_user_meta_data->>'acceptedTerms')::boolean, false),
      true,
      (extract(epoch from new.email_confirmed_at) * 1000)::bigint,
      new.phone_confirmed_at is not null,
      case when new.phone_confirmed_at is not null
           then (extract(epoch from new.phone_confirmed_at) * 1000)::bigint
           end
    )
    on conflict (id) do update set
      email             = new.email,
      email_verified    = true,
      email_verified_at = (extract(epoch from new.email_confirmed_at) * 1000)::bigint,
      phone_number      = coalesce(new.phone, public.profiles.phone_number),
      -- Mirror a real confirmation if one ever exists; never downgrade one
      -- already recorded (a phone change clears phone_confirmed_at on
      -- auth.users, but the previously confirmed flag stays historical).
      phone_verified    = public.profiles.phone_verified or new.phone_confirmed_at is not null,
      phone_verified_at = coalesce(
        public.profiles.phone_verified_at,
        (extract(epoch from new.phone_confirmed_at) * 1000)::bigint
      );

    if public.claimed_signup_role(new.raw_user_meta_data) = 'business' then
      insert into public.businesses (id, owner_id, company_name, business_phone)
      values (
        new.id,
        new.id,
        new.raw_user_meta_data->>'companyName',
        coalesce(new.phone, new.raw_user_meta_data->>'phoneNumber')
      )
      on conflict (id) do nothing;
    end if;
  end if;

  return new;
end;
$$;

