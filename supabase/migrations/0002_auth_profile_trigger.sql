-- Auto-create a public.profiles row for a user ONLY ONCE BOTH email AND SMS phone number are verified.
-- Runs as SECURITY DEFINER so it can insert into profiles regardless of RLS.
--
-- Verification is decided EXCLUSIVELY by auth.users.email_confirmed_at and
-- auth.users.phone_confirmed_at. Those are set by Supabase Auth only after a
-- code is actually redeemed, so they are the only trustworthy signal.
-- raw_user_meta_data is attacker-controlled (the client passes it to signUp),
-- so it must never be consulted for a verification decision, and the role it
-- carries is clamped to the self-service roles below.

-- Role from signup metadata, clamped to the two roles a stranger may claim.
-- 'admin' is never self-assignable, and neither is 'staff': staff accounts are
-- created only by /api/account/accept-staff-invite against a redeemed invite,
-- using the service role. Allowing 'staff' here would let anyone join a business
-- by passing { role: 'staff' } to signUp. This matches public.signup_role(),
-- which is what is actually live on the database.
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

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- STRICT RULE: only save profile & business details once BOTH email AND phone
  -- are CONFIRMED. Normally neither is set at insert time, so this branch is
  -- taken only when both confirmations are disabled in the project settings;
  -- the update trigger below does the real work.
  if new.email_confirmed_at is not null and new.phone_confirmed_at is not null then
    insert into public.profiles (
      id, email, role, display_name, phone_number, accepted_terms,
      email_verified, email_verified_at, phone_verified, phone_verified_at
    )
    values (
      new.id,
      new.email,
      public.claimed_signup_role(new.raw_user_meta_data),
      coalesce(new.raw_user_meta_data->>'displayName', new.raw_user_meta_data->>'display_name'),
      coalesce(new.phone, new.raw_user_meta_data->>'phoneNumber'),
      coalesce((new.raw_user_meta_data->>'acceptedTerms')::boolean, false),
      true,
      (extract(epoch from new.email_confirmed_at) * 1000)::bigint,
      true,
      (extract(epoch from new.phone_confirmed_at) * 1000)::bigint
    )
    on conflict (id) do nothing;

    -- If the signup metadata says this is a business, seed a businesses row too.
    if public.claimed_signup_role(new.raw_user_meta_data) = 'business' then
      insert into public.businesses (id, owner_id, company_name, business_phone)
      values (
        new.id,
        new.id,
        new.raw_user_meta_data->>'companyName',
        coalesce(new.phone, new.raw_user_meta_data->>'phoneNumber')
      )
      on conflict (id) do nothing;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- Save/sync profiles.email_verified and phone_verified ONLY when BOTH email and
-- phone are CONFIRMED.
create or replace function public.handle_user_verification_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- STRICT RULE: both confirmations must be present. Note this deliberately
  -- checks phone_confirmed_at, NOT "phone is not null" - merely storing a phone
  -- number is not verification, and treating it as such let unverified numbers
  -- through.
  if new.email_confirmed_at is not null and new.phone_confirmed_at is not null then
    insert into public.profiles (
      id, email, role, display_name, phone_number, accepted_terms,
      email_verified, email_verified_at, phone_verified, phone_verified_at
    )
    values (
      new.id,
      new.email,
      public.claimed_signup_role(new.raw_user_meta_data),
      coalesce(new.raw_user_meta_data->>'displayName', new.raw_user_meta_data->>'display_name'),
      coalesce(new.phone, new.raw_user_meta_data->>'phoneNumber'),
      coalesce((new.raw_user_meta_data->>'acceptedTerms')::boolean, false),
      true,
      (extract(epoch from new.email_confirmed_at) * 1000)::bigint,
      true,
      (extract(epoch from new.phone_confirmed_at) * 1000)::bigint
    )
    on conflict (id) do update set
      email             = new.email,
      email_verified    = true,
      email_verified_at = (extract(epoch from new.email_confirmed_at) * 1000)::bigint,
      phone_number      = coalesce(new.phone, public.profiles.phone_number),
      phone_verified    = true,
      phone_verified_at = (extract(epoch from new.phone_confirmed_at) * 1000)::bigint;

    if public.claimed_signup_role(new.raw_user_meta_data) = 'business' then
      insert into public.businesses (id, owner_id, company_name, business_phone)
      values (
        new.id,
        new.id,
        new.raw_user_meta_data->>'companyName',
        coalesce(new.phone, new.raw_user_meta_data->>'phoneNumber')
      )
      on conflict (id) do nothing;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_updated
  after update of email_confirmed_at, phone_confirmed_at, email, phone on auth.users
  for each row execute function public.handle_user_verification_update();


-- ---------------------------------------------------------------------------
-- Column-level lockdown on public.profiles
--
-- The "profiles self update" policy in 0001 is row-level, so it let the browser
-- write ANY column on its own row - including email_verified / phone_verified
-- (which ProfilePage.tsx did) and role. Verification flags and role are owned by
-- the triggers above; the client may only write its own presentational fields.
-- ---------------------------------------------------------------------------
revoke update on public.profiles from authenticated;
grant update (
  display_name,
  nickname,
  avatar,
  phone_number,
  date_of_birth,
  birthday_day,
  birthday_month,
  birthday_confirmed,
  onboarding_completed,
  accepted_terms,
  referred_by_code,
  recommendation_preferences,
  extra,
  updated_at
) on public.profiles to authenticated;
