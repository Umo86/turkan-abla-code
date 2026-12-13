-- Widen businesses.trust_state to the six states the application actually models.
--
-- WHY THE CONSTRAINT IS THE BUG, NOT THE CODE
--
-- 0001 constrained this column to ('pending','verified','rejected'), but nothing
-- in the app ever writes 'pending':
--
--   * src/lib/onboarding.ts declares a six-member TrustState union
--   * src/app/api/account/onboarding/route.ts writes 'contact_pending' on every
--     intermediate save and 'evidence_pending' on completion
--   * src/app/api/admin/users/route.ts accepts five of the six
--   * src/lib/publicDataSafety.mjs hides 'rejected'/'suspended', which only
--     makes sense in the wider vocabulary
--   * businesses.listing_status already allows 'suspended'
--
-- The practical effect of the mismatch: EVERY business onboarding save failed
-- with 23514, so no business could ever complete onboarding. The admin
-- "Suspend" button violated the same constraint.
--
-- Narrowing the code instead would mean collapsing 'contact_pending' (we have
-- your details) and 'evidence_pending' (we are waiting on your insurance
-- evidence), which carry distinct product meaning, and rewriting the admin
-- verification flow. That is a product change disguised as a bug fix.
--
-- No visibility regression: the "businesses public read published" RLS policy
-- keys on listing_status, not trust_state, and publicDataSafety already treats
-- anything that is not rejected/suspended as visible - exactly how 'pending'
-- behaved.
--
-- Re-runnable.

-- 1. Drop first. The UPDATE below would fail validation against the old CHECK.
alter table public.businesses
  drop constraint if exists businesses_trust_state_check;

-- 2. Migrate the only legacy value. 'pending' was the 0001 default and means
--    "we have not verified their contact details yet", i.e. contact_pending.
update public.businesses
   set trust_state = 'contact_pending'
 where trust_state = 'pending';

-- 3. Move the default. 0002's handle_new_user inserts businesses rows WITHOUT a
--    trust_state, so the column default is what every trigger-created business
--    gets - and 'pending' would immediately violate the new constraint.
alter table public.businesses
  alter column trust_state set default 'contact_pending';

-- 4. Re-add, widened.
alter table public.businesses
  add constraint businesses_trust_state_check
  check (trust_state in (
    'contact_pending',   -- registered, contact details not yet verified
    'contact_verified',  -- email + phone confirmed
    'evidence_pending',  -- onboarding finished, awaiting insurance/qualification review
    'verified',          -- fully reviewed, badge shown
    'rejected',          -- failed review, hidden from listings
    'suspended'          -- previously verified, withdrawn by an admin
  ));
