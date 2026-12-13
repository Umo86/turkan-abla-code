-- Country-split billing (TR £25/month membership), paid offer listings, and
-- email campaigns. One migration because the three features ship together and
-- the user applies these by hand (db push is broken against this project).
--
-- Re-runnable, same conventions as 0001/0009: owned tables drop first, columns
-- added to tables owned elsewhere use "if not exists".

-- ---------------------------------------------------------------------------
-- 1. TR membership state on vendor_subscriptions (0009 owns the table).
--
-- One Stripe subscription per vendor now carries up to TWO items: the TR
-- £25/month base membership and the £8/month seat item. `plan_id` is pinned to
-- its own CHECK by 0009's tier machinery, so the membership gets its own
-- columns instead of fighting that constraint.
-- ---------------------------------------------------------------------------
alter table public.vendor_subscriptions
  add column if not exists base_plan text not null default 'none',
  add column if not exists stripe_base_item_id text;

alter table public.vendor_subscriptions drop constraint if exists vendor_subscriptions_base_plan_check;
alter table public.vendor_subscriptions
  add constraint vendor_subscriptions_base_plan_check check (base_plan in ('none', 'tr_monthly'));


-- ---------------------------------------------------------------------------
-- 2. Offers become paid listings (£7 / 7 days).
--
-- Writes move entirely to service-role API routes. The old "owner all" policy
-- let a business set status='active' itself through supabase-js - once
-- activation costs £7 that is a free-publication loophole, so owners keep only
-- SELECT on their own rows (all statuses; the public policy only shows
-- 'active').
-- ---------------------------------------------------------------------------
drop policy if exists "special_offers owner all" on public.special_offers;
drop policy if exists "special_offers owner read" on public.special_offers;
create policy "special_offers owner read" on public.special_offers
  for select to authenticated using (public.is_business_owner(business_id));

-- Offer prices are major-unit decimals in the app (e.g. 59.99); the integer
-- columns from 0001 would silently round them. Same for voucher amounts.
alter table public.special_offers
  alter column original_price type numeric(10,2),
  alter column discounted_price type numeric(10,2);
alter table public.vouchers
  alter column amount_paid type numeric(10,2),
  alter column original_price type numeric(10,2);

-- Lifecycle: created unpaid -> £7 payment -> active for 7 days -> expired.
update public.special_offers set status = 'active'
  where status not in ('pending_payment', 'active', 'archived', 'expired');
alter table public.special_offers drop constraint if exists special_offers_status_check;
alter table public.special_offers
  add constraint special_offers_status_check
  check (status in ('pending_payment', 'active', 'archived', 'expired'));

-- Webhook idempotency for boost grants (the Firestore version used the session
-- id as the doc id; the unique index is the Postgres equivalent).
create unique index if not exists offer_boosts_session_idx
  on public.offer_boosts ((extra->>'sessionId'))
  where extra->>'sessionId' is not null;

-- Voucher issuance is idempotent on the Stripe Checkout session.
create unique index if not exists vouchers_session_idx
  on public.vouchers (stripe_session_id)
  where stripe_session_id is not null;

-- Replaces the Firestore transaction in /api/checkout/confirm: one atomic
-- voucher insert + sold increment, safe to replay. SECURITY DEFINER and
-- revoked from clients - only the service role may issue vouchers.
create or replace function public.purchase_offer_voucher(
  p_session_id text,
  p_offer uuid,
  p_customer uuid,
  p_customer_name text,
  p_customer_email text,
  p_amount numeric,
  p_code text,
  p_expires_at text
) returns public.vouchers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_offer public.special_offers%rowtype;
  v_voucher public.vouchers%rowtype;
  v_sessions integer;
begin
  -- Replay: hand back the voucher that already exists for this session.
  select * into v_voucher from public.vouchers where stripe_session_id = p_session_id;
  if found then
    return v_voucher;
  end if;

  select * into v_offer from public.special_offers where id = p_offer for update;
  if not found then
    raise exception 'This offer no longer exists.';
  end if;
  if v_offer.quantity is not null and v_offer.sold >= v_offer.quantity then
    raise exception 'This offer is sold out.';
  end if;

  v_sessions := case when v_offer.offer_type = 'package' and coalesce(v_offer.session_count, 0) > 0
                     then v_offer.session_count else null end;

  insert into public.vouchers (
    offer_id, offer_title, business_id, business_name,
    customer_id, customer_name, customer_email,
    code, amount_paid, original_price, status, stripe_session_id,
    purchased_at, expires_at, sessions_total, sessions_remaining
  )
  select
    v_offer.id, v_offer.title, v_offer.business_id,
    coalesce(b.business_name, b.company_name, ''),
    p_customer, p_customer_name, p_customer_email,
    p_code, p_amount, v_offer.original_price, 'valid', p_session_id,
    (extract(epoch from now()) * 1000)::bigint, p_expires_at, v_sessions, v_sessions
  from public.businesses b where b.id = v_offer.business_id
  returning * into v_voucher;

  update public.special_offers set sold = sold + 1 where id = p_offer;
  return v_voucher;
end;
$$;

revoke execute on function public.purchase_offer_voucher(text, uuid, uuid, text, text, numeric, text, text) from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 3. Email campaigns (£50 blast to the opted-in mailing list).
-- ---------------------------------------------------------------------------
drop table if exists public.email_campaigns cascade;
create table public.email_campaigns (
  id                uuid primary key default gen_random_uuid(),
  business_id       uuid not null references public.businesses(id) on delete cascade,
  subject           text not null,
  body              text not null,
  status            text not null default 'pending_payment'
    check (status in ('pending_payment', 'pending_approval', 'approved', 'rejected', 'sent', 'failed')),
  stripe_session_id text unique,
  audience_count    integer,
  rejection_reason  text,
  sent_at           timestamptz,
  extra             jsonb not null default '{}'::jsonb,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
alter table public.email_campaigns enable row level security;
create policy "email_campaigns owner read" on public.email_campaigns
  for select to authenticated using (public.is_business_owner(business_id));
-- Writes are service-role only: payment and moderation state must never be
-- client-writable.

-- One open campaign per business keeps the moderation queue and the £50
-- purchase flow simple; finished campaigns (sent/rejected/failed) don't block.
create unique index if not exists email_campaigns_one_open_idx
  on public.email_campaigns (business_id)
  where status in ('pending_payment', 'pending_approval', 'approved');

create trigger email_campaigns_touch_updated_at
  before update on public.email_campaigns
  for each row execute function public.touch_updated_at();


-- ---------------------------------------------------------------------------
-- 4. Offer photos move from Firebase Storage to Supabase Storage.
--
-- Public-read bucket; authenticated businesses may only write inside their own
-- uid folder (offer-images/<uid>/...), mirroring the old Firebase rules.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('offer-images', 'offer-images', true)
on conflict (id) do update set public = true;

drop policy if exists "offer images public read" on storage.objects;
create policy "offer images public read" on storage.objects
  for select to public using (bucket_id = 'offer-images');

drop policy if exists "offer images owner upload" on storage.objects;
create policy "offer images owner upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'offer-images' and (storage.foldername(name))[1] = (select auth.uid()::text));

drop policy if exists "offer images owner delete" on storage.objects;
create policy "offer images owner delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'offer-images' and (storage.foldername(name))[1] = (select auth.uid()::text));
