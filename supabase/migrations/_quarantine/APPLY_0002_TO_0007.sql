-- ============================================================================
-- APPLY_0002_TO_0007.sql  —  every migration not yet applied
--
-- Generated from supabase/migrations/0002 … 0007, in order.
--
-- HOW TO RUN
--   Supabase dashboard -> SQL Editor -> New query -> paste this whole file ->
--   Run. Safe to run more than once: every section follows the repo's
--   drop-first convention.
--
-- WHY THIS FILE EXISTS
--   Only 0001 is applied to project exampleprojectref. `supabase db reset`
--   needs Docker (not installed here) and the Supabase MCP server needs an
--   interactive login, so neither could apply these from the CLI session that
--   generated this file.
--
-- WHAT IT UNBLOCKS
--   0002  auth -> profile/business trigger, role clamping, column lockdown
--   0003  marketplace payments — INCLUDING every businesses.stripe_connect_*
--         column, without which the Connect step in business onboarding
--         cannot store anything
--   0004  booking functions incl. create_booking (bookings 500 without this)
--   0005  seats, SMS credits, payout requests
--   0006  Stripe Connect sample seller mapping
--   0007  widens businesses.trust_state — WITHOUT THIS, EVERY BUSINESS
--         ONBOARDING SAVE FAILS WITH 23514 AND NO BUSINESS CAN ONBOARD
--
-- AFTER RUNNING
--   npm run test:accounts:status     confirm the test accounts still resolve
--   Walk business onboarding end to end; it should complete with
--   trust_state = 'evidence_pending'.
-- ============================================================================



-- ============================================================================
-- SECTION: 0002_auth_profile_trigger.sql
-- ============================================================================

-- Auto-create a public.profiles row for a user ONLY ONCE BOTH email AND SMS phone number are verified.
-- Runs as SECURITY DEFINER so it can insert into profiles regardless of RLS.
--
-- Verification is decided EXCLUSIVELY by auth.users.email_confirmed_at and
-- auth.users.phone_confirmed_at. Those are set by Supabase Auth only after a
-- code is actually redeemed, so they are the only trustworthy signal.
-- raw_user_meta_data is attacker-controlled (the client passes it to signUp),
-- so it must never be consulted for a verification decision, and the role it
-- carries is clamped to the self-service roles below.

-- Role from signup metadata, clamped. 'admin' is never self-assignable.
create or replace function public.claimed_signup_role(meta jsonb)
returns text
language sql
immutable
as $$
  select case coalesce(nullif(meta->>'role', ''), 'customer')
           when 'business' then 'business'
           when 'staff'    then 'staff'
           else 'customer'
         end;
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- STRICT RULE: only save profile & business details once BOTH email AND phone
  -- are CONFIRMED. Normally neither is set at insert time, so this branch is
  -- taken only when both confirmations are disabled in the project settings;
  -- the update trigger below does the real work.
  if new.email_confirmed_at is not null and new.phone_confirmed_at is not null then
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
      true,
      (extract(epoch from new.phone_confirmed_at) * 1000)::bigint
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

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- Save/sync profiles.email_verified and phone_verified ONLY when BOTH email and
-- phone are CONFIRMED.
create or replace function public.handle_user_verification_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- STRICT RULE: both confirmations must be present. Note this deliberately
  -- checks phone_confirmed_at, NOT "phone is not null" - merely storing a phone
  -- number is not verification, and treating it as such let unverified numbers
  -- through.
  if new.email_confirmed_at is not null and new.phone_confirmed_at is not null then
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
      true,
      (extract(epoch from new.phone_confirmed_at) * 1000)::bigint
    )
    on conflict (id) do update set
      email             = new.email,
      email_verified    = true,
      email_verified_at = (extract(epoch from new.email_confirmed_at) * 1000)::bigint,
      phone_number      = coalesce(new.phone, public.profiles.phone_number),
      phone_verified    = true,
      phone_verified_at = (extract(epoch from new.phone_confirmed_at) * 1000)::bigint;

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

drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_updated
  after update of email_confirmed_at, phone_confirmed_at, email, phone on auth.users
  for each row execute function public.handle_user_verification_update();


