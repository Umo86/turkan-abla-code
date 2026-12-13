-- 0062: the public reviews view publishes first name + last initial only.
--
-- New reviews are stored as "Çağla Ö." (src/lib/reviewerName.ts,
-- publicReviewerName), but rows written before that still hold the full
-- display name, and public.reviews_public handed it to anyone: the view is
-- selectable by the anonymous Data API role. The app no longer reads the view
-- from the browser (GET /api/reviews shortens every name on the server), but
-- the view itself stays open to direct anonymous queries, so it is shortened
-- here too, with the same rule:
--   one word           -> that word (max 40 characters)
--   two or more words  -> first word + " " + capital initial of the last + "."
--   Turkish i/ı        -> İ / I (by hand, independent of the collation)
-- An already-short name ("Çağla Ö.") comes out unchanged.
--
-- VIEW ONLY: no row in public.reviews is changed. Same columns, names, types
-- and order as 0030, so `create or replace view` keeps the existing grants;
-- they are re-stated (only for roles that exist) so the file is safe to
-- re-run. Idempotent.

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
    r.created_at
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
  'first name + last initial (0062), matching src/lib/reviewerName.ts.';
