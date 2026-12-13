-- 0042: "Post a job" drafts - never lose what a visitor typed.
--
-- A visitor can fill in the whole job form before she has, or is signed in
-- to, an account. What she typed (and any photos) is kept in a draft row; once
-- she is signed in the draft becomes exactly ONE job.
--
-- Additive and re-runnable: one new table and two new functions. Nothing that
-- exists is changed, and nothing reads the table until the new routes are
-- deployed.
--
--   job_drafts           - one row per draft. Reachable only through the
--                          server routes (/api/jobs/draft/**), which find it
--                          from the SHA-256 of the random token held in the
--                          visitor's httpOnly cookie. The token itself is
--                          never stored. RLS is enabled with NO policies and
--                          every browser-facing grant is revoked, like
--                          job_posts.
--   count_job_draft_upload - caps the photos one draft may upload.
--   post_job_from_draft  - creates the job and marks the draft as posted in
--                          ONE transaction, with the draft row locked. A
--                          second call for the same draft (double tap, second
--                          tab, retry after a lost response) returns the job
--                          that already exists instead of creating another.
--
-- Abandoned drafts are deleted, with their photos, by the daily
-- expire-pending cron once expires_at has passed (7 days after the last save).

create table if not exists public.job_drafts (
  id            uuid primary key default gen_random_uuid(),
  -- sha256 of the cookie token; the draft cannot be found without the token.
  token_hash    text not null,
  -- The form exactly as typed (sanitised to bounded strings, not validated).
  payload       jsonb not null default '{}'::jsonb,
  -- Photos uploaded against this draft, ever. Caps anonymous uploads.
  uploads_count integer not null default 0,
  -- Set, once, when the draft became a job. The idempotency record.
  job_id        uuid references public.job_posts(id) on delete set null,
  posted_by     uuid references public.profiles(id) on delete cascade,
  posted_at     timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  expires_at    timestamptz not null
);

create unique index if not exists job_drafts_token_hash_key on public.job_drafts (token_hash);
create index if not exists job_drafts_expires_idx on public.job_drafts (expires_at);

alter table public.job_drafts drop constraint if exists job_drafts_token_hash_check;
alter table public.job_drafts add constraint job_drafts_token_hash_check
  check (token_hash ~ '^[a-f0-9]{64}$');
alter table public.job_drafts drop constraint if exists job_drafts_payload_check;
alter table public.job_drafts add constraint job_drafts_payload_check
  check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) < 16384);
alter table public.job_drafts drop constraint if exists job_drafts_uploads_check;
alter table public.job_drafts add constraint job_drafts_uploads_check
  check (uploads_count between 0 and 1000);

alter table public.job_drafts enable row level security;

revoke all on public.job_drafts from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'anonymous', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.job_drafts from %I', r);
    end if;
  end loop;
end $$;

comment on table public.job_drafts is
  'Unposted "Post a job" forms, found only via the hash of an httpOnly cookie token. Server-only; removed 7 days after the last save.';

-- ---------------------------------------------------------------------------
-- post_job_from_draft - one draft, one job.
--
-- p_job is built by the server from the draft AFTER validateJobInput has
-- accepted it (the same validation as a normal post); this function only makes
-- the write atomic and idempotent. The draft row is locked first, so two
-- requests for the same draft cannot both insert.
--
--   draft_not_found   - no such draft, or it was posted by a different account
--                       (never returns somebody else's job)
-- ---------------------------------------------------------------------------
create or replace function public.post_job_from_draft(
  p_draft    uuid,
  p_customer uuid,
  p_job      jsonb
)
returns public.job_posts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_draft public.job_drafts;
  v_job   public.job_posts;
begin
  select * into v_draft from public.job_drafts where id = p_draft for update;
  if not found then
    raise exception 'draft_not_found';
  end if;

  -- Already posted: hand back the SAME job, to the same customer only.
  if v_draft.posted_at is not null then
    if v_draft.posted_by is distinct from p_customer or v_draft.job_id is null then
      raise exception 'draft_not_found';
    end if;
    select * into v_job from public.job_posts where id = v_draft.job_id and customer_id = p_customer;
    if not found then
      raise exception 'draft_not_found';
    end if;
    return v_job;
  end if;

  insert into public.job_posts (
    customer_id, category, description, country, city, area, location_type,
    wanted_date, time_of_day, flexible, currency, budget_min_minor,
    budget_max_minor, photos, expires_at
  ) values (
    p_customer,
    p_job->>'category',
    p_job->>'description',
    p_job->>'country',
    p_job->>'city',
    nullif(p_job->>'area', ''),
    coalesce(p_job->>'location_type', 'salon'),
    nullif(p_job->>'wanted_date', '')::date,
    coalesce(p_job->>'time_of_day', 'any'),
    coalesce((p_job->>'flexible')::boolean, false),
    p_job->>'currency',
    nullif(p_job->>'budget_min_minor', '')::integer,
    nullif(p_job->>'budget_max_minor', '')::integer,
    coalesce(p_job->'photos', '[]'::jsonb),
    (p_job->>'expires_at')::timestamptz
  )
  returning * into v_job;

  -- The job now holds the details; the draft keeps only the link to it.
  update public.job_drafts
     set job_id = v_job.id,
         posted_by = p_customer,
         posted_at = now(),
         payload = '{}'::jsonb,
         updated_at = now()
   where id = p_draft;

  return v_job;
end;
$$;

-- ---------------------------------------------------------------------------
-- count_job_draft_upload - one more photo for this draft, if it is under its
-- cap. A single UPDATE, so simultaneous uploads cannot each read the same
-- count and slip past it. Returns false (and counts nothing) at the cap, for a
-- draft that has already been posted, or for an unknown draft.
-- ---------------------------------------------------------------------------
create or replace function public.count_job_draft_upload(p_draft uuid, p_max integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.job_drafts
     set uploads_count = uploads_count + 1
   where id = p_draft and job_id is null and uploads_count < p_max
  returning uploads_count into v_count;
  return found;
end;
$$;

revoke all on function public.count_job_draft_upload(uuid, integer) from public;
revoke all on function public.post_job_from_draft(uuid, uuid, jsonb) from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'anonymous', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on function public.post_job_from_draft(uuid, uuid, jsonb) from %I', r);
      execute format('revoke all on function public.count_job_draft_upload(uuid, integer) from %I', r);
    end if;
  end loop;
end $$;
