-- Email-only verification (owner decision 2026-08-01): the app sends NO SMS -
-- no OTP texts ever go out, so auth.users.phone_confirmed_at can never be set
-- for new users and the 0002 "email AND phone" rule blocked every signup from
-- ever getting a profiles row. Profile creation is now gated on EMAIL
-- confirmation alone.
--
-- Unchanged security invariants from 0002/0005:
--   * Verification is decided EXCLUSIVELY by auth.users.email_confirmed_at /
--     phone_confirmed_at. raw_user_meta_data is attacker-controlled and is
--     never consulted for a verification decision.
--   * The claimed role is clamped to customer/business via
--     public.claimed_signup_role - 'staff' and 'admin' stay unreachable.
--   * phone_verified is still only mirrored from a REAL phone_confirmed_at;
--     a merely stored phone number is not verification. With SMS off it
--     simply stays false, and the phone number is plain contact info.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Email confirmed is the only gate. Normally email_confirmed_at is null at
  -- insert time, so this branch is taken only when email confirmations are
  -- disabled in the project settings; the update trigger below does the real
  -- work.
  if new.email_confirmed_at is not null then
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
      new.phone_confirmed_at is not null,
      case when new.phone_confirmed_at is not null
           then (extract(epoch from new.phone_confirmed_at) * 1000)::bigint
           end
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


create or replace function public.handle_user_verification_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email_confirmed_at is not null then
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
      new.phone_confirmed_at is not null,
      case when new.phone_confirmed_at is not null
           then (extract(epoch from new.phone_confirmed_at) * 1000)::bigint
           end
    )
    on conflict (id) do update set
      email             = new.email,
      email_verified    = true,
      email_verified_at = (extract(epoch from new.email_confirmed_at) * 1000)::bigint,
      phone_number      = coalesce(new.phone, public.profiles.phone_number),
      -- Mirror a real confirmation if one ever exists; never downgrade one
      -- already recorded (a phone change clears phone_confirmed_at on
      -- auth.users, but the previously confirmed flag stays historical).
      phone_verified    = public.profiles.phone_verified or new.phone_confirmed_at is not null,
      phone_verified_at = coalesce(
        public.profiles.phone_verified_at,
        (extract(epoch from new.phone_confirmed_at) * 1000)::bigint
      );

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
