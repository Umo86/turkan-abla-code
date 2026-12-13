-- ---------------------------------------------------------------------------
-- 0019 — the monthly SMS allowance that comes WITH a paid plan.
--
-- Small includes 50 texts a calendar month, Big 100, Free none. Those numbers
-- live in src/lib/plans.ts and are passed IN as p_allowance; deliberately no
-- copy of them here, because two sources of truth for a plan limit is how the
-- pricing page ends up promising what the server does not give.
--
-- Order of spending: allowance first, prepaid credits second. A business must
-- never burn a credit it paid for while free messages sit unused, and the
-- allowance does not roll over — so spending it first is also the only order
-- that does not waste it.
--
-- COUNTED, NOT STORED. "How many included texts has this business used this
-- month" is a query over sms_credit_ledger, which already carries business_id,
-- reason and created_at. A counter column would need a monthly reset job and
-- could drift away from what was actually sent; a count cannot. An allowance
-- send therefore writes a ledger row with delta 0 — auditable and countable,
-- without moving the paid balance.
--
-- Re-runnable, same convention as 0010: the functions this migration owns are
-- dropped first, and the reason CHECK is dropped before it is re-added.
-- ---------------------------------------------------------------------------

drop function if exists public.consume_sms_allowance_or_credit(uuid, integer, text, uuid) cascade;
drop function if exists public.refund_sms_send(uuid, text, uuid) cascade;
drop function if exists public.sms_allowance_used(uuid) cascade;
drop function if exists public.sms_allowance_month_start() cascade;


-- Two new reasons on the ledger:
--   'allowance'        — an included text was sent (delta 0)
--   'allowance_refund' — the provider refused it, so it is given back (delta 0)
-- Both keep delta at 0: the allowance is not money and must not move a balance.
alter table public.sms_credit_ledger drop constraint if exists sms_credit_ledger_reason_check;
alter table public.sms_credit_ledger
  add constraint sms_credit_ledger_reason_check
  check (reason in (
    'purchase','grant','reminder','manual_reminder','refund','adjustment',
    'allowance','allowance_refund'
  ));


-- The monthly count reads only these two reasons, most recently for the current
-- month. sms_ledger_business_idx (business_id, created_at desc) would serve it,
-- but it also carries every purchase and every send; this partial index holds
-- allowance rows only, so it stays a fraction of the size and the count never
-- has to filter the rest away.
create index if not exists sms_ledger_allowance_month_idx
  on public.sms_credit_ledger (business_id, created_at)
  where reason in ('allowance','allowance_refund');


-- ---------------------------------------------------------------------------
-- The month boundary is EUROPE/LONDON, not UTC.
--
-- It has to match how the booking quota counts a month (src/app/api/bookings
-- /route.ts counts from londonSlotMillis(<1st>, "00:00")), or a business would
-- be told its month rolled over at a different instant for texts than for
-- bookings. Under BST that is an hour of sends allowed or refused wrongly.
--
-- `now() at time zone 'Europe/London'` drops to London wall clock, date_trunc
-- finds local midnight on the 1st, and the second `at time zone` lifts it back
-- to a timestamptz so it can be compared with created_at directly. Both
-- conversions are required — doing only the first compares a local timestamp
-- against an absolute one and silently shifts by the offset.
-- ---------------------------------------------------------------------------
create function public.sms_allowance_month_start()
returns timestamptz
language sql
stable
as $$
  select date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London';
$$;


-- Included texts spent this London month: sends MINUS refunds. Counting the
-- sends alone would silently eat a message every time Infobip rejected one.
create function public.sms_allowance_used(p_business uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(case when reason = 'allowance' then 1 else -1 end), 0)::integer
    from public.sms_credit_ledger
   where business_id = p_business
     and reason in ('allowance','allowance_refund')
     and created_at >= public.sms_allowance_month_start();
$$;


