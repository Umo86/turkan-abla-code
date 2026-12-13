-- 0036: Server-only store for third-party integration tokens.
--
-- First user: the Instagram feed on the homepage ("Socialise with us"). A
-- long-lived Instagram token lasts 60 days and must be refreshed, and an env
-- var cannot be rewritten by the app, so the current token lives here. The
-- admin panel (/gs -> Instagram) writes it, the daily cron
-- /api/cron/instagram-token refreshes it, and the homepage reads it, all
-- through the server's owner connection. RLS is on with NO policies and every
-- grant to the browser-facing roles is revoked, so the token can never be read
-- through the Data API.

create table if not exists public.integration_tokens (
  provider text primary key,
  token text not null,
  expires_at timestamptz,
  account_username text,
  updated_at timestamptz not null default now(),
  updated_by text
);

alter table public.integration_tokens drop constraint if exists integration_tokens_provider_check;
alter table public.integration_tokens
  add constraint integration_tokens_provider_check check (provider in ('instagram'));

alter table public.integration_tokens enable row level security;

-- PUBLIC plus the Data API roles. Roles that do not exist in this environment
-- (Supabase has anon, Neon has anonymous) are skipped rather than failing.
revoke all on public.integration_tokens from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'anonymous', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.integration_tokens from %I', r);
    end if;
  end loop;
end $$;

comment on table public.integration_tokens is
  'Server-only OAuth/API tokens for integrations (Instagram feed). Never exposed to the browser.';
