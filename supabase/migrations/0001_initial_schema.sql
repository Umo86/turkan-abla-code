-- Turkan Abla initial Supabase schema (migration off Firebase Firestore)
-- Money is stored in minor units (integer). Epoch-millis values from Firestore
-- become bigint columns. RLS is enabled on every table; trusted server routes
-- use the service-role key (which bypasses RLS).

-- Clean slate: makes this script safe to re-run (pre-launch, no data to keep).
-- CASCADE also removes the policies, indexes and triggers on these tables.
drop table if exists public.rate_limits cascade;
drop table if exists public.platform_config cascade;
drop table if exists public.admin_audit_log cascade;
drop table if exists public.staff_invites cascade;
drop table if exists public.waitlist cascade;
drop table if exists public.reviews cascade;
drop table if exists public.vouchers cascade;
drop table if exists public.offer_boosts cascade;
drop table if exists public.special_offers cascade;
drop table if exists public.clients cascade;
drop table if exists public.booking_slots cascade;
drop table if exists public.bookings cascade;
drop table if exists public.orders cascade;
drop table if exists public.loyalty_accounts cascade;
drop table if exists public.gift_cards cascade;
drop table if exists public.shipping_settings cascade;
drop table if exists public.promotion_redemptions cascade;
drop table if exists public.promotions cascade;
drop table if exists public.products cascade;
drop table if exists public.services cascade;
drop table if exists public.businesses cascade;
drop table if exists public.profiles cascade;
drop function if exists public.is_business_owner(uuid) cascade;
drop function if exists public.touch_updated_at() cascade;

-- Helper: is the current user the owner of the given business id?
create or replace function public.is_business_owner(biz uuid)
returns boolean
language sql
stable
security invoker
as $$
  select biz = (select auth.uid());
$$;


-- profiles (was users/{uid} person record)
create table public.profiles (
  id                        uuid primary key references auth.users(id) on delete cascade,
  email                     text,
  role                      text not null default 'customer'
                              check (role in ('customer','business','staff','admin')),
  display_name              text,
  nickname                  text,
  avatar                    text,
  phone_number              text,
  date_of_birth             date,
  birthday_day              smallint,
  birthday_month            smallint,
  birthday_confirmed        boolean not null default false,
  age_verified_at           bigint,
  onboarding_completed      boolean not null default false,
  accepted_terms            boolean not null default false,
  email_verified            boolean not null default false,
  email_verified_at         bigint,
  phone_verified            boolean not null default false,
  phone_verified_at         bigint,
  referred_by_code          text,
  recommendation_preferences jsonb not null default '{}'::jsonb,
  stripe_customer_id        text,
  extra                     jsonb not null default '{}'::jsonb,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now()
);
alter table public.profiles enable row level security;

create policy "profiles self read"   on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "profiles self update" on public.profiles
  for update to authenticated using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);
create policy "profiles self insert" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);


-- businesses (was business fields + subcollection blobs on users/{uid})
create table public.businesses (
  id                uuid primary key references public.profiles(id) on delete cascade,
  owner_id          uuid not null references public.profiles(id) on delete cascade,
  company_name      text,
  business_name     text,
  slug              text unique,
  business_phone    text,
  borough           text,
  header_image      text,
  logo              text,
  listing_status    text not null default 'draft'
                      check (listing_status in ('draft','published','suspended')),
  trust_state       text not null default 'pending'
                      check (trust_state in ('pending','verified','rejected')),
  plan_id           text not null default 'free',
  rating_sum        integer not null default 0,
  rating_count      integer not null default 0,
  boosted_at        bigint,
  matching_profile  jsonb not null default '{}'::jsonb,
  hours             jsonb not null default '[]'::jsonb,
  staff             jsonb not null default '[]'::jsonb,
  settings          jsonb not null default '{}'::jsonb,
  extra             jsonb not null default '{}'::jsonb,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
alter table public.businesses enable row level security;
create index businesses_slug_idx on public.businesses (slug);
create index businesses_listing_status_idx on public.businesses (listing_status);

create policy "businesses public read published" on public.businesses
  for select to anon, authenticated using (listing_status = 'published');
create policy "businesses owner read"   on public.businesses
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy "businesses owner write"  on public.businesses
  for all to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);