-- ---------------------------------------------------------------------------
-- The one decision point for "may this text be sent, and what pays for it".
--
-- Returns 'allowance', 'credit', or null — null meaning nothing is available
-- and the CALLER MUST NOT SEND.
--
-- ATOMICITY IS THE WHOLE POINT. Two overlapping cron sweeps must not both read
-- "49 used" and both send, which is exactly what a read in the route followed
-- by a write here would allow. The count and the insert happen inside this one
-- function, under the same row lock consume_sms_credit takes on
-- sms_credit_balances — one lock per business covering BOTH paths, so an
-- allowance send and a credit send cannot race each other either.
--
-- The balances row is created first when it is missing: a business that has
-- never bought a credit has no row, and `for update` on nothing locks nothing,
-- which is precisely the allowance-only business this must serialise.
--
-- p_reason ('reminder' | 'manual_reminder') labels the CREDIT row. An allowance
-- row is labelled 'allowance' because that is what makes it countable; the
-- booking id still records what it was for.
-- ---------------------------------------------------------------------------
create function public.consume_sms_allowance_or_credit(
  p_business  uuid,
  p_allowance integer,
  p_reason    text,
  p_booking   uuid default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance   integer;
  v_allowance integer := greatest(coalesce(p_allowance, 0), 0);
  v_used      integer;
begin
  -- Guarantees there is a row to lock. Harmless when the business has never
  -- topped up: a zero balance reads the same as no row at all.
  insert into public.sms_credit_balances (business_id, balance)
  values (p_business, 0)
  on conflict (business_id) do nothing;

  select balance into v_balance
    from public.sms_credit_balances
   where business_id = p_business
     for update;

  -- INCLUDED FIRST. Counted under the lock, so a second worker blocks here
  -- until this transaction has written its row and the count includes it.
  if v_allowance > 0 then
    select coalesce(sum(case when reason = 'allowance' then 1 else -1 end), 0)::integer
      into v_used
      from public.sms_credit_ledger
     where business_id = p_business
       and reason in ('allowance','allowance_refund')
       and created_at >= public.sms_allowance_month_start();

    if v_used < v_allowance then
      insert into public.sms_credit_ledger (business_id, delta, reason, balance_after, booking_id)
      values (p_business, 0, 'allowance', coalesce(v_balance, 0), p_booking);
      return 'allowance';
    end if;
  end if;

  -- Allowance exhausted (or the plan has none) — fall back to prepaid credit.
  if coalesce(v_balance, 0) < 1 then
    return null;
  end if;

  update public.sms_credit_balances
     set balance = balance - 1, updated_at = now()
   where business_id = p_business
  returning balance into v_balance;

  insert into public.sms_credit_ledger (business_id, delta, reason, balance_after, booking_id)
  values (p_business, -1, p_reason, v_balance, p_booking);

  return 'credit';
end;
$$;


-- ---------------------------------------------------------------------------
-- Give back whatever was actually spent, when the provider then refused the
-- message. p_source is the string consume_sms_allowance_or_credit returned.
--
-- Refunding a CREDIT for an ALLOWANCE send would mint free credits out of every
-- provider failure, so the two paths are kept strictly apart: an allowance send
-- comes back as an 'allowance_refund' row (delta 0), which the monthly count
-- subtracts, and only a credit send touches the balance.
-- ---------------------------------------------------------------------------
create function public.refund_sms_send(
  p_business uuid,
  p_source   text,
  p_booking  uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
begin
  if p_source = 'allowance' then
    select balance into v_balance from public.sms_credit_balances where business_id = p_business;

    insert into public.sms_credit_ledger (business_id, delta, reason, balance_after, booking_id)
    values (p_business, 0, 'allowance_refund', coalesce(v_balance, 0), p_booking);
    return;
  end if;

  if p_source = 'credit' then
    perform public.refund_sms_credit(p_business, p_booking, 'refund');
    return;
  end if;

  -- Anything else (null, a typo) spent nothing, so there is nothing to return.
  return;
end;
$$;


-- Trusted API routes call these with the service role; they must never be
-- reachable from a browser session.
revoke all on function public.sms_allowance_month_start()                                from public, anon, authenticated;
revoke all on function public.sms_allowance_used(uuid)                                   from public, anon, authenticated;
revoke all on function public.consume_sms_allowance_or_credit(uuid, integer, text, uuid) from public, anon, authenticated;
revoke all on function public.refund_sms_send(uuid, text, uuid)                          from public, anon, authenticated;


comment on function public.consume_sms_allowance_or_credit(uuid, integer, text, uuid) is
  'Spends one text: the plan''s monthly included allowance first (ledger row, delta 0, reason ''allowance''), then a prepaid credit. Returns ''allowance'', ''credit'' or null (nothing available - do not send). p_allowance comes from src/lib/plans.ts. Month boundary is Europe/London.';

comment on function public.refund_sms_send(uuid, text, uuid) is
  'Returns whatever consume_sms_allowance_or_credit spent, given the source string it returned. Never refunds a credit for an allowance send.';
