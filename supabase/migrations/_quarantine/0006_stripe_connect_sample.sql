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
