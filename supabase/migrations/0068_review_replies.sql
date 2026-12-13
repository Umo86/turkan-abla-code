-- 0068: a business replies to its reviews (finding E10, r57).
--
-- One reply per review, written by the business the review is about. The
-- reply lives on the review row itself (a review has at most one reply, and it
-- goes when the review goes - a customer erasing their account cascades both):
--
--   reply_text  the reply, plain text, 1-1000 characters (NULL = no reply)
--   reply_at    epoch millis of the last save (same unit as created_at)
--   reply_by    the account that saved it (the business owner); set NULL if
--               that profile is ever removed
--
-- WHO MAY WRITE
--   Every write goes through PUT/DELETE /api/business/reviews with the service
--   role, after the server checks the caller is the business owner and owns the
--   review, validates the text and applies a rate limit. Direct client writes
--   on public.reviews stay revoked (0027) and are re-asserted below. The RLS
--   policy "reviews business reply" additionally pins that, should an update
--   grant ever be given, only the business that owns the review could touch it
--   (is_business_owner(business_id)) - never another business, never a
--   customer.
--
-- WHO MAY READ
--   Exactly the existing review visibility rules: the reviewed business reads
--   its own rows ("reviews business read", 0030); the public reads the
--   reviews_public view (0030/0062), which now also carries reply_text and
--   reply_at - never reply_by. GET /api/reviews still publishes only the
--   reviews of a public business page.
--
-- Additive and idempotent: ADD COLUMN IF NOT EXISTS, constraints dropped and
-- re-added in one ALTER, policy dropped and re-created, view replaced with the
-- 0062 columns unchanged and the new ones appended at the END (so
-- `create or replace view` is allowed and keeps the grants), grants
-- re-asserted only for roles that exist. No existing row is changed: every
-- new column starts NULL, which satisfies both constraints.
--
-- Order: needs 0001 (reviews, is_business_owner), 0027, 0030 and 0062.

do $$
begin
  if to_regclass('public.reviews') is null then
    raise exception '0068: public.reviews is missing - run 0001 first';
  end if;
  if to_regprocedure('public.is_business_owner(uuid)') is null then
    raise exception '0068: public.is_business_owner(uuid) is missing - run 0001 first';
  end if;
end $$;


-- ---------------------------------------------------------------------------
-- 1. The reply columns
-- ---------------------------------------------------------------------------
alter table public.reviews add column if not exists reply_text text;
alter table public.reviews add column if not exists reply_at bigint;
alter table public.reviews add column if not exists reply_by uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'reviews_reply_by_fkey' and conrelid = 'public.reviews'::regclass
  ) then
    alter table public.reviews
      add constraint reviews_reply_by_fkey foreign key (reply_by)
      references public.profiles(id) on delete set null;
  end if;
end $$;

-- Length counted in characters (char_length), the same as the app
-- (REVIEW_REPLY_MAX in src/lib/reviewReplies.ts). Blank is not a reply: a
-- removed reply is NULL. Text and time are set and cleared together.
alter table public.reviews
  drop constraint if exists reviews_reply_text_length_check,
  drop constraint if exists reviews_reply_pair_check,
  add constraint reviews_reply_text_length_check
    check (reply_text is null or char_length(btrim(reply_text)) between 1 and 1000),
  add constraint reviews_reply_pair_check
    check ((reply_text is null) = (reply_at is null));

comment on column public.reviews.reply_text is
  'The reviewed business''s public reply, plain text, 1-1000 characters. NULL = no reply. '
  'Written only by /api/business/reviews (service role) for the owning business.';
comment on column public.reviews.reply_at is
  'Epoch millis when reply_text was last saved. NULL exactly when reply_text is NULL.';
comment on column public.reviews.reply_by is
  'The account that saved the reply (the business owner). Never published.';


-- ---------------------------------------------------------------------------
-- 2. RLS: only the business that owns the review may change it
-- ---------------------------------------------------------------------------
alter table public.reviews enable row level security;

drop policy if exists "reviews business reply" on public.reviews;
create policy "reviews business reply" on public.reviews
  for update to authenticated
  using (public.is_business_owner(business_id))
  with check (public.is_business_owner(business_id));

-- Client writes stay with the server route (0027): re-asserted for every
-- client role that exists. The service role is unaffected.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke insert, update, delete on public.reviews from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke insert, update, delete on public.reviews from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anonymous') then
    execute 'revoke insert, update, delete on public.reviews from anonymous';
  end if;
end
$$;


-- ---------------------------------------------------------------------------
-- 3. The public view: the 0062 columns, then the reply (never reply_by)
-- ---------------------------------------------------------------------------
create or replace view public.reviews_public as
  select
    r.id,
    r.business_id,
    r.business_name,
    case
      when n.parts is null or coalesce(array_length(n.parts, 1), 0) = 0 then r.customer_name
      when array_length(n.parts, 1) = 1 then left(n.parts[1], 40)
      else left(n.parts[1], 40) || ' ' ||
        case left(n.parts[array_length(n.parts, 1)], 1)
          when 'i' then 'İ'
          when 'ı' then 'I'
          else upper(left(n.parts[array_length(n.parts, 1)], 1))
        end || '.'
    end::text as customer_name,
    r.rating,
    r.comment,
    r.created_at,
    r.reply_text,
    r.reply_at
  from public.reviews r
  cross join lateral (
    select case
      when btrim(coalesce(r.customer_name, '')) = '' then null
      else regexp_split_to_array(btrim(r.customer_name), '\s+')
    end as parts
  ) n;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant select on public.reviews_public to anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anonymous') then
    execute 'grant select on public.reviews_public to anonymous';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant select on public.reviews_public to authenticated';
  end if;
end
$$;

comment on view public.reviews_public is
  'Publicly readable review fields. Anonymous and customer clients must use this, '
  'never public.reviews - RLS cannot filter columns, so the base table would '
  'expose customer_id (account ids) to anyone. customer_name is shortened to '
  'first name + last initial (0062), matching src/lib/reviewerName.ts. '
  'reply_text/reply_at: the business''s public reply (0068); reply_by is not published.';
