-- 0067: security fixes from the r55 audit runs (S1 business images, S3
-- reschedule racing a cancel).
--
-- Idempotent and safe to run twice: constraints are DROP IF EXISTS + ADD ...
-- NOT VALID in ONE alter table (one short ACCESS EXCLUSIVE lock, no table
-- scan, no rewrite), the function is CREATE OR REPLACE with the same
-- signature and return type, privileges are re-asserted. No row is changed or
-- deleted. (lock_timeout is set by the migration runner.)
--
-- Order: needs 0004 (reschedule_booking, booking_day_lock,
-- booking_slot_conflicts) and 0035 (the constraints replaced here).
--
--   1. businesses.logo / header_image ... S1 (https only for the business's
--                                          own Vercel Blob uploads)
--   2. reschedule_booking ............... S3 (only a booked/confirmed booking
--                                          moves; a cancel is never undone)
--   3. privileges

do $$
begin
  if to_regprocedure('public.reschedule_booking(uuid, text, text, bigint, bigint, text)') is null then
    raise exception '0067: public.reschedule_booking(uuid, text, text, bigint, bigint, text) is missing - run 0004 first';
  end if;
  if to_regprocedure('public.booking_day_lock(uuid, text, text)') is null then
    raise exception '0067: public.booking_day_lock(uuid, text, text) is missing - run 0004 first';
  end if;
end $$;


-- ---------------------------------------------------------------------------
-- 1. Business logo / header image (S1)
--
-- 0035 allowed ANY https URL in both columns, and `logo` is still writable by
-- the business itself through the Data API (0024: grant update (logo) on
-- public.businesses to authenticated). A stored third-party URL was rendered
-- on public pages and GET /api/businesses/<id>/logo redirected browsers to it.
--
-- Now the only https value allowed is a file THIS business uploaded to the
-- app's Vercel Blob store through /api/uploads/offer-image:
--   https://<store>.public.blob.vercel-storage.com/offer-images/<business id>/<ms>-<8 hex>.jpg
-- the same pattern as OWN_IMAGE in src/lib/offerRules.ts. The store id itself
-- (BLOB_STORE_ID / the read-write token) lives only in the app's environment,
-- so the database pins the Blob host shape and the business's own folder; the
-- app (isAllowedStoredImage -> isOwnOfferImageUrl) also pins the store id.
-- Site-relative paths (preset covers, e.g. /massage.jpg) and raster data:
-- URLs (what the logo uploader stores) are unchanged.
--
-- NOT VALID: existing rows are NOT re-checked, so this cannot fail on legacy
-- data, and every row keeps reading as before. NOTE: Postgres checks a CHECK
-- constraint on EVERY update of a row, so a business row that violates it can
-- not be updated at all until its logo/header is cleaned. Such rows are
-- REPORTED below (warning), never changed. Once none are left:
--   alter table public.businesses validate constraint businesses_logo_own_image_check;
--   alter table public.businesses validate constraint businesses_header_image_own_image_check;
-- ---------------------------------------------------------------------------
alter table public.businesses
  drop constraint if exists businesses_logo_safe_check,
  drop constraint if exists businesses_header_image_safe_check,
  drop constraint if exists businesses_logo_own_image_check,
  drop constraint if exists businesses_header_image_own_image_check,
  add constraint businesses_logo_own_image_check check (
    logo is null
    or logo = ''
    or (logo ~ '^/[A-Za-z0-9._/-]+$' and logo !~ '^//')
    or logo ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'
    or logo ~ ('^https://[a-z0-9-]+\.public\.blob\.vercel-storage\.com/offer-images/' || id::text || '/[0-9]{10,16}-[0-9a-f]{8}\.jpg$')
  ) not valid,
  add constraint businesses_header_image_own_image_check check (
    header_image is null
    or header_image = ''
    or (header_image ~ '^/[A-Za-z0-9._/-]+$' and header_image !~ '^//')
    or header_image ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'
    or header_image ~ ('^https://[a-z0-9-]+\.public\.blob\.vercel-storage\.com/offer-images/' || id::text || '/[0-9]{10,16}-[0-9a-f]{8}\.jpg$')
  ) not valid;

