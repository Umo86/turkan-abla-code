-- 0050: a readable web address for every business that has none.
--
-- Business sign-up never set businesses.slug, so new businesses were reachable
-- only at /business/<uuid>. From this branch on, onboarding gives a slug when
-- the business row is first created (src/lib/slugServer.ts). This one-off
-- backfill covers the rows made before that.
--
-- Safe on production data, and safe to run more than once:
--   * only rows with slug IS NULL are touched - an existing slug is never
--     changed (shared links and printed QR codes keep working);
--   * the listing status, trust state and everything else are left alone;
--   * a candidate that is already a slug, a retired alias
--     (extra.slugAliases) or a reserved route name gets "-2", "-3"... ;
--   * a business whose name gives nothing usable keeps its id link.
-- No column is added, so code and migration can be deployed in either order
-- relative to each other and to 0040-0042.
--
-- The slug rule is the same as src/lib/slug.ts: Turkish dotless i -> i,
-- accents removed, anything not a-z/0-9 becomes "-", trimmed, at most 60.

do $$
declare
  reserved constant text[] := array[
    'about','admin','api','blog','book','business','careers','checkout',
    'contact','customer','dashboard','discover','embed','features',
    'gift-cards','help','how-it-works','icons','login','offers','pricing',
    'privacy','professionals','reschedule','salons','services','signin',
    'signup','sitemap','staff','status','terms','start','gs','o'];
  r record;
  base text;
  candidate text;
  attempt integer;
begin
  for r in
    select id, business_name
      from public.businesses
     where slug is null
       and coalesce(trim(business_name), '') <> ''
     order by created_at, id
  loop
    base := lower(replace(replace(r.business_name, 'ı', 'i'), 'İ', 'i'));
    base := translate(base,
      'çğöşüâîûéèêëáàäãåíìïóòõúùñ',
      'cgosuaiueeeeaaaaaiiiooouun');
    base := regexp_replace(base, '[^a-z0-9]+', '-', 'g');
    base := regexp_replace(base, '^-+|-+$', '', 'g');
    base := regexp_replace(left(base, 60), '-+$', '');
    if base = '' or base = 'business' then
      continue;
    end if;

    candidate := base;
    attempt := 2;
    while attempt <= 30 and (
      candidate = any(reserved)
      or exists (select 1 from public.businesses b where b.slug = candidate)
      or exists (select 1 from public.businesses b where b.extra -> 'slugAliases' ? candidate)
    ) loop
      candidate := base || '-' || attempt;
      attempt := attempt + 1;
    end loop;
    if attempt > 30 then
      continue;
    end if;

    update public.businesses set slug = candidate where id = r.id and slug is null;
  end loop;
end $$;
