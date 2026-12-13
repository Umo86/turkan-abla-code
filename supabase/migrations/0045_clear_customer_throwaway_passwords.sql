-- 0045: ONE-OFF DATA FIX - NOT APPLIED. Needs the owner's approval.
--
-- Removes the credential (email + password) password of every account whose
-- profile role is 'customer' or that has no profile at all. Customers never
-- sign in with a password (codes or Google only); the password on such an
-- account was chosen by whoever registered it - possibly not the inbox owner
-- (finding H2). After this, a new session for these accounts can only come
-- from an emailed code or Google.
--
-- NOT touched: business, staff and admin accounts (the e2e harness signs
-- those in by password). Note: an account that has no profile yet at the
-- moment this runs is treated as a customer - that includes the e2e admin
-- (qa-admin@example.com) only if it has no profile row; check the count
-- query's breakdown first.
--
-- Read-only check to run first (any branch):
--
--   select coalesce(p.role, '(no profile)') as role,
--          u."emailVerified" as email_verified,
--          count(*) as passwords_to_clear
--     from neon_auth.account a
--     join neon_auth."user" u on u.id = a."userId"
--     left join public.profiles p on p.id = a."userId"
--    where a."providerId" = 'credential'
--      and a.password is not null
--      and (p.id is null or p.role = 'customer')
--    group by 1, 2
--    order by 1, 2;
--
-- Effect on signed-in users: none (sessions are not touched). Reversible:
-- no (the hashes are gone; nobody knows those passwords anyway).

update neon_auth.account a
   set password = null, "updatedAt" = now()
 where a."providerId" = 'credential'
   and a.password is not null
   and not exists (
     select 1 from public.profiles p
      where p.id = a."userId" and p.role <> 'customer'
   );
