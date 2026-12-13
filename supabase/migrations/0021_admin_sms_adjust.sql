-- ---------------------------------------------------------------------------
-- 0021 — admin correction of the prepaid SMS credit balance, in either
-- direction, from the /gs console.
--
-- WHY A NEW FUNCTION. add_sms_credits (0010) deliberately raises on any
-- non-positive quantity: it exists for purchases and goodwill grants, and a
-- Stripe webhook must never be able to subtract. That leaves no atomic way to
-- take credits away — a clawback after a granting mistake, or aligning the
-- ledger after a support case. Doing a read-modify-write from the admin route
-- instead would race the reminder sweep, which debits this same balance under
-- the sms_credit_balances row lock (consume_sms_credit, 0010; and
-- consume_sms_allowance_or_credit, 0019). So the correction takes the SAME
-- lock and does its check-and-write inside one function.
--
-- ATOMICITY IS THE WHOLE POINT. The below-zero check and the update happen
-- under `for update` on the balances row: a sweep spending the last credit and
-- an admin clawing back three credits serialise, and whichever runs second
-- sees the truth. The balance column's own `check (balance >= 0)` is the last
-- line of defence; this function refuses first with a readable error.
--
-- Ledger reason is 'adjustment' (already legal since 0010's reason CHECK, kept
-- by 0019's re-add) — distinct from 'grant', so a purchase, a goodwill grant
-- and an admin correction stay tellable-apart in the ledger forever. Positive
-- admin grants keep going through add_sms_credits(..., null) → 'grant'; this
-- function is the correction path.
--
-- Re-runnable, same convention as 0019: drop-first.
-- ---------------------------------------------------------------------------

drop function if exists public.adjust_sms_credits(uuid, integer) cascade;

create function public.adjust_sms_credits(
  p_business uuid,
  p_delta    integer
)
returns integer  -- the new balance
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
begin
  if p_delta is null or p_delta = 0 then
    raise exception 'adjust_sms_credits requires a non-zero delta';
  end if;

  -- Guarantees there is a row to lock — `for update` on nothing locks nothing
  -- (same trick as consume_sms_allowance_or_credit in 0019). A business that
  -- has never bought a credit reads as balance 0 either way.
  insert into public.sms_credit_balances (business_id, balance)
  values (p_business, 0)
  on conflict (business_id) do nothing;

  select balance into v_balance
    from public.sms_credit_balances
   where business_id = p_business
     for update;

  -- Refuse rather than clamp: silently writing 0 would hide how far off the
  -- admin's mental model was, and the ledger row would not add up.
  if coalesce(v_balance, 0) + p_delta < 0 then
    raise exception 'adjust_sms_credits: balance is % and delta % would take it below zero',
      coalesce(v_balance, 0), p_delta;
  end if;

  update public.sms_credit_balances
     set balance = balance + p_delta, updated_at = now()
   where business_id = p_business
  returning balance into v_balance;

  insert into public.sms_credit_ledger (business_id, delta, reason, balance_after)
  values (p_business, p_delta, 'adjustment', v_balance);

  return v_balance;
end;
$$;

-- Trusted API routes call this with the service role; it must never be
-- reachable from a browser session.
revoke all on function public.adjust_sms_credits(uuid, integer) from public, anon, authenticated;

comment on function public.adjust_sms_credits(uuid, integer) is
  'Admin correction of the prepaid SMS credit balance, either direction, under the same row lock the send path takes. Refuses to take the balance below zero. Writes a ledger row with reason ''adjustment''. Positive goodwill grants keep using add_sms_credits (reason ''grant'').';
