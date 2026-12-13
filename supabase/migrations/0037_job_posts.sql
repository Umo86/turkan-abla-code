-- 0037: "Post a job" (customers) and bids (paid businesses).
--
-- A customer describes what they want (service, short description, when,
-- where, optional budget and up to three inspiration photos). Businesses on a
-- paid plan - Small, Big, or the Turkey membership - in the same country and
-- city that offer that service send ONE bid each: a price, a proposed date and
-- time and a short message. When the customer accepts a bid it becomes an
-- ordinary booking through public.create_booking, so the usual deposit,
-- confirmation, reminder and commission flow applies.
--
-- Both tables are SERVER-ONLY. Every read and write goes through the API
-- routes (src/app/api/jobs/**), which check the session, the role, the plan
-- and ownership. RLS is enabled with NO policies and every grant to the
-- browser-facing roles is revoked, so neither table can be read through the
-- Data API - a business must never see the customer behind a job, and must
-- never see another business's price.
--
-- The rules that must hold under concurrency live in functions here, each one
-- statement (= one transaction) from the server's point of view:
--   place_job_bid     - monthly bid limit + one bid per business per job,
--                       serialised per business with an advisory lock
--   accept_job_bid    - owner-only, open job, pending bid, exactly once; the
--                       booking is created in the SAME transaction
--   release_unpaid_job_booking - reopens a job whose accepted booking was
--                       cancelled because its deposit was never paid

create table if not exists public.job_posts (
  id               uuid primary key default gen_random_uuid(),
  customer_id      uuid not null references public.profiles(id) on delete cascade,
  category         text not null,
  description      text not null,
  country          text not null,
  city             text not null,
  area             text,
  location_type    text not null default 'salon',
  -- NULL with flexible = true means "I'm flexible".
  wanted_date      date,
  time_of_day      text not null default 'any',
  flexible         boolean not null default false,
  currency         text not null,
  budget_min_minor integer,
  budget_max_minor integer,
  photos           jsonb not null default '[]'::jsonb,
  status           text not null default 'open',
  accepted_bid_id  uuid,
  booking_id       uuid references public.bookings(id) on delete set null,
  expires_at       timestamptz not null,
  closed_at        timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

alter table public.job_posts drop constraint if exists job_posts_category_check;
alter table public.job_posts add constraint job_posts_category_check
  check (char_length(category) between 1 and 60);
alter table public.job_posts drop constraint if exists job_posts_description_check;
alter table public.job_posts add constraint job_posts_description_check
  check (char_length(description) between 10 and 500);
alter table public.job_posts drop constraint if exists job_posts_country_check;
alter table public.job_posts add constraint job_posts_country_check
  check (country ~ '^[A-Z]{2}$');
alter table public.job_posts drop constraint if exists job_posts_city_check;
alter table public.job_posts add constraint job_posts_city_check
  check (char_length(city) between 1 and 80 and (area is null or char_length(area) <= 80));
alter table public.job_posts drop constraint if exists job_posts_location_type_check;
alter table public.job_posts add constraint job_posts_location_type_check
  check (location_type in ('salon', 'home'));
alter table public.job_posts drop constraint if exists job_posts_time_of_day_check;
alter table public.job_posts add constraint job_posts_time_of_day_check
  check (time_of_day in ('morning', 'afternoon', 'evening', 'any'));
alter table public.job_posts drop constraint if exists job_posts_when_check;
alter table public.job_posts add constraint job_posts_when_check
  check (flexible or wanted_date is not null);
alter table public.job_posts drop constraint if exists job_posts_currency_check;
alter table public.job_posts add constraint job_posts_currency_check
  check (currency in ('GBP', 'EUR', 'TRY'));
alter table public.job_posts drop constraint if exists job_posts_budget_check;
alter table public.job_posts add constraint job_posts_budget_check
  check (
    (budget_min_minor is null or budget_min_minor between 0 and 10000000)
    and (budget_max_minor is null or budget_max_minor between 0 and 10000000)
    and (budget_min_minor is null or budget_max_minor is null or budget_min_minor <= budget_max_minor)
  );
alter table public.job_posts drop constraint if exists job_posts_photos_check;
alter table public.job_posts add constraint job_posts_photos_check
  check (jsonb_typeof(photos) = 'array' and jsonb_array_length(photos) <= 3);
alter table public.job_posts drop constraint if exists job_posts_status_check;
alter table public.job_posts add constraint job_posts_status_check
  check (status in ('open', 'booked', 'closed', 'expired'));

create index if not exists job_posts_customer_idx on public.job_posts (customer_id, created_at desc);
create index if not exists job_posts_open_feed_idx on public.job_posts (country, lower(city), created_at desc)
  where status = 'open';

create table if not exists public.job_bids (
  id            uuid primary key default gen_random_uuid(),
  job_id        uuid not null references public.job_posts(id) on delete cascade,
  business_id   uuid not null references public.businesses(id) on delete cascade,
  service_id    uuid references public.services(id) on delete set null,
  price_minor   integer not null,
  currency      text not null,
  proposed_date date not null,
  proposed_time text not null,
  message       text not null default '',
  status        text not null default 'pending',
  booking_id    uuid references public.bookings(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  -- One bid per business per job. The backstop behind place_job_bid.
  constraint job_bids_one_per_business unique (job_id, business_id)
);

alter table public.job_bids drop constraint if exists job_bids_price_check;
alter table public.job_bids add constraint job_bids_price_check
  check (price_minor between 1 and 10000000);
alter table public.job_bids drop constraint if exists job_bids_currency_check;
alter table public.job_bids add constraint job_bids_currency_check
  check (currency in ('GBP', 'EUR', 'TRY'));
alter table public.job_bids drop constraint if exists job_bids_time_check;
alter table public.job_bids add constraint job_bids_time_check
  check (proposed_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
alter table public.job_bids drop constraint if exists job_bids_message_check;
alter table public.job_bids add constraint job_bids_message_check
  check (char_length(message) <= 500);
alter table public.job_bids drop constraint if exists job_bids_status_check;
alter table public.job_bids add constraint job_bids_status_check
  check (status in ('pending', 'accepted', 'declined', 'withdrawn'));

create index if not exists job_bids_business_idx on public.job_bids (business_id, created_at desc);
create index if not exists job_bids_job_idx on public.job_bids (job_id);

alter table public.job_posts drop constraint if exists job_posts_accepted_bid_fk;
alter table public.job_posts add constraint job_posts_accepted_bid_fk
  foreign key (accepted_bid_id) references public.job_bids(id) on delete set null;

alter table public.job_posts enable row level security;
alter table public.job_bids enable row level security;

revoke all on public.job_posts from public;
revoke all on public.job_bids from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'anonymous', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.job_posts from %I', r);
      execute format('revoke all on public.job_bids from %I', r);
    end if;
  end loop;
end $$;

comment on table public.job_posts is
  'Customer "post a job" requests. Server-only: businesses see them through /api/jobs/feed without any customer identity.';
comment on table public.job_bids is
  'One bid per business per job. Server-only: a business sees only its own bids and the bid count.';

-- ---------------------------------------------------------------------------
-- Bids used this calendar month (Europe/London), the number the monthly limit
-- caps. Every bid ROW created this month counts, whatever its status: a
-- withdrawn bid is not given back, otherwise bid-withdraw-bid would make the
-- limit meaningless. Re-bidding on the same job reuses its row, so it is never
-- counted twice.
-- ---------------------------------------------------------------------------
create or replace function public.job_bids_used_this_month(p_business uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
    from public.job_bids
   where business_id = p_business
     and created_at >= (date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London');
$$;

-- ---------------------------------------------------------------------------
-- place_job_bid - create or edit this business's bid on an open job.
--
-- p_limit is the monthly allowance from src/lib/plans.ts (JOB_BIDS_PER_MONTH);
-- NULL means unlimited. The database holds no copy of the number. A
-- transaction-scoped advisory lock per business serialises concurrent calls,
-- so two parallel requests cannot both read "9 used" and both insert an 11th.
-- ---------------------------------------------------------------------------
create or replace function public.place_job_bid(
  p_job      uuid,
  p_business uuid,
  p_service  uuid,
  p_price    integer,
  p_currency text,
  p_date     date,
  p_time     text,
  p_message  text,
  p_limit    integer
)
returns public.job_bids
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job  public.job_posts;
  v_bid  public.job_bids;
  v_used integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('job_bids:' || p_business::text, 0));

  select * into v_job from public.job_posts where id = p_job for share;
  if not found then
    raise exception 'job_not_found';
  end if;
  if v_job.status <> 'open' or v_job.expires_at <= now() then
    raise exception 'job_not_open';
  end if;
  if v_job.customer_id = p_business then
    raise exception 'job_not_found';
  end if;
  if v_job.currency <> p_currency then
    raise exception 'bid_currency_mismatch';
  end if;

  select * into v_bid from public.job_bids where job_id = p_job and business_id = p_business for update;
  if found then
    if v_bid.status not in ('pending', 'withdrawn') then
      raise exception 'bid_locked';
    end if;
    update public.job_bids
       set service_id = p_service,
           price_minor = p_price,
           currency = p_currency,
           proposed_date = p_date,
           proposed_time = p_time,
           message = coalesce(p_message, ''),
           status = 'pending',
           updated_at = now()
     where id = v_bid.id
    returning * into v_bid;
    return v_bid;
  end if;

  if p_limit is not null then
    v_used := public.job_bids_used_this_month(p_business);
    if v_used >= p_limit then
      raise exception 'bid_limit_reached';
    end if;
  end if;

  insert into public.job_bids (job_id, business_id, service_id, price_minor, currency, proposed_date, proposed_time, message)
  values (p_job, p_business, p_service, p_price, p_currency, p_date, p_time, coalesce(p_message, ''))
  returning * into v_bid;
  return v_bid;
end;
$$;

-- ---------------------------------------------------------------------------
-- accept_job_bid - the customer accepts one bid. Exactly once, atomically:
-- the job row is locked, it must belong to p_customer and still be open, the
-- bid must be pending on this job, and the booking (built by the server from
-- the bid and the business's own service row) is created by create_booking in
-- the same transaction - slot conflict check included. Any failure rolls the
-- whole thing back, so a job is never "booked" without its booking.
-- ---------------------------------------------------------------------------
create or replace function public.accept_job_bid(
  p_job      uuid,
  p_bid      uuid,
  p_customer uuid,
  p_booking  jsonb
)
returns public.bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job     public.job_posts;
  v_bid     public.job_bids;
  v_booking public.bookings;
begin
  select * into v_job from public.job_posts where id = p_job for update;
  if not found or v_job.customer_id <> p_customer then
    raise exception 'job_not_found';
  end if;
  if v_job.status <> 'open' or v_job.expires_at <= now() then
    raise exception 'job_not_open';
  end if;

  select * into v_bid from public.job_bids where id = p_bid and job_id = p_job for update;
  if not found then
    raise exception 'bid_not_found';
  end if;
  if v_bid.status <> 'pending' then
    raise exception 'bid_not_pending';
  end if;

  -- The server built p_booking from this bid; refuse anything that disagrees.
  if (p_booking->>'business_id')::uuid <> v_bid.business_id
     or (p_booking->>'customer_id')::uuid <> p_customer
     or (p_booking->>'price_minor')::integer <> v_bid.price_minor
     or (p_booking->>'date_str') <> to_char(v_bid.proposed_date, 'YYYY-MM-DD')
     or (p_booking->>'time_str') <> v_bid.proposed_time then
    raise exception 'bid_booking_mismatch';
  end if;

  v_booking := public.create_booking(p_booking);

  update public.job_bids
     set status = 'accepted', booking_id = v_booking.id, updated_at = now()
   where id = v_bid.id;
  update public.job_posts
     set status = 'booked', accepted_bid_id = v_bid.id, booking_id = v_booking.id, updated_at = now()
   where id = v_job.id;

  return v_booking;
end;
$$;

-- ---------------------------------------------------------------------------
-- release_unpaid_job_booking - when an accepted bid's deposit was never paid
-- (the customer backed out, the payment failed, or the 30-minute hold
-- expired), the booking is cancelled by the existing payment paths. This puts
-- the job back to open and the bid back to pending so the customer can try
-- again or pick another bid. Does nothing for any other state.
-- ---------------------------------------------------------------------------
create or replace function public.release_unpaid_job_booking(p_job uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.job_posts;
  v_unpaid boolean;
begin
  select * into v_job from public.job_posts where id = p_job for update;
  if not found or v_job.status <> 'booked' then
    return false;
  end if;
  if v_job.booking_id is not null then
    select (b.status = 'cancelled' and b.payment_status = 'failed') into v_unpaid
      from public.bookings b where b.id = v_job.booking_id;
  end if;
  -- A booking deleted outright (on delete set null) also releases the job.
  if v_job.booking_id is not null and coalesce(v_unpaid, false) = false then
    return false;
  end if;

  update public.job_bids
     set status = 'pending', booking_id = null, updated_at = now()
   where id = v_job.accepted_bid_id and status = 'accepted';
  update public.job_posts
     set status = 'open', accepted_bid_id = null, booking_id = null, updated_at = now()
   where id = v_job.id;
  return true;
end;
$$;

-- All SECURITY DEFINER and taking arbitrary ids: only the server (owner role)
-- may call them. Postgres grants EXECUTE to PUBLIC by default.
revoke all on function public.job_bids_used_this_month(uuid) from public;
revoke all on function public.place_job_bid(uuid, uuid, uuid, integer, text, date, text, text, integer) from public;
revoke all on function public.accept_job_bid(uuid, uuid, uuid, jsonb) from public;
revoke all on function public.release_unpaid_job_booking(uuid) from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'anonymous', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on function public.job_bids_used_this_month(uuid) from %I', r);
      execute format('revoke all on function public.place_job_bid(uuid, uuid, uuid, integer, text, date, text, text, integer) from %I', r);
      execute format('revoke all on function public.accept_job_bid(uuid, uuid, uuid, jsonb) from %I', r);
      execute format('revoke all on function public.release_unpaid_job_booking(uuid) from %I', r);
    end if;
  end loop;
end $$;
