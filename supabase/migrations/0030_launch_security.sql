-- 0030: pre-launch security lockdown.
--
-- 1) bookings.created_by records WHO wrote the row (customer self-booking vs
--    the business adding it from the dashboard). The no-show fee charge path
--    refuses to bill a saved card unless the booking was created by the
--    customer themselves, so a business can no longer invent a booking against
--    an arbitrary customer id and charge their card by marking it a no-show.
-- 2) bookings.policy_agreed_at records the moment the customer ticked the
--    cancellation/no-show policy consent in the booking flow. Off-session
--    charges require it (Stripe merchant-initiated-transaction rules and UK
--    consumer law both need an explicit mandate).
-- 3) reviews: the old "public read using (true)" policy exposed customer_id
--    (account ids) to anyone, signed out included - which is exactly the
--    identifier needed to aim a forged booking at someone. Public readers now
--    get the reviews_public VIEW, which leaves customer_id out; the author and
--    the reviewed business keep base-table access via scoped policies.

alter table public.bookings add column if not exists created_by uuid;
alter table public.bookings add column if not exists policy_agreed_at bigint;

comment on column public.bookings.created_by is
  'auth uid that created the row. Customer self-bookings have created_by = customer_id; '
  'dashboard bookings have created_by = business_id (or a staff uid). Off-session '
  'no-show fees are only ever charged when created_by = customer_id.';
comment on column public.bookings.policy_agreed_at is
  'Epoch millis when the customer explicitly agreed to the cancellation/no-show '
  'policy during booking. Required before any off-session no-show fee.';

-- Reviews: replace the world-readable base table with a column-limited view.
drop policy if exists "reviews public read" on public.reviews;

-- The reviewed business may read its own reviews in full (it needs customer_id
-- to link a review to its client records; the reviewer is already a known
-- customer of that business).
drop policy if exists "reviews business read" on public.reviews;
create policy "reviews business read" on public.reviews
  for select to authenticated using (public.is_business_owner(business_id));

-- security_invoker = off (the default): the view runs as its owner, so it can
-- read the base table that anon can no longer reach. The column list IS the
-- security boundary - customer_id is deliberately absent.
drop view if exists public.reviews_public;
create view public.reviews_public as
  select
    id,
    business_id,
    business_name,
    customer_name,
    rating,
    comment,
    created_at
  from public.reviews;

grant select on public.reviews_public to anon, authenticated;

comment on view public.reviews_public is
  'Publicly readable review fields. Anonymous and customer clients must use this, '
  'never public.reviews - RLS cannot filter columns, so the base table would '
  'expose customer_id (account ids) to anyone.';
