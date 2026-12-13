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
-- Plan tiers: free / tier1 (£15, 5 staff) / tier2 (£25, unlimited)
-- Replaces the old free/solo/business/multi ladder. See src/lib/plans.ts.
-- ---------------------------------------------------------------------------
alter table public.businesses drop constraint if exists businesses_plan_id_check;

update public.businesses set plan_id = case plan_id
    when 'solo'     then 'tier1'   -- £9.99, 1 staff   -> £15, 5 staff
    when 'business' then 'tier2'   -- £24.99, 10 staff -> £25, unlimited
    when 'multi'    then 'tier2'   -- £59.99, 50 staff -> £25, unlimited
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
-- vendor_subscriptions - the SaaS side (£15 / £25 per month)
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