-- ---------------------------------------------------------------------------
-- Column-level lockdown on public.profiles
--
-- The "profiles self update" policy in 0001 is row-level, so it let the browser
-- write ANY column on its own row - including email_verified / phone_verified
-- (which ProfilePage.tsx did) and role. Verification flags and role are owned by
-- the triggers above; the client may only write its own presentational fields.
-- ---------------------------------------------------------------------------
revoke update on public.profiles from authenticated;
grant update (
  display_name,
  nickname,
  avatar,
  phone_number,
  date_of_birth,
  birthday_day,
  birthday_month,
  birthday_confirmed,
  onboarding_completed,
  accepted_terms,
  referred_by_code,
  recommendation_preferences,
  extra,
  updated_at
) on public.profiles to authenticated;


-- ============================================================================
-- SECTION: 0003_marketplace_payments.sql
-- ============================================================================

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


-- ============================================================================
-- SECTION: 0004_booking_functions.sql
-- ============================================================================

-- Atomic booking operations.
--
-- The Firestore implementation used runTransaction() to re-check slot conflicts
-- before writing. supabase-js has no client-side transactions, so the same
-- guarantee has to live in the database or two customers can book the same slot
-- concurrently. Each function below takes an advisory lock on
-- (business, staff, date), re-checks for an overlap, and writes both the booking
-- and its PII-free slot mirror in one transaction.

drop function if exists public.create_booking(jsonb) cascade;
drop function if exists public.reschedule_booking(uuid, text, text, bigint, bigint, text) cascade;
drop function if exists public.set_booking_slot_status(uuid, text) cascade;
drop function if exists public.award_loyalty_points(uuid, uuid, integer, text) cascade;

-- Serializes everything touching one staff member's day.
create or replace function public.booking_day_lock(p_business uuid, p_staff text, p_date text)
returns void
language sql
as $$
  select pg_advisory_xact_lock(
    hashtextextended(p_business::text || '|' || coalesce(p_staff, '') || '|' || p_date, 0)
  );
$$;

-- True when an ACTIVE slot other than p_exclude overlaps [p_start, p_end).
create or replace function public.booking_slot_conflicts(
  p_business uuid,
  p_staff    text,
  p_date     text,
  p_start    bigint,
  p_end      bigint,
  p_exclude  uuid default null
)
returns boolean
language sql
stable
as $$
  select exists (
    select 1
      from public.booking_slots s
     where s.business_id = p_business
       and s.staff_id is not distinct from p_staff
       and s.date_str   = p_date
       and s.status in ('booked', 'confirmed')
       and (p_exclude is null or s.id <> p_exclude)
       -- Half-open overlap: touching appointments (end == start) don't clash.
       and s.start_ms < p_end
       and p_start   < s.end_ms
  );
$$;


-- ---------------------------------------------------------------------------
-- create_booking - conflict-checked insert of a booking + its slot mirror.
--
-- p_booking is a jsonb object whose keys are public.bookings column names. `id`
-- must be supplied by the caller (crypto.randomUUID()) so the same id can be
-- used as the Stripe idempotency key before the row exists.
-- ---------------------------------------------------------------------------
create function public.create_booking(p_booking jsonb)
returns public.bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new      public.bookings;
  v_business uuid   := (p_booking->>'business_id')::uuid;
  v_staff    text   := p_booking->>'staff_id';
  v_date     text   := p_booking->>'date_str';
  v_start    bigint := (p_booking->>'start_ms')::bigint;
  v_end      bigint := (p_booking->>'end_ms')::bigint;
begin
  if (p_booking->>'id') is null then
    raise exception 'create_booking requires an id';
  end if;

  perform public.booking_day_lock(v_business, v_staff, v_date);

  if public.booking_slot_conflicts(v_business, v_staff, v_date, v_start, v_end) then
    raise exception 'That time slot has just been taken. Please pick another.';
  end if;

  insert into public.bookings
  select (jsonb_populate_record(null::public.bookings, p_booking)).*
  returning * into v_new;

  insert into public.booking_slots (id, business_id, staff_id, date_str, start_ms, end_ms, status)
  values (v_new.id, v_business, v_staff, v_date, v_start, v_end, 'booked');

  return v_new;
