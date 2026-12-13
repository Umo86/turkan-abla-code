-- 0022: restore public.claimed_signup_role - the missing function that broke
-- every signup verification.
--
-- WHY THIS EXISTS. Production was rejecting every correct 6-digit signup code
-- with an empty HTTP 500. The chain: verifyOtp confirms the email -> GoTrue
-- updates auth.users -> on_auth_user_updated fires handle_user_verification_
-- update (0014) -> that trigger calls public.claimed_signup_role(...) -> the
-- function DID NOT EXIST in production -> the trigger raised -> GoTrue rolled
-- the confirmation back and answered 500 with an empty body -> the app showed
-- the user "{}" and their perfectly valid code appeared to be wrong.
--
-- Diagnosed empirically on 2026-08-07: a service-role replay of the trigger's
-- profiles INSERT succeeded, the trigger itself 500'd, and PostgREST answered
-- PGRST202 (function not found) for claimed_signup_role - so the helper, not
-- the trigger, was the missing piece. The function is defined in
-- 0002_auth_profile_trigger.sql, whose history row predates the quarantine-era
-- consolidation; the trigger definitions were re-created by 0014 but nothing
-- ever re-created this helper on the rebuilt database.
--
-- The body is byte-identical to 0002. It clamps a signup's self-claimed role
-- to customer/business so 'staff' and 'admin' can never be minted from the
-- browser - see the security notes in 0002 and 0014.
--
-- create or replace: idempotent, safe where the function already exists.

create or replace function public.claimed_signup_role(meta jsonb)
returns text
language sql
immutable
as $$
  select case coalesce(nullif(meta->>'role', ''), 'customer')
           when 'business' then 'business'
           else 'customer'
         end;
$$;

comment on function public.claimed_signup_role(jsonb) is
  'Clamps a signup''s self-claimed role to customer|business. Called by the auth triggers (0014); restored by 0022 after being lost in the quarantine-era consolidation.';