-- Report (never change) existing rows the new rule would refuse.
do $$
declare
  v_count integer;
  v_rows  text;
begin
  with bad as (
    select b.id,
           case when not (
             b.logo is null or b.logo = ''
             or (b.logo ~ '^/[A-Za-z0-9._/-]+$' and b.logo !~ '^//')
             or b.logo ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'
             or b.logo ~ ('^https://[a-z0-9-]+\.public\.blob\.vercel-storage\.com/offer-images/' || b.id::text || '/[0-9]{10,16}-[0-9a-f]{8}\.jpg$')
           ) then 'logo=' || coalesce(substring(b.logo from '^[a-z]+://[^/]+'), left(b.logo, 40)) end as bad_logo,
           case when not (
             b.header_image is null or b.header_image = ''
             or (b.header_image ~ '^/[A-Za-z0-9._/-]+$' and b.header_image !~ '^//')
             or b.header_image ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'
             or b.header_image ~ ('^https://[a-z0-9-]+\.public\.blob\.vercel-storage\.com/offer-images/' || b.id::text || '/[0-9]{10,16}-[0-9a-f]{8}\.jpg$')
           ) then 'header=' || coalesce(substring(b.header_image from '^[a-z]+://[^/]+'), left(b.header_image, 40)) end as bad_header
      from public.businesses b
  )
  , flagged as (
    select * from bad where bad_logo is not null or bad_header is not null
  )
  select (select count(*) from flagged),
         (select string_agg(id::text || ' ' || concat_ws(' ', bad_logo, bad_header), '; ' order by id)
            from (select * from flagged order by id limit 50) shown)
    into v_count, v_rows;

  if v_count > 0 then
    raise warning '0067: % business row(s) (first 50 shown) hold a logo/header the new rule refuses; they are NOT changed, read as before, but cannot be UPDATED until cleaned: %', v_count, v_rows;
  else
    raise notice '0067: no business logo/header violates the new rule; the two constraints can be validated.';
  end if;
end $$;


-- ---------------------------------------------------------------------------
-- 2. reschedule_booking (S3)
--
-- The live definition is 0004's (no later migration redefines it). The only
-- change: the booking must STILL be booked/confirmed when it is moved. The
-- routes check the status first, but awaited reads sit between that check and
-- this call, so a cancellation (with its refund) landing in between used to be
-- overwritten here (status = p_status) and the slot re-taken: a cancelled,
-- refunded booking came back to life. Now the row is locked and re-checked,
-- the update itself is guarded too, and anything else raises
-- 'booking_changed' (the routes answer 409 "This booking has changed.
-- Refresh and try again."). Signature, return type, locking, conflict check
-- and slot mirror are otherwise identical.
-- ---------------------------------------------------------------------------
create or replace function public.reschedule_booking(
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
  v_status   text;
begin
  select business_id into v_business from public.bookings where id = p_booking_id;
  if v_business is null then
    raise exception 'Booking not found.';
  end if;

  perform public.booking_day_lock(v_business, p_staff, p_date);

  -- S3: lock the row and re-read its status; a booking that is no longer
  -- live (cancelled, completed, no-show) is never moved or revived.
  select status into v_status from public.bookings where id = p_booking_id for update;
  if v_status is null or v_status not in ('booked', 'confirmed') then
    raise exception 'booking_changed: This booking has changed. Refresh and try again.'
      using errcode = 'P0001';
  end if;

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
     and status in ('booked', 'confirmed')
  returning * into v_row;

  if v_row.id is null then
    raise exception 'booking_changed: This booking has changed. Refresh and try again.'
      using errcode = 'P0001';
  end if;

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


-- ---------------------------------------------------------------------------
-- 3. Privileges: server-only, as 0004 left it (CREATE OR REPLACE keeps them;
-- re-asserted so a database where they drifted is put right). Roles differ by
-- database (anon on Supabase, anonymous on Neon).
-- ---------------------------------------------------------------------------
do $$
declare
  r text;
begin
  revoke all on function public.reschedule_booking(uuid, text, text, bigint, bigint, text) from public;
  foreach r in array array['anon', 'anonymous', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on function public.reschedule_booking(uuid, text, text, bigint, bigint, text) from %I', r);
    end if;
  end loop;
end $$;
