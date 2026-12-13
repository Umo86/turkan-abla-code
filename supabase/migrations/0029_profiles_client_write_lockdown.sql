-- 0029: profiles client-write lockdown (brings the migrations in line with live).
--
-- 0001 created "profiles self update" and "profiles self insert", and 0002
-- re-granted UPDATE(extra, ...) to `authenticated`. The live database had
-- already dropped both policies (only "profiles self read" remains), so the
-- browser cannot write its own profile there - every profile write goes through
-- service-role API routes. But rebuilding a database from these migrations
-- (a branch, `supabase db reset`, a new environment) would have recreated them,
-- and with them two holes:
--   * staff could rewrite extra.businessId and act as staff of ANY business
--     (orders, customer contact details, SMS on the victim's credits, services)
--   * extra could shadow ageVerifiedAt / ownerAgeVerifiedAt / emailVerified and
--     re-arm referral rewards; and a user with no profile row could insert one
--     with is_admin = true.
-- This makes the files say what production already does.

drop policy if exists "profiles self update" on public.profiles;
drop policy if exists "profiles self insert" on public.profiles;

revoke insert, update, delete on public.profiles from authenticated;
revoke insert, update, delete on public.profiles from anon;
