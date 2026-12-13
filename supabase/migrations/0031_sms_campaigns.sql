-- 0031: SMS marketing campaigns.
--
-- Businesses can now run SMS campaigns to their OWN consenting customers,
-- alongside the existing platform-wide email blast. The campaigns table gains
-- a channel (and an optional audience segment), and the SMS credit ledger
-- learns bulk marketing debits: a campaign debits its whole audience up
-- front in one atomic call, then refunds whatever the provider refused.

alter table public.email_campaigns
  add column if not exists channel text not null default 'email';
alter table public.email_campaigns
  drop constraint if exists email_campaigns_channel_check;
alter table public.email_campaigns
  add constraint email_campaigns_channel_check check (channel in ('email', 'sms'));
alter table public.email_campaigns
  add column if not exists segment text;

comment on column public.email_campaigns.channel is
  'email = the paid platform-list blast; sms = a campaign to the business''s own consenting customers, paid in SMS credits.';
comment on column public.email_campaigns.segment is
  'Optional audience segment for SMS campaigns (all | new | loyal | lapsed | high_spender | birthday_soon).';

-- Two new ledger reasons, credits-only (marketing never consumes the monthly
-- reminder allowance - that is a plan feature for appointment texts), plus a
-- campaign reference of its own: booking_id has an FK to bookings and cannot
-- carry a campaign id.
alter table public.sms_credit_ledger
  add column if not exists campaign_id uuid references public.email_campaigns(id) on delete set null;
alter table public.sms_credit_ledger drop constraint if exists sms_credit_ledger_reason_check;
alter table public.sms_credit_ledger
  add constraint sms_credit_ledger_reason_check
  check (reason in (
    'purchase','grant','reminder','manual_reminder','refund','adjustment',
    'allowance','allowance_refund','marketing','marketing_refund'
  ));

-- Debits p_quantity credits in ONE row, atomically: the balance row is locked,
-- the whole amount must be affordable, and the ledger records the campaign in
-- extra-free form (delta carries the size). Returns true on success, false
-- when the balance cannot cover it - never a partial debit.
create or replace function public.consume_sms_credits_bulk(
  p_business uuid,
  p_quantity integer,
  p_campaign uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
  v_quantity integer := greatest(coalesce(p_quantity, 0), 0);
begin
  if v_quantity = 0 then
    return true;
  end if;

  insert into public.sms_credit_balances (business_id, balance)
  values (p_business, 0)
  on conflict (business_id) do nothing;

  select balance into v_balance
    from public.sms_credit_balances
   where business_id = p_business
     for update;

  if coalesce(v_balance, 0) < v_quantity then
    return false;
  end if;

  update public.sms_credit_balances
     set balance = balance - v_quantity, updated_at = now()
   where business_id = p_business
  returning balance into v_balance;

  insert into public.sms_credit_ledger (business_id, delta, reason, balance_after, campaign_id)
  values (p_business, -v_quantity, 'marketing', v_balance, p_campaign);

  return true;
end;
$$;

-- Returns unused credits after a campaign send (audience debited up front,
-- provider refused some). Same lock, one positive ledger row.
create or replace function public.refund_sms_credits_bulk(
  p_business uuid,
  p_quantity integer,
  p_campaign uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
  v_quantity integer := greatest(coalesce(p_quantity, 0), 0);
begin
  if v_quantity = 0 then
    return;
  end if;

  insert into public.sms_credit_balances (business_id, balance)
  values (p_business, 0)
  on conflict (business_id) do nothing;

  update public.sms_credit_balances
     set balance = balance + v_quantity, updated_at = now()
   where business_id = p_business
  returning balance into v_balance;

  insert into public.sms_credit_ledger (business_id, delta, reason, balance_after, campaign_id)
  values (p_business, v_quantity, 'marketing_refund', v_balance, p_campaign);
end;
$$;

-- Both functions are SECURITY DEFINER and take an arbitrary business id, so a
-- client able to call them could mint or burn any business's credits. Only the
-- server (owner role) may call them. Postgres grants EXECUTE to PUBLIC by
-- default, so the revoke must name PUBLIC as well as the Data API roles.
revoke all on function public.consume_sms_credits_bulk(uuid, integer, uuid) from public, authenticated, anonymous;
revoke all on function public.refund_sms_credits_bulk(uuid, integer, uuid)  from public, authenticated, anonymous;
