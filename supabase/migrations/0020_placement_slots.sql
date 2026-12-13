-- ---------------------------------------------------------------------------
-- 0020 — placement slots: the paid homepage / category inventory, made scarce.
--
-- Until now a paid placement lived at businesses.extra.placements — a JSON
-- blob with no notion of supply. Anyone who paid got the slot, so "one of 6
-- places on the homepage" was marketing, not mechanics. This migration gives
-- placements their own table and, crucially, an oversell-proof grant function:
-- claim_placement_slot() counts the live holders and refuses the purchase when
-- the surface is full, all inside one advisory lock, so two simultaneous
-- checkouts can never both take the last slot.
--
-- THE CAPS ARE NOT STORED HERE. 6 homepage slots and 4 per category live in
-- src/lib/platformPricing.ts and are passed IN as p_cap — deliberately no copy
-- of them in SQL, because two sources of truth for a limit is how the sales
-- page ends up promising what the server does not enforce (the same rule 0019
-- follows for the SMS allowance, where the number lives in plans.ts).
--
-- Slots are sold as fixed windows (7 or 30 days, also passed in as p_days from
-- the Stripe session metadata). Expiry stays lazy — every reader filters on
-- ends_at > now() — consistent with every other boost; no cron, no cleanup.
--
-- Re-runnable, same convention as 0019: functions dropped first, create table
-- / index if not exists, policies dropped before they are re-created. The
-- backfill upserts on the session id so running it twice grants nothing twice.
-- ---------------------------------------------------------------------------

drop function if exists public.claim_placement_slot(uuid, text, text, integer, integer, text, integer, text) cascade;
drop function if exists public.placement_slots_taken(text, text) cascade;


-- ---------------------------------------------------------------------------
-- The inventory itself. One row per purchase, not per holder: an extension
-- buys a second row that starts where the current one ends, and the "how many
-- slots are taken" question is answered with count(DISTINCT business_id) so a
-- holder with two stacked rows still occupies exactly one slot.
-- ---------------------------------------------------------------------------
create table if not exists public.placement_slots (
  id                 uuid primary key default gen_random_uuid(),
  business_id        uuid not null references public.businesses(id) on delete cascade,
  kind               text not null check (kind in ('homepage','category')),
  category           text,          -- required for kind='category', null for homepage
  starts_at          timestamptz not null default now(),
  ends_at            timestamptz not null,
  status             text not null default 'active' check (status in ('active','refunded')),
  stripe_session_id  text not null,
  amount_minor       integer,
  currency           text,
  extra              jsonb,
  created_at         timestamptz not null default now(),
  constraint placement_slots_category_shape check (
    (kind = 'category' and category is not null and category <> '')
    or (kind = 'homepage' and category is null)
  )
);

-- Webhook/confirm idempotency: one grant per Checkout session, same discipline
-- as offer_boosts_session_idx (0011). The webhook and the same-session confirm
-- fallback both funnel into claim_placement_slot, and this index is what makes
-- the second arrival a 'duplicate' rather than a second week of placement.
create unique index if not exists placement_slots_session_idx
  on public.placement_slots (stripe_session_id);

-- Serves both "who is live on this surface" and the taken-count.
create index if not exists placement_slots_surface_idx
  on public.placement_slots (kind, category, ends_at)
  where status = 'active';

create index if not exists placement_slots_business_idx
  on public.placement_slots (business_id, ends_at desc);

alter table public.placement_slots enable row level security;

-- Owner may see their own purchases. Writes: SERVICE ROLE ONLY — there are
-- deliberately no insert/update/delete policies. 0003 dropped the businesses
-- owner-write policy for exactly this reason: a business must not be able to
-- promote itself for free from the browser.
drop policy if exists "placement_slots owner read" on public.placement_slots;
create policy "placement_slots owner read" on public.placement_slots
  for select to authenticated using (public.is_business_owner(business_id));


-- ---------------------------------------------------------------------------
-- Backfill the legacy businesses.extra.placements blobs, so already-sold
-- (unexpired) 7-day slots count against the new caps from day one and the JS
-- legacy read path can be deleted outright. The synthetic session id keeps the
-- upsert idempotent — re-running this migration grants nothing twice.
-- ---------------------------------------------------------------------------
insert into public.placement_slots (business_id, kind, category, starts_at, ends_at, status, stripe_session_id, extra)
select b.id, 'homepage', null, now(),
       to_timestamp(((b.extra->'placements'->'homepage'->>'until')::bigint) / 1000.0),
       'active', 'backfill:homepage:' || b.id, jsonb_build_object('backfilled', true)
  from public.businesses b
 where coalesce((b.extra->'placements'->'homepage'->>'until')::bigint, 0) > (extract(epoch from now()) * 1000)
on conflict (stripe_session_id) do nothing;

insert into public.placement_slots (business_id, kind, category, starts_at, ends_at, status, stripe_session_id, extra)
select b.id, 'category', b.extra->'placements'->'category'->>'category', now(),
       to_timestamp(((b.extra->'placements'->'category'->>'until')::bigint) / 1000.0),
       'active', 'backfill:category:' || b.id, jsonb_build_object('backfilled', true)
  from public.businesses b
 where coalesce((b.extra->'placements'->'category'->>'until')::bigint, 0) > (extract(epoch from now()) * 1000)
   and coalesce(b.extra->'placements'->'category'->>'category', '') <> ''
on conflict (stripe_session_id) do nothing;


