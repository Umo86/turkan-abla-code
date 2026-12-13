-- 0069 (r58): a business's OWN Stripe API keys.
--
-- A business owner can paste their own Stripe secret key (restricted key
-- recommended) and publishable key; card payments for their bookings and
-- shop then go straight to their own Stripe account (src/lib/businessStripeKeys.ts).
-- Stripe Connect stays as the second option.
--
-- Additive and idempotent. Three things:
--
--   1. public.business_stripe_keys - server-only (the 0036 integration_tokens
--      pattern): RLS on with NO policies and every grant to the browser-facing
--      roles revoked, so nothing here is readable through the Data API. The
--      secret key and the webhook signing secret are stored ONLY encrypted by
--      the app (AES-256-GCM, "v1:<iv>:<tag>:<ciphertext>"); CHECK constraints
--      refuse anything that looks like a raw key.
--   2. public.business_stripe_customers - the customer's Stripe Customer in a
--      business's OWN account (cards saved there for no-show fees). Keyed by
--      business AND Stripe account, so a card saved for one business/account
--      can never be charged under another. Server-only as well.
--   3. businesses.own_stripe_charges_enabled - a plain nullable boolean (no
--      secret): null when no own keys are saved, else whether that account
--      can take charges. The booking pages read it next to
--      stripe_connect_charges_enabled (own keys take precedence).

create table if not exists public.business_stripe_keys (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  secret_key_encrypted text not null,
  publishable_key text not null,
  stripe_account_id text not null,
  account_name text,
  account_country text,
  default_currency text,
  charges_enabled boolean not null default false,
  mode text not null,
  key_kind text not null default 'restricted',
  secret_key_last4 text not null,
  webhook_secret_encrypted text,
  webhook_endpoint_id text,
  last_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text
);

alter table public.business_stripe_keys drop constraint if exists business_stripe_keys_secret_encrypted_check;
alter table public.business_stripe_keys
  add constraint business_stripe_keys_secret_encrypted_check
  check (secret_key_encrypted ~ '^v1:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]+$');

alter table public.business_stripe_keys drop constraint if exists business_stripe_keys_webhook_encrypted_check;
alter table public.business_stripe_keys
  add constraint business_stripe_keys_webhook_encrypted_check
  check (webhook_secret_encrypted is null or webhook_secret_encrypted ~ '^v1:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]+$');

alter table public.business_stripe_keys drop constraint if exists business_stripe_keys_mode_check;
alter table public.business_stripe_keys
  add constraint business_stripe_keys_mode_check check (mode in ('live', 'test'));

alter table public.business_stripe_keys drop constraint if exists business_stripe_keys_kind_check;
alter table public.business_stripe_keys
  add constraint business_stripe_keys_kind_check check (key_kind in ('secret', 'restricted'));

-- The publishable key is public by design, but must be one, in the row's mode.
alter table public.business_stripe_keys drop constraint if exists business_stripe_keys_publishable_check;
alter table public.business_stripe_keys
  add constraint business_stripe_keys_publishable_check
  check (publishable_key ~ ('^pk_' || mode || '_[0-9A-Za-z]+$'));

alter table public.business_stripe_keys drop constraint if exists business_stripe_keys_account_check;
alter table public.business_stripe_keys
  add constraint business_stripe_keys_account_check check (stripe_account_id ~ '^acct_[0-9A-Za-z]+$');

alter table public.business_stripe_keys drop constraint if exists business_stripe_keys_last4_check;
alter table public.business_stripe_keys
  add constraint business_stripe_keys_last4_check check (secret_key_last4 ~ '^[0-9A-Za-z]{4}$');

alter table public.business_stripe_keys enable row level security;

create table if not exists public.business_stripe_customers (
  business_id uuid not null references public.businesses(id) on delete cascade,
  stripe_account_id text not null,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  stripe_customer_id text not null,
  created_at timestamptz not null default now(),
  primary key (business_id, stripe_account_id, profile_id)
);

alter table public.business_stripe_customers drop constraint if exists business_stripe_customers_ids_check;
alter table public.business_stripe_customers
  add constraint business_stripe_customers_ids_check
  check (stripe_account_id ~ '^acct_[0-9A-Za-z]+$' and stripe_customer_id ~ '^cus_[0-9A-Za-z]+$');

create index if not exists business_stripe_customers_profile_idx on public.business_stripe_customers (profile_id);

alter table public.business_stripe_customers enable row level security;

-- PUBLIC plus the Data API roles. Roles that do not exist in this environment
-- (Supabase has anon, Neon has anonymous) are skipped rather than failing.
revoke all on public.business_stripe_keys from public;
revoke all on public.business_stripe_customers from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'anonymous', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.business_stripe_keys from %I', r);
      execute format('revoke all on public.business_stripe_customers from %I', r);
    end if;
  end loop;
end $$;

comment on table public.business_stripe_keys is
  'r58: a business''s own Stripe keys. Secret key and webhook secret AES-256-GCM encrypted by the app (BUSINESS_KEYS_ENCRYPTION_KEY). Server-only: RLS on, no policies, no browser grants.';
comment on table public.business_stripe_customers is
  'r58: a customer''s Stripe Customer inside a business''s OWN Stripe account (saved cards for no-show fees). Server-only.';

alter table public.businesses
  add column if not exists own_stripe_charges_enabled boolean;

comment on column public.businesses.own_stripe_charges_enabled is
  'r58: null = no own Stripe keys saved; true/false = own keys saved and whether that account can take charges (mirrors business_stripe_keys.charges_enabled). Own keys take precedence over Connect. Written by the server only.';

-- Server-written only, like 0064's payment columns: no browser role may set it.
do $$
declare
  r record;
begin
  for r in select rolname from pg_roles where rolname in ('anon', 'anonymous', 'authenticated') loop
    execute format('revoke insert (own_stripe_charges_enabled), update (own_stripe_charges_enabled) on public.businesses from %I', r.rolname);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- The paid "We set up Stripe for you" service (£9 one-off, platform Stripe).
-- One row per paid Checkout session (unique: a redelivered webhook cannot
-- record it twice). Server-only like the tables above; the admin panel (/gs)
-- reads and marks rows done through the server.
-- ---------------------------------------------------------------------------
create table if not exists public.stripe_setup_requests (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  stripe_session_id text not null unique,
  amount_minor integer not null,
  currency text not null default 'gbp',
  contact_email text,
  -- E.164, from Checkout's phone collection (so the team can call to set up).
  contact_phone text,
  locale text,
  status text not null default 'open',
  paid_at timestamptz not null default now(),
  done_at timestamptz,
  done_by text
);

alter table public.stripe_setup_requests drop constraint if exists stripe_setup_requests_status_check;
alter table public.stripe_setup_requests
  add constraint stripe_setup_requests_status_check check (status in ('open', 'done'));

create index if not exists stripe_setup_requests_business_idx on public.stripe_setup_requests (business_id, status);

alter table public.stripe_setup_requests add column if not exists contact_phone text;
alter table public.stripe_setup_requests drop constraint if exists stripe_setup_requests_phone_check;
alter table public.stripe_setup_requests
  add constraint stripe_setup_requests_phone_check check (contact_phone is null or contact_phone ~ '^\+[1-9][0-9]{6,14}$');

alter table public.stripe_setup_requests enable row level security;
revoke all on public.stripe_setup_requests from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'anonymous', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.stripe_setup_requests from %I', r);
    end if;
  end loop;
end $$;

comment on table public.stripe_setup_requests is
  'r58: paid "We set up Stripe for you" requests (GBP 9 one-off on the platform Stripe account). Server-only.';
