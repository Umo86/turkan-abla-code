-- 0032: Founding-partner leads.
--
-- The public /partners page (linked from Instagram DMs) collects interest from
-- beauty and wellness businesses before launch: business name, contact name,
-- email, WhatsApp number and what they do. `ref` carries the Instagram handle
-- from the DM link (?ref=handle) so each lead can be matched to the DM that
-- produced it. Written only by the server (/api/partner-leads); RLS is on with
-- no policies, so the browser can never read or write it directly.

create table if not exists public.partner_leads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  business_name text not null,
  contact_name text not null,
  email text not null,
  phone text not null,
  category text,
  ref text,
  source text,
  locale text,
  marketing_consent boolean not null default false,
  status text not null default 'new',
  notes text
);

alter table public.partner_leads drop constraint if exists partner_leads_status_check;
alter table public.partner_leads
  add constraint partner_leads_status_check check (status in ('new', 'contacted', 'onboarding', 'live', 'not_interested'));

create unique index if not exists partner_leads_email_key on public.partner_leads (lower(email));
create index if not exists partner_leads_created_at_idx on public.partner_leads (created_at desc);

alter table public.partner_leads enable row level security;

comment on table public.partner_leads is
  'Founding-partner sign-ups from /partners (pre-launch lead capture). Server-only.';
