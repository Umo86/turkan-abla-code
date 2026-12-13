-- Staff annual leave / time off.
--
-- Until now the only way to stop bookings landing on a day a stylist was away
-- was to edit their weekly working hours, which is a RECURRING pattern - so
-- turning Wednesday off for one week's holiday turned it off for ever, and it
-- had to be remembered and undone afterwards. This table holds one-off,
-- dated absences instead.
--
-- Dates are stored as inclusive "YYYY-MM-DD" text, matching bookings.date_str.
-- That format sorts and compares lexicographically, so range checks need no
-- timezone reasoning at all - which is the whole reason the booking engine
-- already uses it (see src/lib/londonTime.ts for why instants are the hard
-- part and calendar days are not).

create table if not exists public.staff_time_off (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  -- The staff member this covers. A business owner blocking their OWN diary
  -- uses their own uid here, so solo operators get the feature too.
  staff_id    uuid not null references public.profiles(id) on delete cascade,
  start_date  text not null check (start_date ~ '^\d{4}-\d{2}-\d{2}$'),
  end_date    text not null check (end_date   ~ '^\d{4}-\d{2}-\d{2}$'),
  kind        text not null default 'annual_leave'
                check (kind in ('annual_leave', 'sick', 'training', 'other')),
  note        text,
  created_by  uuid,
  created_at  timestamptz not null default now(),
  -- Inclusive range, so a single day is start = end. Lexicographic comparison
  -- is correct for zero-padded ISO dates.
  constraint staff_time_off_range check (end_date >= start_date)
);

-- The hot query is "everything for this business's staff around this date".
create index if not exists staff_time_off_business_idx
  on public.staff_time_off (business_id, staff_id, start_date);

alter table public.staff_time_off enable row level security;

-- A staff member sees and manages their own leave.
drop policy if exists "staff_time_off own read" on public.staff_time_off;
create policy "staff_time_off own read" on public.staff_time_off
  for select to authenticated using (staff_id = auth.uid());

drop policy if exists "staff_time_off own write" on public.staff_time_off;
create policy "staff_time_off own write" on public.staff_time_off
  for insert to authenticated with check (staff_id = auth.uid());

drop policy if exists "staff_time_off own delete" on public.staff_time_off;
create policy "staff_time_off own delete" on public.staff_time_off
  for delete to authenticated using (staff_id = auth.uid());

-- The owner sees and manages leave across their whole team - they need to
-- know who is away to run the diary.
drop policy if exists "staff_time_off business all" on public.staff_time_off;
create policy "staff_time_off business all" on public.staff_time_off
  for all to authenticated
  using (public.is_business_owner(business_id))
  with check (public.is_business_owner(business_id));

-- DELIBERATELY NO ANON POLICY. Customers must be able to see that a day is
-- unavailable, but not WHY someone is away - "sick" against a named person is
-- health data. The public booking surfaces read dates only, through the
-- service-role routes (/api/businesses, /api/availability), never directly.
