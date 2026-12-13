-- 0044: auth hardening for "verify later" (schema only - changes no row).
--
-- 1. public.account_verification.keep_confirm_pending
--      true while "Is this you?" waits for an answer after the email was
--      confirmed in the browser that started the account. Held jobs stay held
--      and consent is not synced until she says yes (src/lib/verifyLaterServer.ts).
--
-- 2. public.blob_cleanup_pending
--      job-photo folders whose deletion failed (or only partly worked); the
--      daily cron retries them. Holds only the folder prefix (a one-way hash
--      of the account id), never an email. Server-only.
--
-- 3. public.token_fresh()
--      false when the request's JWT was issued before the account's session
--      floor (account_verification.sessions_not_before, written when the
--      verification transition ended older sessions); true when the account
--      has no row or no floor. AND-ed into every customer-facing SELECT
--      policy, so a token held by someone whose session was ended cannot read
--      her rows through the Data API until it expires. One primary-key lookup.
--
-- Idempotent: safe to run again.

alter table public.account_verification
  add column if not exists keep_confirm_pending boolean not null default false;

create table if not exists public.blob_cleanup_pending (
  prefix      text primary key,
  attempts    integer not null default 1,
  last_error  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.blob_cleanup_pending enable row level security;
revoke all on public.blob_cleanup_pending from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'anonymous', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.blob_cleanup_pending from %I', r);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- token_fresh()
-- ---------------------------------------------------------------------------
create or replace function public.token_fresh()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((
    select case
             when v.sessions_not_before is null then true
             when (auth.jwt() ->> 'iat') ~ '^[0-9]{1,12}(\.[0-9]+)?$'
               then to_timestamp((auth.jwt() ->> 'iat')::double precision) >= v.sessions_not_before
             else false
           end
      from public.account_verification v
     where v.user_id = auth.uid()
  ), true)
$$;

comment on function public.token_fresh() is
  'False when the JWT was issued before account_verification.sessions_not_before for auth.uid(). True when there is no row/floor. Used in customer-facing RLS.';

revoke all on function public.token_fresh() from public;
do $$
declare r text;
begin
  foreach r in array array['anonymous', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('grant execute on function public.token_fresh() to %I', r);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Customer-facing SELECT policies: own row AND a fresh token.
-- Business, staff and admin policies (is_business_owner, staff_time_off own
-- read, businesses owner read) are left exactly as they are.
-- ---------------------------------------------------------------------------
do $$
declare
  p record;
begin
  for p in
    select * from (values
      ('profiles',                      'profiles self read',     'id'),
      ('bookings',                      'bookings customer read', 'customer_id'),
      ('booking_payments',              'booking_payments customer read', 'customer_id'),
      ('orders',                        'orders customer read',   'customer_id'),
      ('vouchers',                      'vouchers customer read', 'customer_id'),
      ('waitlist',                      'waitlist customer read', 'customer_id'),
      ('loyalty_accounts',              'loyalty customer read',  'customer_id'),
      ('gift_cards',                    'gift_cards purchaser read', 'purchaser_id'),
      ('reviews',                       'reviews author read',    'customer_id'),
      ('customer_vendor_relationships', 'cvr customer read',      'customer_id')
    ) as t(tbl, pol, col)
  loop
    if exists (select 1 from pg_policies where schemaname = 'public' and tablename = p.tbl and policyname = p.pol) then
      execute format(
        'alter policy %I on public.%I using (((select auth.uid()) = %I) and (select public.token_fresh()))',
        p.pol, p.tbl, p.col
      );
    else
      raise notice '0044: policy % on % not found, skipped', p.pol, p.tbl;
    end if;
  end loop;
end $$;