end;
$$;


-- ---------------------------------------------------------------------------
-- reschedule_booking - moves an existing booking, re-checking for conflicts
-- while ignoring the booking's own slot.
-- ---------------------------------------------------------------------------
create function public.reschedule_booking(
  p_booking_id uuid,
  p_staff      text,
  p_date       text,
  p_start      bigint,
  p_end        bigint,
  p_status     text default 'booked'
)
returns public.bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row      public.bookings;
  v_business uuid;
begin
  select business_id into v_business from public.bookings where id = p_booking_id;
  if v_business is null then
    raise exception 'Booking not found.';
  end if;

  perform public.booking_day_lock(v_business, p_staff, p_date);

  if public.booking_slot_conflicts(v_business, p_staff, p_date, p_start, p_end, p_booking_id) then
    raise exception 'That time slot has just been taken. Please pick another.';
  end if;

  update public.bookings
     set staff_id = p_staff,
         date_str = p_date,
         start_ms = p_start,
         end_ms   = p_end,
         status   = p_status
   where id = p_booking_id
  returning * into v_row;

  insert into public.booking_slots (id, business_id, staff_id, date_str, start_ms, end_ms, status)
  values (p_booking_id, v_business, p_staff, p_date, p_start, p_end, p_status)
  on conflict (id) do update set
    staff_id = excluded.staff_id,
    date_str = excluded.date_str,
    start_ms = excluded.start_ms,
    end_ms   = excluded.end_ms,
    status   = excluded.status;

  return v_row;
end;
$$;


