-- 0038: CRM - client marketing consent, email credits, campaigns,
-- automations, branding and the abuse controls around them.
--
-- Every business (Bronze, Silver, Gold and the Turkey membership) gets the
-- CRM. Every message is paid for:
--   * EMAIL - the plan's monthly included emails first (Silver 500, Gold
--     2,000, Bronze/Turkey 0 - the numbers live in src/lib/plans.ts and are
--     passed IN, never copied here), then prepaid email credits.
--   * SMS   - prepaid SMS credits only (the plan's monthly SMS allowance stays
--     reserved for appointment reminders, exactly as 0031 decided), one credit
--     per SMS segment.
-- Sending stops at zero: there is no overage and no invoice.
--
-- ALL TABLES HERE ARE SERVER-ONLY (same convention as 0036/0037): RLS on with
-- no policies, every grant to the browser-facing roles revoked. Reads and
-- writes go through /api/crm/** which checks the session and ownership.
-- Consent and unsubscribe state must never be writable from a browser - a
-- business must not be able to "re-subscribe" someone who opted out.
--
-- MONEY-SAFETY RULES that have to hold under concurrency live in functions,
-- each one statement (= one transaction) from the server's point of view:
--   crm_fund             - prices every pending message of a campaign (or one
--                          automation message) and takes allowance + credits
--                          under ONE row lock per business and channel; all or
--                          nothing, never a partial debit.
--   crm_refund_messages  - gives back exactly what a failed / bounced /
--                          skipped message was funded with, once (refunded_at).
--   add_email_credits    - idempotent top-up keyed on the Stripe session id.
--
-- Re-runnable: functions are dropped first, tables use "if not exists",
-- constraints are dropped before they are re-added.

-- ---------------------------------------------------------------------------
-- Per-business CRM settings: branding and the admin pause switch.
-- ---------------------------------------------------------------------------
create table if not exists public.crm_settings (
  business_id    uuid primary key references public.businesses(id) on delete cascade,
  branding       jsonb not null default '{}'::jsonb,
  sending_paused boolean not null default false,
  paused_reason  text,
  paused_at      timestamptz,
  paused_by      text,
  updated_at     timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Marketing consent per client and channel (current state) ...
-- ---------------------------------------------------------------------------
create table if not exists public.crm_consents (
  client_id    uuid not null references public.clients(id) on delete cascade,
  channel      text not null,
  business_id  uuid not null references public.businesses(id) on delete cascade,
  status       text not null,
  source       text not null,
  granted_at   timestamptz,
  withdrawn_at timestamptz,
  updated_at   timestamptz not null default now(),
  primary key (client_id, channel)
);
alter table public.crm_consents drop constraint if exists crm_consents_channel_check;
alter table public.crm_consents add constraint crm_consents_channel_check check (channel in ('email', 'sms'));
alter table public.crm_consents drop constraint if exists crm_consents_status_check;
alter table public.crm_consents add constraint crm_consents_status_check check (status in ('granted', 'withdrawn'));
alter table public.crm_consents drop constraint if exists crm_consents_source_check;
alter table public.crm_consents add constraint crm_consents_source_check
  check (source in ('manual', 'import', 'unsubscribe_link', 'sms_optout', 'complaint', 'bounce', 'admin'));
create index if not exists crm_consents_business_idx on public.crm_consents (business_id, channel, status);

-- ... and the audit trail. Never updated, never deleted with the client: the
-- client_id is nulled, the address kept, because "when did this person opt
-- out, and how" must still be answerable after the row is gone.
create table if not exists public.crm_consent_events (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  client_id   uuid references public.clients(id) on delete set null,
  channel     text not null,
  action      text not null,
  source      text not null,
  address     text,
  actor       text,
  detail      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
alter table public.crm_consent_events drop constraint if exists crm_consent_events_channel_check;
alter table public.crm_consent_events add constraint crm_consent_events_channel_check check (channel in ('email', 'sms'));
alter table public.crm_consent_events drop constraint if exists crm_consent_events_action_check;
alter table public.crm_consent_events add constraint crm_consent_events_action_check
  check (action in ('granted', 'withdrawn', 'unsubscribed', 'suppressed'));
create index if not exists crm_consent_events_client_idx on public.crm_consent_events (client_id, created_at desc);
create index if not exists crm_consent_events_business_idx on public.crm_consent_events (business_id, created_at desc);

-- Addresses that must never be messaged. Keyed on the ADDRESS, not the client
-- row, so deleting and re-importing a client cannot launder an opt-out.
-- business_id NULL = platform-wide (hard bounces), honoured by every business.
create table if not exists public.crm_suppressions (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses(id) on delete cascade,
  channel     text not null,
  address     text not null,
  reason      text not null,
  created_at  timestamptz not null default now()
);
alter table public.crm_suppressions drop constraint if exists crm_suppressions_channel_check;
alter table public.crm_suppressions add constraint crm_suppressions_channel_check check (channel in ('email', 'sms'));
alter table public.crm_suppressions drop constraint if exists crm_suppressions_reason_check;
alter table public.crm_suppressions add constraint crm_suppressions_reason_check
  check (reason in ('unsubscribe', 'sms_optout', 'hard_bounce', 'complaint'));
create unique index if not exists crm_suppressions_unique_idx
  on public.crm_suppressions (coalesce(business_id, '00000000-0000-0000-0000-000000000000'::uuid), channel, address);

-- ---------------------------------------------------------------------------
-- Email credits, mirroring the SMS tables of 0010.
-- allowance_units counts included emails spent (+) or given back (-); the
-- monthly figure is a SUM over the Europe/London month, never a stored
-- counter, so there is no reset job and nothing to drift.
-- ---------------------------------------------------------------------------
create table if not exists public.email_credit_balances (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  balance     integer not null default 0 check (balance >= 0),
  updated_at  timestamptz not null default now()
);
create table if not exists public.email_credit_ledger (
  id                uuid primary key default gen_random_uuid(),
  business_id       uuid not null references public.businesses(id) on delete cascade,
  delta             integer not null,
  allowance_units   integer not null default 0,
  reason            text not null,
  balance_after     integer not null,
  stripe_session_id text,
  ref_id            uuid,
  created_at        timestamptz not null default now()
);
alter table public.email_credit_ledger drop constraint if exists email_credit_ledger_reason_check;
alter table public.email_credit_ledger add constraint email_credit_ledger_reason_check
  check (reason in ('purchase', 'grant', 'adjustment', 'send', 'refund'));
create index if not exists email_ledger_business_idx on public.email_credit_ledger (business_id, created_at desc);
create unique index if not exists email_ledger_session_idx on public.email_credit_ledger (stripe_session_id)
  where stripe_session_id is not null;

-- SMS ledger learns CRM sends (credits only) and a reference column of its own.
alter table public.sms_credit_ledger add column if not exists crm_ref uuid;
alter table public.sms_credit_ledger drop constraint if exists sms_credit_ledger_reason_check;
alter table public.sms_credit_ledger
  add constraint sms_credit_ledger_reason_check
  check (reason in (
    'purchase','grant','reminder','manual_reminder','refund','adjustment',
    'allowance','allowance_refund','marketing','marketing_refund',
    'crm_send','crm_refund'
  ));

-- ---------------------------------------------------------------------------
-- Campaigns and the per-recipient messages they fan out into.
-- ---------------------------------------------------------------------------
create table if not exists public.crm_campaigns (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  channel       text not null,
  name          text not null,
  locale        text not null default 'en',
  segment       jsonb not null default '{}'::jsonb,
  template      text not null default 'classic',
  subject       text,
  body          text not null,
  button_label  text,
  button_url    text,
  image         text not null default 'none',
  status        text not null default 'scheduled',
  scheduled_at  timestamptz not null default now(),
  started_at    timestamptz,
  finished_at   timestamptz,
  cost_units    integer not null default 1,
  error         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table public.crm_campaigns drop constraint if exists crm_campaigns_channel_check;
alter table public.crm_campaigns add constraint crm_campaigns_channel_check check (channel in ('email', 'sms'));
alter table public.crm_campaigns drop constraint if exists crm_campaigns_status_check;
alter table public.crm_campaigns add constraint crm_campaigns_status_check
  check (status in ('scheduled', 'sending', 'sent', 'failed', 'cancelled'));
alter table public.crm_campaigns drop constraint if exists crm_campaigns_lengths_check;
alter table public.crm_campaigns add constraint crm_campaigns_lengths_check
  check (char_length(name) between 1 and 120
     and char_length(body) between 1 and 5000
     and (subject is null or char_length(subject) <= 150)
     and (button_label is null or char_length(button_label) <= 40)
     and (button_url is null or char_length(button_url) <= 500)
     and cost_units between 1 and 10);
create index if not exists crm_campaigns_business_idx on public.crm_campaigns (business_id, created_at desc);
create index if not exists crm_campaigns_due_idx on public.crm_campaigns (scheduled_at) where status in ('scheduled', 'sending');

create table if not exists public.crm_messages (
  id                  uuid primary key default gen_random_uuid(),
  business_id         uuid not null references public.businesses(id) on delete cascade,
  campaign_id         uuid references public.crm_campaigns(id) on delete cascade,
  automation_kind     text,
  idempotency_key     text,
  client_id           uuid references public.clients(id) on delete set null,
  channel             text not null,
  address             text not null,
  status              text not null default 'pending',
  cost_units          integer not null default 1,
  funded_allowance    integer not null default 0,
  funded_credits      integer not null default 0,
  refunded_at         timestamptz,
  provider_message_id text,
  error               text,
  payload             jsonb not null default '{}'::jsonb,
  created_at          timestamptz not null default now(),
  sent_at             timestamptz,
  delivered_at        timestamptz,
  opened_at           timestamptz,
  clicked_at          timestamptz
);
alter table public.crm_messages drop constraint if exists crm_messages_channel_check;
alter table public.crm_messages add constraint crm_messages_channel_check check (channel in ('email', 'sms'));
alter table public.crm_messages drop constraint if exists crm_messages_status_check;
alter table public.crm_messages add constraint crm_messages_status_check
  check (status in ('pending', 'queued', 'sending', 'sent', 'delivered', 'failed', 'bounced', 'complained', 'skipped'));
alter table public.crm_messages drop constraint if exists crm_messages_kind_check;
alter table public.crm_messages add constraint crm_messages_kind_check
  check (automation_kind is null or automation_kind in ('birthday', 'winback', 'review_request'));
alter table public.crm_messages drop constraint if exists crm_messages_origin_check;
alter table public.crm_messages add constraint crm_messages_origin_check
  check ((campaign_id is not null) <> (automation_kind is not null));
-- An automation can never message the same person for the same occasion twice.
create unique index if not exists crm_messages_idempotency_idx on public.crm_messages (business_id, idempotency_key)
  where idempotency_key is not null;
-- One message per address per campaign, whatever the client rows look like.
create unique index if not exists crm_messages_campaign_address_idx on public.crm_messages (campaign_id, address)
  where campaign_id is not null;
create index if not exists crm_messages_campaign_status_idx on public.crm_messages (campaign_id, status);
create index if not exists crm_messages_business_created_idx on public.crm_messages (business_id, created_at desc);
create index if not exists crm_messages_provider_idx on public.crm_messages (provider_message_id) where provider_message_id is not null;

-- ---------------------------------------------------------------------------
-- Automations (set-and-forget) and dashboard notices.
-- ---------------------------------------------------------------------------
create table if not exists public.crm_automations (
  business_id   uuid not null references public.businesses(id) on delete cascade,
  kind          text not null,
  enabled       boolean not null default false,
  channel       text not null default 'email',
  subject       text,
  body          text not null default '',
  button_label  text,
  button_url    text,
  days          integer not null default 60,
  locale        text not null default 'en',
  last_run_at   timestamptz,
  paused_reason text,
  updated_at    timestamptz not null default now(),
  primary key (business_id, kind)
);
alter table public.crm_automations drop constraint if exists crm_automations_kind_check;
alter table public.crm_automations add constraint crm_automations_kind_check check (kind in ('birthday', 'winback', 'review_request'));
alter table public.crm_automations drop constraint if exists crm_automations_channel_check;
alter table public.crm_automations add constraint crm_automations_channel_check check (channel in ('email', 'sms'));
alter table public.crm_automations drop constraint if exists crm_automations_days_check;
alter table public.crm_automations add constraint crm_automations_days_check check (days between 1 and 365);

create table if not exists public.crm_notices (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses(id) on delete cascade,
  kind         text not null,
  channel      text,
  detail       jsonb not null default '{}'::jsonb,
  notice_day   date not null default (now() at time zone 'Europe/London')::date,
  created_at   timestamptz not null default now(),
  dismissed_at timestamptz
);
alter table public.crm_notices drop constraint if exists crm_notices_kind_check;
alter table public.crm_notices add constraint crm_notices_kind_check
  check (kind in ('credits_exhausted', 'campaign_failed', 'sending_paused'));
-- At most one notice of a kind per channel per day - a failing cron must not
-- bury the dashboard.
create unique index if not exists crm_notices_daily_idx
  on public.crm_notices (business_id, kind, coalesce(channel, ''), notice_day);

-- ---------------------------------------------------------------------------
-- Server-only: RLS on, no policies, no grants to browser-facing roles.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
  r text;
begin
  foreach t in array array[
    'crm_settings', 'crm_consents', 'crm_consent_events', 'crm_suppressions',
    'email_credit_balances', 'email_credit_ledger', 'crm_campaigns', 'crm_messages',
    'crm_automations', 'crm_notices'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public', t);
    foreach r in array array['anon', 'anonymous', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on public.%I from %I', t, r);
      end if;
    end loop;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Functions.
-- ---------------------------------------------------------------------------
drop function if exists public.email_allowance_used(uuid) cascade;
drop function if exists public.add_email_credits(uuid, integer, text) cascade;
drop function if exists public.crm_fund(uuid, text, integer, uuid, uuid) cascade;
drop function if exists public.crm_refund_messages(uuid, uuid) cascade;

-- Included emails spent this Europe/London month (sms_allowance_month_start
-- is 0019's London month boundary - one definition of "a month").
create function public.email_allowance_used(p_business uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select greatest(coalesce(sum(allowance_units), 0), 0)::integer
    from public.email_credit_ledger
   where business_id = p_business
     and created_at >= public.sms_allowance_month_start();
$$;

create function public.add_email_credits(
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
    raise exception 'add_email_credits requires a positive quantity';
  end if;
  -- Serialise on the business so a replayed webhook racing the original
  -- cannot slip past the idempotency check.
  perform pg_advisory_xact_lock(hashtext('email_credits:' || p_business::text));
  if p_session_id is not null and exists (
    select 1 from public.email_credit_ledger where stripe_session_id = p_session_id
  ) then
    select balance into v_balance from public.email_credit_balances where business_id = p_business;
    return coalesce(v_balance, 0);
  end if;

  insert into public.email_credit_balances (business_id, balance)
  values (p_business, p_quantity)
  on conflict (business_id) do update
    set balance = public.email_credit_balances.balance + excluded.balance,
        updated_at = now()
  returning balance into v_balance;

  insert into public.email_credit_ledger (business_id, delta, reason, balance_after, stripe_session_id)
  values (p_business, p_quantity, case when p_session_id is null then 'grant' else 'purchase' end, v_balance, p_session_id);
  return v_balance;
end;
$$;

-- Funds every 'pending' message of p_campaign (or the single message
-- p_message): allowance first, then credits, all or nothing.
-- p_allowance = the plan's monthly included units for this channel (0 for
-- SMS). Returns jsonb {ok, allowance, credits, messages, reason}.
create function public.crm_fund(
  p_business  uuid,
  p_channel   text,
  p_allowance integer,
  p_campaign  uuid default null,
  p_message   uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance    integer;
  v_used       integer := 0;
  v_left       integer := 0;
  v_units      integer;
  v_count      integer;
  v_cost       integer;
  v_from_allow integer := 0;
  v_from_credit integer := 0;
  v_allow_msgs integer := 0;
begin
  if p_channel not in ('email', 'sms') then
    raise exception 'crm_fund: unknown channel %', p_channel;
  end if;
  if (p_campaign is null) = (p_message is null) then
    raise exception 'crm_fund needs exactly one of p_campaign / p_message';
  end if;

  if exists (select 1 from public.crm_settings where business_id = p_business and sending_paused) then
    return jsonb_build_object('ok', false, 'reason', 'paused');
  end if;

  -- One lock per business AND channel: the balance row. Created first so a
  -- business that never bought a credit still has something to lock.
  if p_channel = 'email' then
    insert into public.email_credit_balances (business_id, balance) values (p_business, 0)
      on conflict (business_id) do nothing;
    select balance into v_balance from public.email_credit_balances where business_id = p_business for update;
  else
    insert into public.sms_credit_balances (business_id, balance) values (p_business, 0)
      on conflict (business_id) do nothing;
    select balance into v_balance from public.sms_credit_balances where business_id = p_business for update;
  end if;
  v_balance := coalesce(v_balance, 0);

  select count(*)::integer, coalesce(max(cost_units), 1), coalesce(sum(cost_units), 0)::integer
    into v_count, v_cost, v_units
    from public.crm_messages
   where business_id = p_business
     and channel = p_channel
     and status = 'pending'
     and ((p_campaign is not null and campaign_id = p_campaign) or (p_message is not null and id = p_message));

  if v_count = 0 then
    return jsonb_build_object('ok', true, 'allowance', 0, 'credits', 0, 'messages', 0);
  end if;

  if p_channel = 'email' and coalesce(p_allowance, 0) > 0 then
    -- Counted UNDER the lock, so two overlapping sends cannot both see the
    -- same remaining allowance.
    select greatest(coalesce(sum(allowance_units), 0), 0)::integer into v_used
      from public.email_credit_ledger
     where business_id = p_business and created_at >= public.sms_allowance_month_start();
    v_left := greatest(p_allowance - v_used, 0);
  end if;

  -- Allowance is spent in whole messages (email costs 1 unit a message).
  v_allow_msgs := least(v_count, v_left / greatest(v_cost, 1));
  v_from_allow := v_allow_msgs * v_cost;
  v_from_credit := v_units - v_from_allow;

  if v_from_credit > v_balance then
    return jsonb_build_object('ok', false, 'reason', 'insufficient', 'needed', v_from_credit, 'balance', v_balance,
                              'allowanceLeft', v_left, 'units', v_units);
  end if;

  with ordered as (
    select id, cost_units, row_number() over (order by created_at, id) as rn
      from public.crm_messages
     where business_id = p_business and channel = p_channel and status = 'pending'
       and ((p_campaign is not null and campaign_id = p_campaign) or (p_message is not null and id = p_message))
  )
  update public.crm_messages m
     set status = 'queued',
         funded_allowance = case when o.rn <= v_allow_msgs then o.cost_units else 0 end,
         funded_credits   = case when o.rn <= v_allow_msgs then 0 else o.cost_units end
    from ordered o
   where m.id = o.id;

  if p_channel = 'email' then
    if v_from_credit > 0 then
      update public.email_credit_balances set balance = balance - v_from_credit, updated_at = now()
       where business_id = p_business returning balance into v_balance;
    end if;
    insert into public.email_credit_ledger (business_id, delta, allowance_units, reason, balance_after, ref_id)
    values (p_business, -v_from_credit, v_from_allow, 'send', v_balance, coalesce(p_campaign, p_message));
  else
    update public.sms_credit_balances set balance = balance - v_from_credit, updated_at = now()
     where business_id = p_business returning balance into v_balance;
    insert into public.sms_credit_ledger (business_id, delta, reason, balance_after, crm_ref)
    values (p_business, -v_from_credit, 'crm_send', v_balance, coalesce(p_campaign, p_message));
  end if;

  return jsonb_build_object('ok', true, 'allowance', v_from_allow, 'credits', v_from_credit, 'messages', v_count);
end;
$$;

-- Gives back what failed / bounced / skipped messages were funded with,
-- exactly once each (refunded_at is the guard). Credits always come back;
-- included emails come back only inside the month they were taken from,
-- because the allowance does not roll over. Pass p_campaign OR p_message.
create function public.crm_refund_messages(
  p_campaign uuid default null,
  p_message  uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business uuid;
  v_channel  text;
  v_credits  integer := 0;
  v_allow    integer := 0;
  v_balance  integer;
  v_month    timestamptz := public.sms_allowance_month_start();
begin
  if (p_campaign is null) = (p_message is null) then
    raise exception 'crm_refund_messages needs exactly one of p_campaign / p_message';
  end if;

  select business_id, channel into v_business, v_channel
    from public.crm_messages
   where (p_campaign is not null and campaign_id = p_campaign) or (p_message is not null and id = p_message)
   limit 1;
  if v_business is null then
    return jsonb_build_object('credits', 0, 'allowance', 0);
  end if;

  -- Same lock order as crm_fund: the balance row first.
  if v_channel = 'email' then
    insert into public.email_credit_balances (business_id, balance) values (v_business, 0) on conflict (business_id) do nothing;
    perform 1 from public.email_credit_balances where business_id = v_business for update;
  else
    insert into public.sms_credit_balances (business_id, balance) values (v_business, 0) on conflict (business_id) do nothing;
    perform 1 from public.sms_credit_balances where business_id = v_business for update;
  end if;

  with refunded as (
    update public.crm_messages
       set refunded_at = now()
     where refunded_at is null
       and status in ('failed', 'bounced', 'skipped')
       and (funded_credits > 0 or funded_allowance > 0)
       and ((p_campaign is not null and campaign_id = p_campaign) or (p_message is not null and id = p_message))
    returning funded_credits, funded_allowance, created_at
  )
  select coalesce(sum(funded_credits), 0)::integer,
         coalesce(sum(case when created_at >= v_month then funded_allowance else 0 end), 0)::integer
    into v_credits, v_allow
    from refunded;

  if v_credits = 0 and v_allow = 0 then
    return jsonb_build_object('credits', 0, 'allowance', 0);
  end if;

  if v_channel = 'email' then
    update public.email_credit_balances set balance = balance + v_credits, updated_at = now()
     where business_id = v_business returning balance into v_balance;
    insert into public.email_credit_ledger (business_id, delta, allowance_units, reason, balance_after, ref_id)
    values (v_business, v_credits, -v_allow, 'refund', v_balance, coalesce(p_campaign, p_message));
  elsif v_credits > 0 then
    update public.sms_credit_balances set balance = balance + v_credits, updated_at = now()
     where business_id = v_business returning balance into v_balance;
    insert into public.sms_credit_ledger (business_id, delta, reason, balance_after, crm_ref)
    values (v_business, v_credits, 'crm_refund', v_balance, coalesce(p_campaign, p_message));
  end if;

  return jsonb_build_object('credits', v_credits, 'allowance', v_allow);
end;
$$;

-- SECURITY DEFINER functions that take an arbitrary business id: the server
-- (owner role) only. PUBLIC must be named as well as the Data API roles.
do $$
declare
  f text;
  r text;
begin
  foreach f in array array[
    'public.email_allowance_used(uuid)',
    'public.add_email_credits(uuid, integer, text)',
    'public.crm_fund(uuid, text, integer, uuid, uuid)',
    'public.crm_refund_messages(uuid, uuid)'
  ] loop
    execute format('revoke all on function %s from public', f);
    foreach r in array array['anon', 'anonymous', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on function %s from %I', f, r);
      end if;
    end loop;
  end loop;
end $$;

comment on table public.crm_consents is 'Per-business, per-channel marketing consent for a client. Server-only, written by /api/crm/**.';
comment on table public.crm_suppressions is 'Addresses never to be messaged (per business, or platform-wide when business_id is null). Keyed on address so deleting/re-importing a client cannot undo an opt-out.';
comment on function public.crm_fund(uuid, text, integer, uuid, uuid) is
  'Funds pending CRM messages: included emails first (p_allowance from src/lib/plans.ts), then prepaid credits, all or nothing under the balance row lock.';
