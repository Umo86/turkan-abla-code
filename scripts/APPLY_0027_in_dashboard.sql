-- Reviews write lockdown (migration 0027). Paste into the Supabase SQL editor
-- (project exampleprojectref) and run once. Safe to re-run. Not required before
-- the code deploys — no code depends on it; it just closes the RLS write gap.

begin;
-- ---------------------------------------------------------------------------
-- Reviews write lockdown (mirrors 0024 for the one table it missed).
--
-- The "reviews author write" policy (0001_initial_schema.sql:502) is
-- `for all to authenticated` (check auth.uid() = customer_id), and no migration
-- ever revoked table writes on public.reviews from `authenticated`. So a signed-
-- in customer could INSERT a review row directly via PostgREST — bypassing
-- /api/reviews, which is the only legitimate path and which first verifies a
-- matching status='completed' booking, then upserts via the service role and
-- recomputes the business rating aggregate.
--
-- Blast radius was bounded (React escapes comment text so no stored XSS, and
-- businesses.rating_sum/rating_count is server-recomputed and locked by 0024),
-- but fake or defamatory reviews for a business the user never visited could be
-- inserted and are publicly readable. Every legitimate write already goes through
-- the service-role route (which bypasses grants), so revoke direct client writes.
--
-- Public/authenticated SELECT is unaffected ("reviews public read" stays).
-- ---------------------------------------------------------------------------

revoke insert, update, delete on public.reviews from authenticated;
commit;