-- services (was users/{uid}/services)
create table public.services (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references public.businesses(id) on delete cascade,
  category        text,
  name            text not null,
  duration_minutes integer not null default 0,
  price_minor     integer not null default 0,
  currency        text not null default 'GBP' check (currency in ('GBP','TRY')),
  delivery_modes  jsonb not null default '[]'::jsonb,
  lead_time_hours integer not null default 0,
  active          boolean not null default true,
  staff_ids       jsonb not null default '[]'::jsonb,
  extra           jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
alter table public.services enable row level security;
create index services_business_idx on public.services (business_id);
create policy "services public read active" on public.services
  for select to anon, authenticated using (active = true);
create policy "services owner all" on public.services
  for all to authenticated
  using (public.is_business_owner(business_id))
  with check (public.is_business_owner(business_id));


-- products (was users/{uid}/products)
create table public.products (
  id                uuid primary key default gen_random_uuid(),
  business_id       uuid not null references public.businesses(id) on delete cascade,
  kind              text not null default 'physical' check (kind in ('physical','gift_card')),
  name              text not null,
  description       text,
  sku               text,
  price_minor       integer not null default 0,
  currency          text not null default 'GBP' check (currency in ('GBP','TRY')),
  stock             integer not null default 0,
  stock_reserved    integer not null default 0,
  images            jsonb not null default '[]'::jsonb,
  active            boolean not null default true,
  fulfillment_modes jsonb not null default '[]'::jsonb,
  extra             jsonb not null default '{}'::jsonb,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
alter table public.products enable row level security;
create index products_business_idx on public.products (business_id);
create policy "products public read active" on public.products
  for select to anon, authenticated using (active = true);
create policy "products owner all" on public.products
  for all to authenticated
  using (public.is_business_owner(business_id))
  with check (public.is_business_owner(business_id));


-- promotions (was users/{uid}/promotions and top-level promotions)
create table public.promotions (
  id                  uuid primary key default gen_random_uuid(),
  business_id         uuid not null references public.businesses(id) on delete cascade,
  code                text not null,
  type                text not null check (type in ('percentage','fixed')),
  value               integer not null default 0,
  minimum_spend_minor integer not null default 0,
  expires_at          bigint,
  maximum_uses        integer,
  per_customer_limit  integer,
  status              text not null default 'active' check (status in ('active','paused','expired')),
  eligible_product_ids jsonb not null default '[]'::jsonb,
  used_count          integer not null default 0,
  reserved_count      integer not null default 0,
  extra               jsonb not null default '{}'::jsonb,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (business_id, code)
);
alter table public.promotions enable row level security;
create index promotions_business_idx on public.promotions (business_id);
create policy "promotions owner all" on public.promotions
  for all to authenticated
  using (public.is_business_owner(business_id))
  with check (public.is_business_owner(business_id));


-- promotion_redemptions (was top-level promotionRedemptions)
create table public.promotion_redemptions (
  id            uuid primary key default gen_random_uuid(),
  promotion_id  uuid not null references public.promotions(id) on delete cascade,
  business_id   uuid not null references public.businesses(id) on delete cascade,
  customer_id   uuid references public.profiles(id) on delete set null,
  order_id      uuid,
  created_at    timestamptz not null default now()
);
alter table public.promotion_redemptions enable row level security;
create index promotion_redemptions_promo_idx on public.promotion_redemptions (promotion_id);
create policy "promo redemptions owner read" on public.promotion_redemptions
  for select to authenticated using (public.is_business_owner(business_id));


-- shipping_settings (was users/{uid}/settings/shipping)
create table public.shipping_settings (
  business_id                 uuid primary key references public.businesses(id) on delete cascade,
  currency                    text not null default 'GBP' check (currency in ('GBP','TRY')),
  collection_enabled          boolean not null default false,
  shipping_enabled            boolean not null default false,
  supported_countries         jsonb not null default '[]'::jsonb,
  flat_rate_minor             integer not null default 0,
  free_shipping_threshold_minor integer,
  extra                       jsonb not null default '{}'::jsonb,
  updated_at                  timestamptz not null default now()
);
alter table public.shipping_settings enable row level security;
create policy "shipping public read" on public.shipping_settings
  for select to anon, authenticated using (true);
create policy "shipping owner all" on public.shipping_settings
  for all to authenticated
  using (public.is_business_owner(business_id))
  with check (public.is_business_owner(business_id));


-- gift_cards (was top-level giftCards)
create table public.gift_cards (
  id                    uuid primary key default gen_random_uuid(),
  business_id           uuid not null references public.businesses(id) on delete cascade,
  currency              text not null default 'GBP' check (currency in ('GBP','TRY')),
  masked_code           text,
  initial_balance_minor integer not null default 0,
  balance_minor         integer not null default 0,
  reserved_minor        integer not null default 0,
  status                text not null default 'active'
                          check (status in ('active','redeemed','expired','suspended')),
  purchaser_id          uuid references public.profiles(id) on delete set null,
  owner_id              uuid references public.profiles(id) on delete set null,
  recipient_name        text,
  recipient_email       text,
  message               text,
  expires_at            bigint,
  extra                 jsonb not null default '{}'::jsonb,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
alter table public.gift_cards enable row level security;
create index gift_cards_business_idx on public.gift_cards (business_id);
create index gift_cards_purchaser_idx on public.gift_cards (purchaser_id);
create policy "gift_cards owner business read" on public.gift_cards
  for select to authenticated using (public.is_business_owner(business_id));
create policy "gift_cards purchaser read" on public.gift_cards
  for select to authenticated using ((select auth.uid()) = purchaser_id);


-- loyalty_accounts (was top-level loyaltyAccounts)
create table public.loyalty_accounts (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references public.businesses(id) on delete cascade,
  customer_id     uuid not null references public.profiles(id) on delete cascade,
  currency        text not null default 'GBP' check (currency in ('GBP','TRY')),
  points          integer not null default 0,
  reserved_points integer not null default 0,
  status          text not null default 'active' check (status in ('active','suspended')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (business_id, customer_id)
);
alter table public.loyalty_accounts enable row level security;
create index loyalty_business_idx on public.loyalty_accounts (business_id);
create policy "loyalty customer read" on public.loyalty_accounts
  for select to authenticated using ((select auth.uid()) = customer_id);
create policy "loyalty business read" on public.loyalty_accounts
  for select to authenticated using (public.is_business_owner(business_id));


-- orders (was top-level orders)
create table public.orders (
  id                       uuid primary key default gen_random_uuid(),
  business_id              uuid not null references public.businesses(id) on delete cascade,
  customer_id              uuid references public.profiles(id) on delete set null,
  lines                    jsonb not null default '[]'::jsonb,
  quote                    jsonb not null default '{}'::jsonb,
  payment_status           text not null default 'pending'
                             check (payment_status in ('pending','paid','failed','expired','not_required')),
  order_status             text not null default 'pending'
                             check (order_status in ('pending','processing','ready','shipped','completed','cancelled')),
  fulfillment              jsonb not null default '{}'::jsonb,
  stripe_session_id        text,
  stripe_payment_intent_id text,
  idempotency_key          text,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
alter table public.orders enable row level security;
create index orders_business_idx on public.orders (business_id);
create index orders_customer_idx on public.orders (customer_id);
create unique index orders_idempotency_idx on public.orders (idempotency_key)
  where idempotency_key is not null;
create policy "orders customer read" on public.orders
  for select to authenticated using ((select auth.uid()) = customer_id);
create policy "orders business read" on public.orders
  for select to authenticated using (public.is_business_owner(business_id));


-- bookings (was top-level bookings)
create table public.bookings (
  id                  uuid primary key default gen_random_uuid(),
  business_id         uuid not null references public.businesses(id) on delete cascade,
  business_name       text,
  customer_id         uuid references public.profiles(id) on delete set null,
  customer_name       text,
  customer_email      text,
  customer_phone      text,
  staff_id            text,
  staff_name          text,
  service_id          uuid,
  service_name        text,
  price               integer not null default 0,
  duration_mins       integer not null default 0,
  date_str            text not null,
  time_str            text not null,
  start_ms            bigint not null,
  end_ms              bigint not null,
  status              text not null default 'booked'
                        check (status in ('booked','confirmed','completed','cancelled','no_show')),
  channel             text not null default 'direct'
                        check (channel in ('marketplace','widget','direct')),
  cancellation_reason text,
  created_at          bigint not null
);
alter table public.bookings enable row level security;
create index bookings_business_idx on public.bookings (business_id);
create index bookings_customer_idx on public.bookings (customer_id);
create index bookings_date_idx on public.bookings (business_id, date_str);
create policy "bookings customer read" on public.bookings
  for select to authenticated using ((select auth.uid()) = customer_id);
create policy "bookings business read" on public.bookings
  for select to authenticated using (public.is_business_owner(business_id));


-- booking_slots (PII-free availability mirror, same id as its booking)
create table public.booking_slots (
  id          uuid primary key references public.bookings(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  staff_id    text,
  date_str    text not null,
  start_ms    bigint not null,
  end_ms      bigint not null,
  status      text not null
);
alter table public.booking_slots enable row level security;
create index booking_slots_lookup_idx on public.booking_slots (business_id, date_str);
create policy "booking_slots signed-in read" on public.booking_slots
  for select to authenticated using (true);


-- clients (was users/{uid}/clients, owner-only CRM records)
create table public.clients (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  name          text,
  email         text,
  phone         text,
  avatar        text,
  status        text default 'Active',
  last_visit    text,
  total_spent   integer not null default 0,
  visit_count   integer not null default 0,
  cancel_count  integer not null default 0,
  no_show_count integer not null default 0,
  data          jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table public.clients enable row level security;
create index clients_business_idx on public.clients (business_id);
create policy "clients owner all" on public.clients
  for all to authenticated
  using (public.is_business_owner(business_id))
  with check (public.is_business_owner(business_id));


-- special_offers (was top-level specialOffers)
create table public.special_offers (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null references public.businesses(id) on delete cascade,
  title            text not null,
  description      text,
  original_price   integer not null default 0,
  discounted_price integer not null default 0,
  currency         text not null default 'GBP' check (currency in ('GBP','TRY')),
  offer_type       text not null default 'services',
  services         jsonb not null default '[]'::jsonb,
  quantity         integer,
  sold             integer not null default 0,
  is_flash_sale    boolean not null default false,
  session_count    integer,
  image_url        text,
  status           text not null default 'active',
  expires_at       text,
  boosted_at       bigint,
  extra            jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
alter table public.special_offers enable row level security;
create index special_offers_business_idx on public.special_offers (business_id);
create policy "special_offers public read active" on public.special_offers
  for select to anon, authenticated using (status = 'active');
create policy "special_offers owner all" on public.special_offers
  for all to authenticated
  using (public.is_business_owner(business_id))
  with check (public.is_business_owner(business_id));


-- offer_boosts (was top-level offerBoosts)
create table public.offer_boosts (
  id           uuid primary key default gen_random_uuid(),
  offer_id     uuid references public.special_offers(id) on delete cascade,
  business_id  uuid not null references public.businesses(id) on delete cascade,
  status       text not null default 'active',
  starts_at    bigint,
  ends_at      bigint,
  extra        jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);
alter table public.offer_boosts enable row level security;
create index offer_boosts_offer_idx on public.offer_boosts (offer_id);
create policy "offer_boosts owner read" on public.offer_boosts
  for select to authenticated using (public.is_business_owner(business_id));


-- vouchers (was top-level vouchers)
create table public.vouchers (
  id                 uuid primary key default gen_random_uuid(),
  offer_id           uuid,
  offer_title        text,
  business_id        uuid not null references public.businesses(id) on delete cascade,
  business_name      text,
  customer_id        uuid references public.profiles(id) on delete set null,
  customer_name      text,
  customer_email     text,
  code               text not null,
  amount_paid        integer not null default 0,
  original_price     integer not null default 0,
  status             text not null default 'valid' check (status in ('valid','redeemed','expired')),
  stripe_session_id  text,
  purchased_at       bigint,
  expires_at         text,
  redeemed_at        bigint,
  sessions_total     integer,
  sessions_remaining integer,
  created_at         timestamptz not null default now()
);
alter table public.vouchers enable row level security;
create index vouchers_business_code_idx on public.vouchers (business_id, code);
create index vouchers_customer_idx on public.vouchers (customer_id);
create policy "vouchers customer read" on public.vouchers
  for select to authenticated using ((select auth.uid()) = customer_id);
create policy "vouchers business all" on public.vouchers
  for all to authenticated
  using (public.is_business_owner(business_id))
  with check (public.is_business_owner(business_id));


-- reviews (was top-level reviews)
create table public.reviews (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  business_name text,
  customer_id   uuid not null references public.profiles(id) on delete cascade,
  customer_name text,
  rating        smallint not null check (rating between 1 and 5),
  comment       text,
  created_at    bigint not null,
  unique (business_id, customer_id)
);
alter table public.reviews enable row level security;
create index reviews_business_idx on public.reviews (business_id);
create index reviews_customer_idx on public.reviews (customer_id);
create policy "reviews public read" on public.reviews
  for select to anon, authenticated using (true);
create policy "reviews author write" on public.reviews
  for all to authenticated
  using ((select auth.uid()) = customer_id)
  with check ((select auth.uid()) = customer_id);


-- waitlist (was top-level waitlist)
create table public.waitlist (
  id             uuid primary key default gen_random_uuid(),
  business_id    uuid not null references public.businesses(id) on delete cascade,
  customer_id    uuid references public.profiles(id) on delete set null,
  customer_name  text,
  customer_email text,
  customer_phone text,
  service_id     uuid,
  date_str       text,
  notes          text,
  status         text not null default 'waiting',
  extra          jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now()
);
alter table public.waitlist enable row level security;
create index waitlist_business_idx on public.waitlist (business_id);
create policy "waitlist business all" on public.waitlist
  for all to authenticated
  using (public.is_business_owner(business_id))
  with check (public.is_business_owner(business_id));
create policy "waitlist customer read" on public.waitlist
  for select to authenticated using ((select auth.uid()) = customer_id);


-- staff_invites (was top-level staffInvites)
create table public.staff_invites (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  email         text not null,
  role          text,
  token         text unique,
  status        text not null default 'pending'
                  check (status in ('pending','accepted','revoked','expired')),
  invited_by    uuid references public.profiles(id) on delete set null,
  accepted_by   uuid references public.profiles(id) on delete set null,
  expires_at    bigint,
  extra         jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);
alter table public.staff_invites enable row level security;
create index staff_invites_business_idx on public.staff_invites (business_id);
create index staff_invites_email_idx on public.staff_invites (email);
create policy "staff_invites business all" on public.staff_invites
  for all to authenticated
  using (public.is_business_owner(business_id))
  with check (public.is_business_owner(business_id));


-- admin_audit_log (was top-level adminAuditLog) - service-role only
create table public.admin_audit_log (
  id          uuid primary key default gen_random_uuid(),
  actor_id    uuid references public.profiles(id) on delete set null,
  actor_email text,
  action      text not null,
  target      text,
  detail      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
alter table public.admin_audit_log enable row level security;


-- platform_config (was top-level platformConfig / platformPricing)
create table public.platform_config (
  key        text primary key,
  value      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.platform_config enable row level security;
create policy "platform_config public read" on public.platform_config
  for select to anon, authenticated using (true);


-- rate_limits (was top-level _rateLimits) - service-role only
create table public.rate_limits (
  id        text primary key,
  count     integer not null default 0,
  reset_at  timestamptz not null
);
alter table public.rate_limits enable row level security;


-- updated_at trigger for tables that track it
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles','businesses','services','products','promotions','shipping_settings',
    'gift_cards','loyalty_accounts','orders','clients','special_offers','platform_config'
  ] loop
    execute format(
      'create trigger touch_%1$s before update on public.%1$s
         for each row execute function public.touch_updated_at();', t);
  end loop;
end $$;
