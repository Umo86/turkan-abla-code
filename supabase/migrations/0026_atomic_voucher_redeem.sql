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
