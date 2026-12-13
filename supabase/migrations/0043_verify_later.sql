-- 0043: "Verify later" for CUSTOMER accounts.
--
-- A new customer is signed in straight after the one-screen registration and
-- confirms her email afterwards. Until she does, the server lets her browse,
-- complete onboarding, edit her profile and post a job, but not pay, book,
-- review, buy gift cards, receive a business's contact details and so on
-- (src/lib/verifyLater.ts holds the full capability table).
--
-- public.account_verification
--   One row per customer account created through the verify-later flow. A row
--   with verified_at IS NULL is what makes a customer "unverified" for the
--   whole app (legacy customers, businesses and staff have no row and are
--   unchanged). Server-only: RLS on, no policies, every browser grant revoked.
--
--   creator_device_hash  SHA-256 of a random token kept in the registering
--                        browser's httpOnly cookie. When the email is proved
--                        from THAT browser her unverified data is kept; when it
--                        is proved anywhere else (the real owner of the inbox
--                        signing in with an emailed code) it is deleted.
--   pending_since        set when the email was found verified and every
--                        session that existed before the verification has been
--                        ended; the next request (necessarily from a session
--                        created by proving the inbox) finishes the change.
--   sessions_not_before  tokens issued before this instant are refused, so a
--                        session that existed before the verification cannot
--                        keep using a token it already holds.
--
-- job_posts.poster_unverified / job_posts.held
--   A job posted by an unverified customer is created with both set (by the
--   trigger below, so no code path can forget it). held = true keeps it out of
--   every business feed and refuses bids on it; it is released when she
--   confirms her email. In the "show_marked" mode the server clears held right
--   after the insert and businesses see a small "email not yet confirmed" mark.

create table if not exists public.account_verification (
  user_id              uuid primary key,
  email                text not null,
  created_at           timestamptz not null default now(),
  creator_device_hash  text,
  verified_at          timestamptz,
  verified_via         text,
  pending_since        timestamptz,
  sessions_not_before  timestamptz,
  email_changes        integer not null default 0,
  reminder1_sent_at    timestamptz,
  reminder2_sent_at    timestamptz,
  constraint account_verification_via_check
    check (verified_via is null or verified_via in ('same_device', 'other_device', 'verified_at_signup'))
);

create index if not exists account_verification_unverified_idx
  on public.account_verification (created_at)
  where verified_at is null;

alter table public.account_verification enable row level security;
revoke all on public.account_verification from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'anonymous', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.account_verification from %I', r);
    end if;
  end loop;
end $$;

comment on table public.account_verification is
  'Verify-later state for customer accounts. Server-only. verified_at IS NULL = unverified customer.';

-- ---------------------------------------------------------------------------
-- Jobs from unverified customers
-- ---------------------------------------------------------------------------
alter table public.job_posts add column if not exists poster_unverified boolean not null default false;
alter table public.job_posts add column if not exists held boolean not null default false;

create or replace function public.job_posts_unverified_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1 from public.account_verification v
     where v.user_id = new.customer_id and v.verified_at is null
  ) then
    new.poster_unverified := true;
    -- Safe default: held. The app may clear it afterwards in "show_marked" mode.
    new.held := true;
  else
    new.poster_unverified := false;
    new.held := false;
  end if;
  return new;
end;
$$;

drop trigger if exists job_posts_unverified_guard on public.job_posts;
create trigger job_posts_unverified_guard
  before insert on public.job_posts
  for each row execute function public.job_posts_unverified_guard();

-- No bid can be placed on a held job, whatever the route does.
create or replace function public.job_bids_not_on_held_job()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.job_posts j where j.id = new.job_id and j.held) then
    raise exception 'job_not_open';
  end if;
  return new;
end;
$$;

drop trigger if exists job_bids_not_on_held_job on public.job_bids;
create trigger job_bids_not_on_held_job
  before insert or update on public.job_bids
  for each row execute function public.job_bids_not_on_held_job();

create index if not exists job_posts_held_customer_idx on public.job_posts (customer_id) where held or poster_unverified;

-- Releases a customer's jobs once her email is confirmed: no longer held, no
-- longer marked. Returns how many jobs changed.
create or replace function public.release_verified_customer_jobs(p_customer uuid)
returns integer
language sql
security definer
set search_path = public
as $$
  with changed as (
    update public.job_posts
       set held = false, poster_unverified = false, updated_at = now()
     where customer_id = p_customer and (held or poster_unverified)
    returning 1
  )
  select count(*)::integer from changed;
$$;

revoke all on function public.job_posts_unverified_guard() from public;
revoke all on function public.job_bids_not_on_held_job() from public;
revoke all on function public.release_verified_customer_jobs(uuid) from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'anonymous', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on function public.release_verified_customer_jobs(uuid) from %I', r);
    end if;
  end loop;
end $$;
