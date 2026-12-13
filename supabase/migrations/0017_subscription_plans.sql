-- Three subscription tiers: free / small / big.
--
-- vendor_subscriptions.plan_id was pinned to a single legal value by
-- 0010_usage_billing.sql:33-41 (`check (plan_id = 'free')`) when the tier
-- ladder was removed in favour of "everything included, pay per usage". The
-- model has changed again - there are real tiers now - so the constraint has
-- to be widened before any plan other than free can even be stored.
--
-- The plan a business is on decides: bookings per month, staff seats, whether
-- the storefront and SMS reminders are available, offer quota and duration,
-- and the commission rate on every booking. All of those limits live in
-- src/lib/plans.ts; this migration only provides somewhere to record which
-- plan applies.

alter table public.vendor_subscriptions drop constraint if exists vendor_subscriptions_plan_id_check;

-- Anything unrecognised becomes 'free'. Defensive: an unknown value must
-- never be readable as a paid tier (src/lib/plans.ts toPlanId does the same).
update public.vendor_subscriptions
   set plan_id = 'free'
 where plan_id is null or plan_id not in ('free', 'small', 'big');

alter table public.vendor_subscriptions
  add constraint vendor_subscriptions_plan_id_check
  check (plan_id in ('free', 'small', 'big'));

alter table public.vendor_subscriptions
  add column if not exists plan_interval text
    check (plan_interval is null or plan_interval in ('monthly', 'annual')),
  -- When the paid period ends. Distinct from current_period_end, which
  -- mirrors the Stripe SEAT subscription; the plan may be bought as a one-off
  -- annual payment (Klarna instalments cannot be a recurring subscription),
  -- in which case there is no Stripe subscription to read a period from.
  add column if not exists plan_expires_at timestamptz;

comment on column public.vendor_subscriptions.plan_id is
  'free | small | big. Limits for each live in src/lib/plans.ts.';


-- ---------------------------------------------------------------------------
-- Supporting index for the Free booking quota.
--
-- The quota asks "how many bookings has this business taken this month",
-- which without this index is a scan of every booking the business has ever
-- taken, on the create path of every single booking.
-- ---------------------------------------------------------------------------
create index if not exists bookings_business_created_idx
  on public.bookings (business_id, created_at);

-- Same question for the offer quota.
create index if not exists special_offers_business_created_idx
  on public.special_offers (business_id, created_at);


-- ---------------------------------------------------------------------------
-- Which plan a payment was taken under.
--
-- The commission rate is already frozen onto booking_payments at intent
-- creation and never recomputed, because a customer is owed the rate that
-- applied when they paid. The plan it came from must be frozen with it, or a
-- refund or dispute months later cannot answer "why was this 6%?".
-- ---------------------------------------------------------------------------
alter table public.booking_payments
  add column if not exists plan_at_charge text not null default 'free'
    check (plan_at_charge in ('free', 'small', 'big'));
