-- Usage-based monetisation.
--
-- The flat Studio/Salon tiers from 0003 are replaced by: free forever with the
-- owner's own seat, then pay as you grow —
--
--   * £8/month per additional staff seat  (public.business_seats)
--   * prepaid SMS credits, email stays free (public.sms_credit_*)
--   * booking commission on MARKETPLACE bookings only (booking_payments.channel)
--   * deposits and no-show fees            (booking_payments.kind)
--   * a fee on same-day payouts            (public.payout_requests)
--
-- Re-runnable, same convention as 0001/0003: tables this migration owns are
-- dropped first; columns on tables owned by earlier migrations use "if not exists".

drop table if exists public.payout_requests cascade;
drop table if exists public.sms_credit_ledger cascade;
drop table if exists public.sms_credit_balances cascade;
drop table if exists public.business_seats cascade;
drop function if exists public.consume_sms_credit(uuid, text, uuid) cascade;
drop function if exists public.refund_sms_credit(uuid, uuid, text) cascade;
drop function if exists public.add_sms_credits(uuid, integer, text) cascade;
drop function if exists public.billable_seat_count(uuid) cascade;


-- ---------------------------------------------------------------------------
-- Plan tiers are gone. Everyone is on the free base; entitlements now come from
-- what they have PURCHASED (seats, credits), not from a tier.
--
-- The columns are kept rather than dropped so existing reads don't explode
-- mid-deploy, but they are pinned to 'free' and the tier check constraints go.
-- ---------------------------------------------------------------------------
alter table public.businesses           drop constraint if exists businesses_plan_id_check;
alter table public.vendor_subscriptions drop constraint if exists vendor_subscriptions_plan_id_check;

update public.businesses           set plan_id = 'free' where plan_id is distinct from 'free';
update public.vendor_subscriptions set plan_id = 'free' where plan_id is distinct from 'free';

alter table public.businesses
  add constraint businesses_plan_id_check check (plan_id = 'free');
alter table public.vendor_subscriptions
  add constraint vendor_subscriptions_plan_id_check check (plan_id = 'free');