-- ---------------------------------------------------------------------------
-- How many of a surface's slots are taken right now. DISTINCT businesses, not
-- rows: an extension purchase adds a second row for the same holder and must
-- not eat a slot. Used by the dashboard scarcity line ("4 of 6 slots taken")
-- and by the soft sold-out check at checkout creation; the AUTHORITATIVE count
-- happens inside claim_placement_slot, under its lock.
-- ---------------------------------------------------------------------------
create function public.placement_slots_taken(p_kind text, p_category text)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(distinct business_id)::integer
    from public.placement_slots
   where kind = p_kind
     and (p_kind = 'homepage' or category = p_category)
     and status = 'active'
     and ends_at > now();
$$;


-- ---------------------------------------------------------------------------
-- The one decision point for "does this payment get a slot".
--
-- Returns 'granted' | 'extended' | 'duplicate' | 'sold_out'. On 'sold_out' the
-- CALLER MUST REFUND — money was taken for a slot that no longer exists.
--
-- ATOMICITY IS THE WHOLE POINT. Two webhooks for two different businesses can
-- land in the same millisecond; without the lock both would read "5 of 6
-- taken" and both would insert, and the homepage would show seven sponsors.
-- There is no natural row to `for update` (the contested resource is the
-- ABSENCE of rows), so the surface is serialised with the same advisory-lock
-- primitive booking_day_lock (0004) uses for the empty diary day. Grants for
-- different categories hash to different keys and do not block each other.
-- ---------------------------------------------------------------------------
create function public.claim_placement_slot(
  p_business uuid,
  p_kind     text,
  p_category text,     -- null for homepage
  p_cap      integer,  -- 6 or 4, from src/lib/platformPricing.ts, never copied here
  p_days     integer,  -- 7 or 30, from the Stripe session metadata
  p_session  text,
  p_amount   integer,
  p_currency text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current timestamptz;
  v_taken   integer;
begin
  -- 1. Serialise the surface: one grant at a time per (kind, category).
  perform pg_advisory_xact_lock(
    hashtextextended('placement:' || p_kind || ':' || coalesce(p_category, ''), 0)
  );

  -- 2. Idempotency under the lock. Covers webhook redelivery AND the
  --    webhook-vs-confirm race: both callers funnel into this one function,
  --    whichever arrives second finds the row and does nothing.
  if exists (select 1 from public.placement_slots where stripe_session_id = p_session) then
    return 'duplicate';
  end if;

  -- 3. Extension path. A holder buying again stacks paid time from the current
  --    expiry rather than truncating it (same rule as the offer boost). An
  --    extension never consumes a slot — the holder already counts once in the
  --    distinct-count below.
  select max(ends_at) into v_current
    from public.placement_slots
   where business_id = p_business
     and kind = p_kind
     and (p_kind = 'homepage' or category = p_category)
     and status = 'active'
     and ends_at > now();

  if v_current is not null then
    insert into public.placement_slots
      (business_id, kind, category, starts_at, ends_at, status, stripe_session_id, amount_minor, currency)
    values
      (p_business, p_kind, p_category, v_current, v_current + (p_days || ' days')::interval,
       'active', p_session, p_amount, p_currency);
    return 'extended';
  end if;

  -- 4. Cap check under the lock. Same predicate as placement_slots_taken, but
  --    counted HERE so it includes every grant this lock has already admitted.
  --    The cap itself arrives as p_cap from platformPricing.ts.
  select count(distinct business_id) into v_taken
    from public.placement_slots
   where kind = p_kind
     and (p_kind = 'homepage' or category = p_category)
     and status = 'active'
     and ends_at > now();

  if v_taken >= p_cap then
    -- Sold out: record a MARKER row for this session so a redelivered webhook
    -- (or the confirm fallback) hits the 'duplicate' branch above and can
    -- never trigger a second refund. Zero-length window, status 'refunded' —
    -- it never matches any active-slot predicate.
    insert into public.placement_slots
      (business_id, kind, category, starts_at, ends_at, status, stripe_session_id, amount_minor, currency, extra)
    values
      (p_business, p_kind, p_category, now(), now(), 'refunded', p_session, p_amount, p_currency,
       jsonb_build_object('reason', 'sold_out'));
    return 'sold_out';
  end if;

  -- 5. Grant.
  insert into public.placement_slots
    (business_id, kind, category, starts_at, ends_at, status, stripe_session_id, amount_minor, currency)
  values
    (p_business, p_kind, p_category, now(), now() + (p_days || ' days')::interval,
     'active', p_session, p_amount, p_currency);
  return 'granted';
end;
$$;


-- Trusted API routes call these with the service role; they must never be
-- reachable from a browser session.
revoke all on function public.placement_slots_taken(text, text)                                          from public, anon, authenticated;
revoke all on function public.claim_placement_slot(uuid, text, text, integer, integer, text, integer, text) from public, anon, authenticated;


comment on function public.claim_placement_slot(uuid, text, text, integer, integer, text, integer, text) is
  'Grants a paid homepage/category placement slot for one Stripe Checkout session. Serialises the surface with an advisory lock, is idempotent on the session id, stacks extensions from the current expiry, and refuses (''sold_out'') when count(distinct business_id) has reached p_cap — which comes from src/lib/platformPricing.ts, never from SQL. On ''sold_out'' the caller must refund; the marker row it writes makes any retry a ''duplicate''.';

comment on function public.placement_slots_taken(text, text) is
  'Distinct businesses currently holding an active, unexpired slot on the given surface. Advisory reads only — the authoritative count happens inside claim_placement_slot under its lock.';
