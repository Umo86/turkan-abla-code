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
