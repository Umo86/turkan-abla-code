-- ============================================================================
-- LAUNCH SECURITY HARDENING — apply these BEFORE deploying the matching code.
-- Paste this whole file into the Supabase SQL editor (project exampleprojectref)
-- and run it once. Equivalent to migrations 0023-0026. Safe to re-run.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 0023_admin_column_lockdown.sql
-- ----------------------------------------------------------------------------
-- ---------------------------------------------------------------------------
-- A1 (CRITICAL): Move the admin flag out of the self-writable `extra` jsonb.
--
-- Before this, admin status lived in profiles.extra.isAdmin. But 0002 grants
-- UPDATE(extra) to `authenticated`, and the "profiles self update" RLS policy
-- (0001) only checks auth.uid()=id — so ANY signed-in user could, with the
-- public anon key and their own JWT, run:
--     update profiles set extra = '{"isAdmin":true}' where id = <own uid>
-- and then pass requireAdmin() on every /api/admin/* route (all-user PII,
-- delete users, pricing, refunds, gift cards, SMS/campaigns). extra.role also
-- shadowed the clamped `role` column, bypassing requireServerRole(['admin']).
--
-- Fix: a dedicated is_admin column that `authenticated` has NO update grant on
-- (new columns are not covered by 0002's column allowlist), plus a scrub of the
-- untrusted keys from the client-writable blob. The application layer stops
-- reading admin/role from extra (see src/lib/profileMapping.ts).
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists is_admin boolean not null default false;

-- Backfill genuine admins from the old location before we scrub it.
update public.profiles
  set is_admin = true
  where coalesce((extra->>'isAdmin')::boolean, false) = true
    and is_admin = false;

-- Remove the now-untrusted security keys from the self-writable jsonb so a
-- lingering value can never be read as authoritative again.
update public.profiles
  set extra = (extra - 'isAdmin' - 'admin' - 'role')
  where extra is not null
    and extra ?| array['isAdmin', 'admin', 'role'];

-- Belt-and-suspenders: is_admin is not in 0002's granted column list, but assert
-- explicitly that the browser role can never write it (survives a future blanket
-- grant). service_role (used by the server-only bootstrap route) is unaffected.
revoke update (is_admin) on public.profiles from authenticated;

-- ----------------------------------------------------------------------------
-- 0024_vendor_table_write_lockdown.sql
-- ----------------------------------------------------------------------------
-- ---------------------------------------------------------------------------
-- A2 (HIGH): Write lockdown on vendor-owned tables.
--
-- public.businesses / services / products have owner-scoped "for all" RLS
-- policies but never had the table-wide write grant revoked from `authenticated`
-- (unlike profiles in 0002). Row-level RLS cannot restrict COLUMNS, so a vendor
-- could, with the public anon key + their own JWT, write ANY column on their own
-- row directly against PostgREST — forging trust_state, rating_sum/rating_count
-- (a fake 5-star), listing_status (self-publish), matching_profile (search
-- ranking), or boosted_at (a free paid-boost) — bypassing every validating API
-- route. INSERT/DELETE are revoked too, otherwise a vendor could delete-and-
-- reinsert their row with forged columns.
--
-- Every legitimate write to these tables already goes through a service-role API
-- route (business-profile, business-settings, onboarding, services, products,
-- admin/*), which bypasses grants and RLS. The ONLY direct browser write is the
-- dashboard logo upload (src/app/dashboard/page.tsx), so `logo` is the single
-- column the client keeps write access to.
--
-- special_offers is already safe: 0011 dropped its "owner all" write policy, so
-- RLS denies direct client writes regardless of grants.
-- ---------------------------------------------------------------------------

revoke insert, update, delete on public.businesses from authenticated;
grant  update (logo)          on public.businesses to authenticated;

revoke insert, update, delete on public.services  from authenticated;
revoke insert, update, delete on public.products  from authenticated;

-- ----------------------------------------------------------------------------
-- 0025_atomic_rate_limit.sql
-- ----------------------------------------------------------------------------
-- ---------------------------------------------------------------------------
-- B1 (MEDIUM): Make the durable rate limiter atomic.
--
-- enforceDurableRateLimit() did SELECT-then-UPDATE, so a burst of concurrent
-- requests all read the same count and each incremented from it — sailing past
-- the cap. This RPC folds the read, window-reset, and increment into a single
-- atomic INSERT ... ON CONFLICT DO UPDATE, returning whether the caller is still
-- within the limit. One statement = no lost-update race.
-- ---------------------------------------------------------------------------

create or replace function public.increment_rate_limit(
  p_id text,
  p_limit integer,
  p_window_ms bigint
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now   timestamptz := now();
  v_count integer;
begin
  insert into public.rate_limits (id, count, reset_at)
    values (p_id, 1, v_now + make_interval(secs => p_window_ms / 1000.0))
  on conflict (id) do update
    set count = case when public.rate_limits.reset_at <= v_now then 1
                     else public.rate_limits.count + 1 end,
        reset_at = case when public.rate_limits.reset_at <= v_now
                        then v_now + make_interval(secs => p_window_ms / 1000.0)
                        else public.rate_limits.reset_at end
  returning count into v_count;

  -- true  => request is allowed (still within the window's limit)
  -- false => over the limit, caller should reject
  return v_count <= p_limit;
end;
$$;

-- Only the server (service_role) ever calls this; the browser roles must not.
revoke all on function public.increment_rate_limit(text, integer, bigint) from public, anon, authenticated;
grant execute on function public.increment_rate_limit(text, integer, bigint) to service_role;

-- ----------------------------------------------------------------------------
-- 0026_atomic_voucher_redeem.sql
-- ----------------------------------------------------------------------------
-- ---------------------------------------------------------------------------
-- C1 (MEDIUM): Make voucher redemption atomic.
--
-- redeemVoucherByCode() did SELECT (check status='valid') then UPDATE from the
-- browser client — two scans of the same code in quick succession both read
-- 'valid' and both redeemed it (a single-use voucher used twice, or a session
-- package decremented past where it should). This RPC folds the eligibility
-- check and the claim into one conditional UPDATE (... where status='valid'),
-- so only one concurrent caller can win the row. SECURITY INVOKER keeps the
-- existing "vouchers business all" RLS policy in force — a business can still
-- only redeem its own vouchers.
-- ---------------------------------------------------------------------------

create or replace function public.redeem_voucher(p_code text, p_business uuid)
returns public.vouchers
language plpgsql
security invoker
set search_path = public
as $$
declare
  v public.vouchers;
  v_now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  update public.vouchers
     set
       sessions_remaining = case
                              when sessions_total is not null
                                then greatest(0, coalesce(sessions_remaining, sessions_total) - 1)
                              else sessions_remaining end,
       status = case
                  when sessions_total is not null then
                    case when greatest(0, coalesce(sessions_remaining, sessions_total) - 1) = 0
                         then 'redeemed' else 'valid' end
                  else 'redeemed'
                end,
       redeemed_at = v_now_ms
   where code = p_code
     and business_id = p_business
     and status = 'valid'
     and (nullif(expires_at, '') is null or nullif(expires_at, '')::timestamptz > now())
     and (sessions_total is null or coalesce(sessions_remaining, sessions_total) > 0)
   returning * into v;

  if found then
    return v;
  end if;

  -- Nothing claimed — report the precise reason from the current row state so
  -- the client can show the right message (and the redeemed-on date).
  select * into v from public.vouchers where code = p_code and business_id = p_business;
  if not found then
    raise exception 'voucher_not_found';
  elsif v.status = 'redeemed' then
    raise exception 'voucher_already_redeemed:%', coalesce(v.redeemed_at, 0);
  elsif nullif(v.expires_at, '') is not null and v.expires_at::timestamptz <= now() then
    raise exception 'voucher_expired';
  else
    raise exception 'voucher_not_redeemable';
  end if;
end;
$$;

revoke all on function public.redeem_voucher(text, uuid) from public, anon;
grant execute on function public.redeem_voucher(text, uuid) to authenticated, service_role;

commit;
