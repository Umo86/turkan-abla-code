-- Atomic booking operations.
--
-- The Firestore implementation used runTransaction() to re-check slot conflicts
-- before writing. supabase-js has no client-side transactions, so the same
-- guarantee has to live in the database or two customers can book the same slot
-- concurrently. Each function below takes an advisory lock on
-- (business, staff, date), re-checks for an overlap, and writes both the booking
-- and its PII-free slot mirror in one transaction.

drop function if exists public.create_booking(jsonb) cascade;
drop function if exists public.reschedule_booking(uuid, text, text, bigint, bigint, text) cascade;
drop function if exists public.set_booking_slot_status(uuid, text) cascade;
drop function if exists public.award_loyalty_points(uuid, uuid, integer, text) cascade;

-- Serializes everything touching one staff member's day.
create or replace function public.booking_day_lock(p_business uuid, p_staff text, p_date text)
returns void
language sql
as $$
  select pg_advisory_xact_lock(
    hashtextextended(p_business::text || '|' || coalesce(p_staff, '') || '|' || p_date, 0)
  );
$$;

-- True when an ACTIVE slot other than p_exclude overlaps [p_start, p_end).
create or replace function public.booking_slot_conflicts(
  p_business uuid,
  p_staff    text,
  p_date     text,
  p_start    bigint,
  p_end      bigint,
  p_exclude  uuid default null
)
returns boolean
language sql
stable
as $$
  select exists (
    select 1
      from public.booking_slots s
     where s.business_id = p_business
       and s.staff_id is not distinct from p_staff
       and s.date_str   = p_date
       and s.status in ('booked', 'confirmed')
       and (p_exclude is null or s.id <> p_exclude)
       -- Half-open overlap: touching appointments (end == start) don't clash.
       and s.start_ms < p_end
       and p_start   < s.end_ms
  );
$$;


-- ---------------------------------------------------------------------------
-- create_booking - conflict-checked insert of a booking + its slot mirror.
--
-- p_booking is a jsonb object whose keys are public.bookings column names. `id`
-- must be supplied by the caller (crypto.randomUUID()) so the same id can be
-- used as the Stripe idempotency key before the row exists.
-- ---------------------------------------------------------------------------
create function public.create_booking(p_booking jsonb)
returns public.bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new      public.bookings;
  v_business uuid   := (p_booking->>'business_id')::uuid;
  v_staff    text   := p_booking->>'staff_id';
  v_date     text   := p_booking->>'date_str';
  v_start    bigint := (p_booking->>'start_ms')::bigint;
  v_end      bigint := (p_booking->>'end_ms')::bigint;
begin
  if (p_booking->>'id') is null then
    raise exception 'create_booking requires an id';
  end if;

  perform public.booking_day_lock(v_business, v_staff, v_date);

  if public.booking_slot_conflicts(v_business, v_staff, v_date, v_start, v_end) then
    raise exception 'That time slot has just been taken. Please pick another.';
  end if;

  insert into public.bookings
  select (jsonb_populate_record(null::public.bookings, p_booking)).*
  returning * into v_new;

  insert into public.booking_slots (id, business_id, staff_id, date_str, start_ms, end_ms, status)
  values (v_new.id, v_business, v_staff, v_date, v_start, v_end, 'booked');

  return v_new;
end;
$$;


-- ---------------------------------------------------------------------------
-- reschedule_booking - moves an existing booking, re-checking for conflicts
-- while ignoring the booking's own slot.
-- ---------------------------------------------------------------------------
create function public.reschedule_booking(
  p_booking_id uuid,
  p_staff      text,
  p_date       text,
  p_start      bigint,
  p_end        bigint,
  p_status     text default 'booked'
)
returns public.bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row      public.bookings;
  v_business uuid;
begin
  select business_id into v_business from public.bookings where id = p_booking_id;
  if v_business is null then
    raise exception 'Booking not found.';
  end if;

  perform public.booking_day_lock(v_business, p_staff, p_date);

  if public.booking_slot_conflicts(v_business, p_staff, p_date, p_start, p_end, p_booking_id) then
    raise exception 'That time slot has just been taken. Please pick another.';
  end if;

  update public.bookings
     set staff_id = p_staff,
         date_str = p_date,
         start_ms = p_start,
         end_ms   = p_end,
         status   = p_status
   where id = p_booking_id
  returning * into v_row;

  insert into public.booking_slots (id, business_id, staff_id, date_str, start_ms, end_ms, status)
  values (p_booking_id, v_business, p_staff, p_date, p_start, p_end, p_status)
  on conflict (id) do update set
    staff_id = excluded.staff_id,
    date_str = excluded.date_str,
    start_ms = excluded.start_ms,
    end_ms   = excluded.end_ms,
    status   = excluded.status;

  return v_row;
end;
$$;


-- Keeps the availability mirror in step when only the status changes.
create function public.set_booking_slot_status(p_booking_id uuid, p_status text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.booking_slots set status = p_status where id = p_booking_id;
$$;


-- ---------------------------------------------------------------------------
-- award_loyalty_points - atomic increment.
--
-- A read-modify-write from JS would drop concurrent awards; this cannot.
-- ---------------------------------------------------------------------------
create function public.award_loyalty_points(
  p_business uuid,
  p_customer uuid,
  p_points   integer,
  p_currency text default 'GBP'
)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.loyalty_accounts as la (business_id, customer_id, currency, points, status)
  values (p_business, p_customer, p_currency, greatest(p_points, 0), 'active')
  on conflict (business_id, customer_id) do update set
    points = la.points + greatest(excluded.points, 0);
$$;


-- Service-role only: every one of these is called from a trusted API route that
-- has already done its own authorization checks.
revoke all on function public.create_booking(jsonb) from public, anon, authenticated;
revoke all on function public.reschedule_booking(uuid, text, text, bigint, bigint, text) from public, anon, authenticated;
revoke all on function public.set_booking_slot_status(uuid, text) from public, anon, authenticated;
revoke all on function public.award_loyalty_points(uuid, uuid, integer, text) from public, anon, authenticated;
