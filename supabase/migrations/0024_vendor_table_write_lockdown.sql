-- ---------------------------------------------------------------------------
-- A2 (HIGH): Write lockdown on vendor-owned tables.
--
-- public.businesses / services / products have owner-scoped "for all" RLS
-- policies but never had the table-wide write grant revoked from `authenticated`
-- (unlike profiles in 0002). Row-level RLS cannot restrict COLUMNS, so a vendor
-- could, with the public anon key + their own JWT, write ANY column on their own
-- row directly against PostgREST — forging trust_state, rating_sum/rating_count
-- (a fake 5-star), listing_status (self-publish), matching_profile (search
-- ranking), or boosted_at (a free paid-boost) — bypassing every validating API
-- route. INSERT/DELETE are revoked too, otherwise a vendor could delete-and-
-- reinsert their row with forged columns.
--
-- Every legitimate write to these tables already goes through a service-role API
-- route (business-profile, business-settings, onboarding, services, products,
-- admin/*), which bypasses grants and RLS. The ONLY direct browser write is the
-- dashboard logo upload (src/app/dashboard/page.tsx), so `logo` is the single
-- column the client keeps write access to.
--
-- special_offers is already safe: 0011 dropped its "owner all" write policy, so
-- RLS denies direct client writes regardless of grants.
-- ---------------------------------------------------------------------------

revoke insert, update, delete on public.businesses from authenticated;
grant  update (logo)          on public.businesses to authenticated;

revoke insert, update, delete on public.services  from authenticated;
revoke insert, update, delete on public.products  from authenticated;
