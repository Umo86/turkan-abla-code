-- 0040: registration age check - data minimisation.
--
-- Safe to run on any branch, in any state, more than once. It adds no column
-- the application depends on (so the code and this migration can be deployed
-- in either order), it cannot fail on existing data, and it locks nobody out.
--
-- Business owners are confirmed 18 or over at sign-up. The only thing kept is
-- profiles.extra.ownerAgeVerifiedAt (epoch millis: that the check was passed,
-- and when) - a key that already existed, written by the server only (profiles
-- has had no client write access since 0029). The date of birth itself is
-- never stored.
--
-- Until now the onboarding step also kept the owner's birthday day and month
-- (extra.ownerBirthdayDay / ownerBirthdayMonth). Nothing ever read them, so
-- they are removed here. No owner loses their confirmation: only those two
-- unused keys go.
--
-- Existing owners WITHOUT a confirmation are not touched: finished accounts
-- are never asked, and an account still in onboarding is asked once by the
-- wizard. Customers are not touched at all: their date of birth is a profile
-- field they can see and edit, and it stays where it was.

update public.profiles
   set extra = extra - 'ownerBirthdayDay' - 'ownerBirthdayMonth'
 where extra ?| array['ownerBirthdayDay', 'ownerBirthdayMonth'];
