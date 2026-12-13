-- 0041: one phone number per business account.
--
-- Safe to run on any branch, in any state, more than once. It adds no column
-- the application depends on (so the code and this migration can be deployed
-- in either order), it cannot fail on existing data, and it locks nobody out.
--
-- A partial unique index on the business owner's number, so two sign-ups
-- racing with the same number cannot both succeed. The application stores the
-- number in canonical E.164 and answers "already linked to another account"
-- from the same rule (src/lib/accountIdentity.ts).
--
-- Only created when the existing rows allow it. If two business accounts
-- already share a number, NOTHING is changed or deleted: the index is skipped
-- with a notice (count only), the application-level check still applies to
-- new sign-ups, and the index can be created by re-running this file once the
-- duplicates have been resolved by a person.
--
-- Customer and staff rows are outside the index: the rule is one BUSINESS
-- account per number.
--
-- Email needs no index of ours: the login email is already unique in
-- neon_auth."user" (user_email_key), one login has exactly one profile, and a
-- profile has exactly one role. (profiles.email is only a copy made at
-- sign-up, so an index on it could wrongly refuse a legitimate new account
-- after someone else changed their address.)

do $$
declare
  duplicate_groups integer;
begin
  if exists (
    select 1 from pg_indexes
     where schemaname = 'public' and indexname = 'profiles_business_phone_unique'
  ) then
    return;
  end if;

  select count(*) into duplicate_groups
    from (
      select phone_number
        from public.profiles
       where role = 'business' and phone_number is not null and phone_number <> ''
       group by phone_number
      having count(*) > 1
    ) duplicates;

  if duplicate_groups > 0 then
    raise notice '0041: % phone number(s) are shared by more than one business account; profiles_business_phone_unique was NOT created. No data was changed. Resolve the duplicates, then re-run this migration.', duplicate_groups;
    return;
  end if;

  create unique index profiles_business_phone_unique
    on public.profiles (phone_number)
    where role = 'business' and phone_number is not null and phone_number <> '';
end
$$;