-- ---------------------------------------------------------------------------
-- business_seats — the billing record for staff seats.
--
-- profiles.role='staff' is the functional truth, but it carries businessId
-- inside the `extra` jsonb blob, which is a poor thing to invoice from. This
-- table is the auditable record billing reads.
--
-- BILLABLE = 'pending' + 'active'. Pending must count, or a vendor could queue
-- unlimited invitations for free. The owner's own seat is never a row here — it
-- is the free allowance.
-- ---------------------------------------------------------------------------
create table public.business_seats (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null references public.businesses(id) on delete cascade,
  staff_profile_id uuid references public.profiles(id) on delete set null,
  invite_id        uuid references public.staff_invites(id) on delete set null,
  status           text not null default 'pending'
                     check (status in ('pending','active','released')),
  activated_at     timestamptz,
  released_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
alter table public.business_seats enable row level security;
create index business_seats_business_idx on public.business_seats (business_id, status);

-- One live seat per staff member per business; released rows are history.
create unique index business_seats_active_staff_idx
  on public.business_seats (business_id, staff_profile_id)
  where staff_profile_id is not null and status <> 'released';

-- One live seat per invite, so a resend can't double-bill.
create unique index business_seats_invite_idx
  on public.business_seats (invite_id)
  where invite_id is not null and status <> 'released';

create policy "business_seats owner read" on public.business_seats
  for select to authenticated using (public.is_business_owner(business_id));
-- Writes are service-role only: seats are a billing record.

-- Backfill from existing staff so live vendors are neither over- nor
-- under-charged on the first invoice. businessId lives in profiles.extra.
insert into public.business_seats (business_id, staff_profile_id, status, activated_at)
select (p.extra->>'businessId')::uuid, p.id, 'active', now()
  from public.profiles p
 where p.role = 'staff'
   and p.extra->>'businessId' is not null
   and exists (select 1 from public.businesses b where b.id = (p.extra->>'businessId')::uuid)
on conflict do nothing;

-- Pending invites that were never accepted also occupy a seat.
insert into public.business_seats (business_id, invite_id, status)
select i.business_id, i.id, 'pending'
  from public.staff_invites i
 where i.status = 'pending'
   and (i.expires_at is null or i.expires_at > (extract(epoch from now()) * 1000)::bigint)
on conflict do nothing;


create function public.billable_seat_count(p_business uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(count(*), 0)::integer
    from public.business_seats
   where business_id = p_business
     and status in ('pending','active');
$$;


-- Seat subscription state. One Stripe subscription item whose QUANTITY is the
-- seat count, so Stripe handles proration on every add/remove.
alter table public.vendor_subscriptions
  add column if not exists seat_quantity      integer not null default 0,
  add column if not exists stripe_seat_item_id text;


-- ---------------------------------------------------------------------------
-- SMS credits. Email is free and unmetered — nothing below touches it.
--
-- Prepaid: the balance is decremented BEFORE dispatch and refunded if the
-- provider fails. Debiting after a successful send would give away SMS whenever
-- the process died in between.
-- ---------------------------------------------------------------------------
create table public.sms_credit_balances (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  balance     integer not null default 0 check (balance >= 0),
  updated_at  timestamptz not null default now()
);
alter table public.sms_credit_balances enable row level security;
create policy "sms balance owner read" on public.sms_credit_balances
  for select to authenticated using (public.is_business_owner(business_id));

create table public.sms_credit_ledger (
  id                  uuid primary key default gen_random_uuid(),
  business_id         uuid not null references public.businesses(id) on delete cascade,
  delta               integer not null,   -- + purchases/grants/refunds, - sends
  reason              text not null
                        check (reason in ('purchase','grant','reminder','manual_reminder','refund','adjustment')),
  balance_after       integer not null,
  stripe_session_id   text,
  booking_id          uuid references public.bookings(id) on delete set null,
  provider_message_id text,
  created_at          timestamptz not null default now()
);
alter table public.sms_credit_ledger enable row level security;
create index sms_ledger_business_idx on public.sms_credit_ledger (business_id, created_at desc);
-- A replayed Stripe webhook must never top up twice.
create unique index sms_ledger_session_idx on public.sms_credit_ledger (stripe_session_id)
  where stripe_session_id is not null;

create policy "sms ledger owner read" on public.sms_credit_ledger
  for select to authenticated using (public.is_business_owner(business_id));


-- Atomic debit. Returns false when there is nothing left to spend, so the
-- caller skips the send rather than sending on credit.
create function public.consume_sms_credit(
  p_business uuid,
  p_reason   text,
  p_booking  uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
begin
  -- Row lock serialises concurrent sends for one business, so the balance can
  -- never be driven negative by two cron workers racing.
  select balance into v_balance
    from public.sms_credit_balances
   where business_id = p_business
     for update;

  if v_balance is null or v_balance < 1 then
    return false;
  end if;

  update public.sms_credit_balances
     set balance = balance - 1, updated_at = now()
   where business_id = p_business
  returning balance into v_balance;

  insert into public.sms_credit_ledger (business_id, delta, reason, balance_after, booking_id)
  values (p_business, -1, p_reason, v_balance, p_booking);

  return true;
end;
$$;


-- Puts a credit back when the provider rejected the message after we debited.
create function public.refund_sms_credit(
  p_business uuid,
  p_booking  uuid default null,
  p_reason   text default 'refund'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
begin
  update public.sms_credit_balances
     set balance = balance + 1, updated_at = now()
   where business_id = p_business
  returning balance into v_balance;

  if v_balance is null then
    return;
  end if;

  insert into public.sms_credit_ledger (business_id, delta, reason, balance_after, booking_id)
  values (p_business, 1, p_reason, v_balance, p_booking);
end;
$$;


-- Idempotent top-up. p_session_id is the Stripe Checkout Session; the unique
-- partial index on the ledger makes a redelivered webhook a no-op.
create function public.add_sms_credits(
  p_business   uuid,
  p_quantity   integer,
  p_session_id text default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
begin
  if p_quantity is null or p_quantity < 1 then
    raise exception 'add_sms_credits requires a positive quantity';
  end if;

  if p_session_id is not null and exists (
    select 1 from public.sms_credit_ledger where stripe_session_id = p_session_id
  ) then
    select balance into v_balance from public.sms_credit_balances where business_id = p_business;
    return coalesce(v_balance, 0);
  end if;

  insert into public.sms_credit_balances (business_id, balance)
  values (p_business, p_quantity)
  on conflict (business_id) do update
    set balance = public.sms_credit_balances.balance + excluded.balance,
        updated_at = now()
  returning balance into v_balance;

  insert into public.sms_credit_ledger
    (business_id, delta, reason, balance_after, stripe_session_id)
  values
    (p_business, p_quantity, case when p_session_id is null then 'grant' else 'purchase' end,
     v_balance, p_session_id);

  return v_balance;
end;
$$;


-- ---------------------------------------------------------------------------
-- Deposits, no-show fees and acquisition channel on the payment ledger.
--
-- Reusing booking_payments rather than building a parallel table means refunds,
-- the webhook and the commission split all keep working unchanged.
-- ---------------------------------------------------------------------------
alter table public.booking_payments
  add column if not exists kind    text not null default 'full',
  add column if not exists channel text not null default 'marketplace';

alter table public.booking_payments drop constraint if exists booking_payments_kind_check;
alter table public.booking_payments
  add constraint booking_payments_kind_check check (kind in ('full','deposit','no_show_fee'));

alter table public.booking_payments drop constraint if exists booking_payments_channel_check;
alter table public.booking_payments
  add constraint booking_payments_channel_check check (channel in ('marketplace','widget','direct'));


-- ---------------------------------------------------------------------------
-- Cron dedupe markers.
--
-- The crons are moving off Firestore, where these lived as document fields.
-- Claimed with a conditional `update ... where <marker> is null returning id`,
-- which is as safe against concurrent runs as the Firestore transaction was.
-- ---------------------------------------------------------------------------
alter table public.bookings
  add column if not exists reminder_sent_at       bigint,
  add column if not exists rebook_nudge_sent_at   bigint,
  add column if not exists winback_nudge_sent_at  bigint;

-- Supports the reminder sweep's "next 24h, not yet reminded" window.
create index if not exists bookings_reminder_window_idx
  on public.bookings (start_ms) where reminder_sent_at is null;


-- ---------------------------------------------------------------------------
-- payout_requests — same-day payouts.
--
-- The fee is NOT netted off the payout: the funds sit in the CONNECTED
-- account's balance and Stripe has no connected->platform transfer. It is billed
-- as an invoice item on the vendor's subscription customer instead.
-- ---------------------------------------------------------------------------
create table public.payout_requests (
  id                     uuid primary key default gen_random_uuid(),
  business_id            uuid not null references public.businesses(id) on delete cascade,
  stripe_payout_id       text unique,
  stripe_invoice_item_id text,
  amount_minor           bigint not null,
  fee_minor              bigint not null default 0,
  currency               text not null default 'gbp',
  status                 text not null default 'pending'
                           check (status in ('pending','paid','failed','canceled')),
  failure_message        text,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
alter table public.payout_requests enable row level security;
create index payout_requests_business_idx on public.payout_requests (business_id, created_at desc);

create policy "payout_requests owner read" on public.payout_requests
  for select to authenticated using (public.is_business_owner(business_id));


-- Trusted API routes call these with the service role; they must never be
-- reachable from a browser session.
revoke all on function public.billable_seat_count(uuid)              from public, anon, authenticated;
revoke all on function public.consume_sms_credit(uuid, text, uuid)   from public, anon, authenticated;
revoke all on function public.refund_sms_credit(uuid, uuid, text)    from public, anon, authenticated;
revoke all on function public.add_sms_credits(uuid, integer, text)   from public, anon, authenticated;


-- updated_at triggers, matching the convention in 0001.
do $$
declare t text;
begin
  foreach t in array array['business_seats','sms_credit_balances','payout_requests'] loop
    execute format('drop trigger if exists touch_%1$s on public.%1$s;', t);
    execute format(
      'create trigger touch_%1$s before update on public.%1$s
         for each row execute function public.touch_updated_at();', t);
  end loop;
end $$;
