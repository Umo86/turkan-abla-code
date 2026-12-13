-- 0065: the customer's private profile for salons ("salon card", owner brief
-- 5 Dec 2026), enforced in the database as well as on the server.
--
-- What a business may see about a customer, and only when that customer has
-- at least one booking with THAT business:
--   first name + last initial, the picture she chose, member since,
--   preferred language, the notes she chose to share, and her history with
--   that business only (visits, no-shows, late cancellations).
-- Never: phone, email, date of birth, address, bookings at other businesses,
-- or any other profile column.
--
-- The app reads it on the server (src/lib/customerCardServer.ts, service role,
-- the same rule applied in code before any profile read). This migration is
-- the database floor for any read through the Neon Data API:
--
--   1. public.profiles stays readable ONLY by its own user ("profiles self
--      read", floored with token_fresh() by 0044). No policy is added for
--      businesses - they never get SELECT on profile rows. The last block
--      REPORTS (notice only) any other SELECT/ALL policy on profiles.
--
--   2. public.salon_customer_card(p_customer uuid) - SECURITY DEFINER, so it
--      can read the profile row the caller cannot, and returns exactly the
--      card columns, and ONLY when
--        * the caller is signed in and their token is fresh
--          ((select public.token_fresh()), the 0044/0046/0047 session floor:
--          a JWT minted before the account's sessions_not_before gets no row),
--        * the caller's business (business id = owner uid, as in
--          is_business_owner) has a booking with p_customer,
--        * p_customer is a customer account.
--      Otherwise it returns no row - the same as "not found". The history is
--      counted over the CALLER's business only. A large inline picture
--      (over 400 000 characters) is returned as null, never inlined.
--      EXECUTE: authenticated only; revoked from public and anon.
--
--   3. bookings (business_id, customer_id) index for that lookup.
--
-- Late cancellations: the app stamps bookings.extra.lateCancel = true when the
-- CUSTOMER cancels under 24 h before the start (from r39 on; older cancelled
-- rows carry no stamp and are not counted). A business cancelling never
-- counts against the customer.
--
-- Idempotent: create or replace / if not exists / revoke+grant are safe to
-- run again. Changes no data. NOT APPLIED anywhere yet.
--
-- BEFORE applying (READ-ONLY), see what reads profiles today:
--
--   select policyname, cmd, roles, qual
--     from pg_policies
--    where schemaname = 'public' and tablename = 'profiles'
--    order by policyname;

do $$
begin
  if to_regprocedure('public.token_fresh()') is null then
    raise exception '0065: public.token_fresh() is missing - run 0043 and 0044 first';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Index for "has this business a booking with this customer?"
-- ---------------------------------------------------------------------------
create index if not exists bookings_business_customer_idx
  on public.bookings (business_id, customer_id);

-- ---------------------------------------------------------------------------
-- 2. The card, for the businesses she booked with - and no one else
-- ---------------------------------------------------------------------------
create or replace function public.salon_customer_card(p_customer uuid)
returns table (
  first_name          text,
  last_initial        text,
  avatar              text,
  member_since        date,
  preferred_language  text,
  shared_notes        text,
  visits              integer,
  no_shows            integer,
  late_cancellations  integer
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    left(coalesce(nullif(btrim(p.extra ->> 'firstName'), ''), split_part(btrim(coalesce(p.display_name, '')), ' ', 1)), 60) as first_name,
    upper(left(nullif(btrim(p.extra ->> 'lastName'), ''), 1))                                                              as last_initial,
    case
      when p.avatar is null or p.avatar in ('', 'default_t') then null
      when length(p.avatar) > 400000 then null
      else p.avatar
    end                                                                                                                    as avatar,
    p.created_at::date                                                                                                     as member_since,
    case when p.extra ->> 'locale' in ('en', 'tr') then p.extra ->> 'locale' end                                           as preferred_language,
    nullif(left(coalesce(p.extra ->> 'salonNotes', ''), 500), '')                                                          as shared_notes,
    (select count(*)::int from public.bookings b
      where b.customer_id = p.id and b.business_id = (select auth.uid()) and b.status = 'completed')                       as visits,
    (select count(*)::int from public.bookings b
      where b.customer_id = p.id and b.business_id = (select auth.uid()) and b.status = 'no_show')                         as no_shows,
    (select count(*)::int from public.bookings b
      where b.customer_id = p.id and b.business_id = (select auth.uid()) and b.status = 'cancelled'
        and coalesce(b.extra ->> 'lateCancel', 'false') = 'true')                                                         as late_cancellations
  from public.profiles p
  where p.id = p_customer
    and p.role = 'customer'
    and (select auth.uid()) is not null
    and (select public.token_fresh())
    and exists (
      select 1
        from public.bookings b
       where b.customer_id = p_customer
         and b.business_id = (select auth.uid())
    )
$$;

comment on function public.salon_customer_card(uuid) is
  'A customer''s private card for a business she has booked with (first name, last initial, picture, member since, language, her notes, history with THAT business). '
  'No row unless auth.uid() owns a business with a booking for p_customer and the token is fresh (token_fresh). Never phone, email, DOB, address or other businesses'' bookings. See src/lib/customerCard.ts.';

revoke all on function public.salon_customer_card(uuid) from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'anonymous'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on function public.salon_customer_card(uuid) from %I', r);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.salon_customer_card(uuid) to authenticated';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Report (NOTICE only, changes nothing): profiles must stay self-read.
-- ---------------------------------------------------------------------------
do $$
declare
  p record;
begin
  for p in
    select policyname, cmd, qual
      from pg_policies
     where schemaname = 'public'
       and tablename = 'profiles'
       and cmd in ('SELECT', 'ALL')
  loop
    if p.policyname = 'profiles self read' then
      if coalesce(p.qual, '') !~ 'token_fresh' then
        raise notice '0065: "profiles self read" has no token_fresh() floor - run 0044';
      end if;
    else
      raise notice '0065: profiles has another % policy "%" (%) - customer profiles must be readable only by their owner; salons use salon_customer_card()', p.cmd, p.policyname, coalesce(p.qual, '');
    end if;
  end loop;
end $$;