-- Keeps the availability mirror in step when only the status changes.
create function public.set_booking_slot_status(p_booking_id uuid, p_status text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.booking_slots set status = p_status where id = p_booking_id;
$$;


-- ---------------------------------------------------------------------------
-- award_loyalty_points - atomic increment.
--
-- A read-modify-write from JS would drop concurrent awards; this cannot.
-- ---------------------------------------------------------------------------
create function public.award_loyalty_points(
  p_business uuid,
  p_customer uuid,
  p_points   integer,
  p_currency text default 'GBP'
)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.loyalty_accounts as la (business_id, customer_id, currency, points, status)
  values (p_business, p_customer, p_currency, greatest(p_points, 0), 'active')
  on conflict (business_id, customer_id) do update set
    points = la.points + greatest(excluded.points, 0);
$$;


-- Service-role only: every one of these is called from a trusted API route that
-- has already done its own authorization checks.
revoke all on function public.create_booking(jsonb) from public, anon, authenticated;
revoke all on function public.reschedule_booking(uuid, text, text, bigint, bigint, text) from public, anon, authenticated;
revoke all on function public.set_booking_slot_status(uuid, text) from public, anon, authenticated;
revoke all on function public.award_loyalty_points(uuid, uuid, integer, text) from public, anon, authenticated;


-- ============================================================================
-- SECTION: 0005_usage_billing.sql
-- ============================================================================

-- Usage-based monetisation.
--
-- The flat Studio/Salon tiers from 0003 are replaced by: free forever with the
-- owner's own seat, then pay as you grow —
--
--   * £8/month per additional staff seat  (public.business_seats)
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
-- business_seats — the billing record for staff seats.
--
-- profiles.role='staff' is the functional truth, but it carries businessId
-- inside the `extra` jsonb blob, which is a poor thing to invoice from. This
-- table is the auditable record billing reads.
--
-- BILLABLE = 'pending' + 'active'. Pending must count, or a vendor could queue
-- unlimited invitations for free. The owner's own seat is never a row here — it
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
-- SMS credits. Email is free and unmetered — nothing below touches it.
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
-- payout_requests — same-day payouts.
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


-- ============================================================================
-- SECTION: 0006_stripe_connect_sample.sql
-- ============================================================================

-- Stripe Connect V2 sample integration.
--
-- Standalone demo table. Nothing in the live marketplace reads it, so this
-- migration is safe to skip if you only want to run the sample without a
-- database — the sample degrades to reading accounts straight from Stripe.
--
-- What it stores: the mapping from a SAMPLE SELLER to their V2 connected
-- account id. That mapping is the one thing you cannot rebuild from Stripe
-- alone, because Stripe has no idea which of your users owns which account.
--
-- What it deliberately does NOT store: onboarding status, capability status, or
-- requirements. Those change underneath you (regulators, card networks, Stripe
-- risk review), so the sample always reads them live from the Accounts API and
-- treats Stripe as the only source of truth.
--
-- Re-runnable, same convention as 0001/0003/0005: this migration owns the table,
-- so it drops first.

drop table if exists public.sample_connect_sellers cascade;

create table public.sample_connect_sellers (
  -- The seller's identity in YOUR system. In a real integration this would be a
  -- foreign key to your users table; the sample keys on an email so it can be
  -- driven entirely from the demo UI with no login.
  seller_email      text primary key,
  display_name      text not null,

  -- The V2 connected account id (acct_...). Unique: one account per seller, and
  -- the constraint stops a double-submitted form creating a second account that
  -- would then be orphaned.
  stripe_account_id text not null unique,

  created_at        timestamptz not null default now()
);

-- The storefront lists sellers newest-first.
create index sample_connect_sellers_created_idx
  on public.sample_connect_sellers (created_at desc);

-- RLS on, with no policies: this table is only ever touched by the service-role
-- client in the sample's API routes. Anon/authenticated browser clients get
-- nothing, which is correct — seller email addresses are not public data.
alter table public.sample_connect_sellers enable row level security;


-- ============================================================================
-- SECTION: 0007_widen_trust_state.sql
-- ============================================================================

-- Widen businesses.trust_state to the six states the application actually models.
--
-- WHY THE CONSTRAINT IS THE BUG, NOT THE CODE
--
-- 0001 constrained this column to ('pending','verified','rejected'), but nothing
-- in the app ever writes 'pending':
--
--   * src/lib/onboarding.ts declares a six-member TrustState union
--   * src/app/api/account/onboarding/route.ts writes 'contact_pending' on every
--     intermediate save and 'evidence_pending' on completion
--   * src/app/api/admin/users/route.ts accepts five of the six
--   * src/lib/publicDataSafety.mjs hides 'rejected'/'suspended', which only
--     makes sense in the wider vocabulary
--   * businesses.listing_status already allows 'suspended'
--
-- The practical effect of the mismatch: EVERY business onboarding save failed
-- with 23514, so no business could ever complete onboarding. The admin
-- "Suspend" button violated the same constraint.
--
-- Narrowing the code instead would mean collapsing 'contact_pending' (we have
-- your details) and 'evidence_pending' (we are waiting on your insurance
-- evidence), which carry distinct product meaning, and rewriting the admin
-- verification flow. That is a product change disguised as a bug fix.
--
-- No visibility regression: the "businesses public read published" RLS policy
-- keys on listing_status, not trust_state, and publicDataSafety already treats
-- anything that is not rejected/suspended as visible - exactly how 'pending'
-- behaved.
--
-- Re-runnable.

-- 1. Drop first. The UPDATE below would fail validation against the old CHECK.
alter table public.businesses
  drop constraint if exists businesses_trust_state_check;

-- 2. Migrate the only legacy value. 'pending' was the 0001 default and means
--    "we have not verified their contact details yet", i.e. contact_pending.
update public.businesses
   set trust_state = 'contact_pending'
 where trust_state = 'pending';

-- 3. Move the default. 0002's handle_new_user inserts businesses rows WITHOUT a
--    trust_state, so the column default is what every trigger-created business
--    gets - and 'pending' would immediately violate the new constraint.
alter table public.businesses
  alter column trust_state set default 'contact_pending';

-- 4. Re-add, widened.
alter table public.businesses
  add constraint businesses_trust_state_check
  check (trust_state in (
    'contact_pending',   -- registered, contact details not yet verified
    'contact_verified',  -- email + phone confirmed
    'evidence_pending',  -- onboarding finished, awaiting insurance/qualification review
    'verified',          -- fully reviewed, badge shown
    'rejected',          -- failed review, hidden from listings
    'suspended'          -- previously verified, withdrawn by an admin
  ));

