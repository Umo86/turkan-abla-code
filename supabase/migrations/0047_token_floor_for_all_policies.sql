-- 0047: the session floor (public.token_fresh(), 0044) for the ten tables
-- whose owner/author policy in the migration files is FOR ALL.
--
-- Why: 0044 and 0046 floor these reads by ALTERing a separate SELECT policy
-- ("products owner read", ..., "reviews author read"). For nine tables those
-- SELECT policies exist on the TEST branch but no migration file creates
-- them: the files create one FOR ALL policy per table instead ("products
-- owner all", ..., "reviews author write"). On a database built from the
-- files, 0044/0046 therefore skipped all nine with only a NOTICE, and the FOR
-- ALL policy kept granting reads with no floor - a token minted before the
-- account's floor could still read those rows through the Data API.
--
-- The tenth, businesses: 0001 creates BOTH "businesses owner read" (SELECT,
-- floored by 0046) and "businesses owner write" (FOR ALL, same owner_id
-- expression). PostgreSQL ORs permissive policies, so the FOR ALL one still
-- granted the owner reads of the row without the floor. It is split the same
-- way. This changes no write and no public read:
--   * writes: the INSERT/UPDATE/DELETE policies keep the FOR ALL expressions
--     verbatim, and table grants decide the rest (0024 leaves authenticated
--     only UPDATE (logo); service-role server routes bypass RLS);
--   * public reads never use this policy: 0008 dropped "businesses public
--     read published", revoked anon SELECT on the table, and public listings
--     go through the businesses_public view, which runs as its owner (the
--     table owner, RLS not forced) and so is not filtered by these policies.
--
-- What, per table (whichever shape it finds):
--   FOR ALL policy present
--       -> split it exactly as 0046 split "clients owner all":
--          SELECT  : <original USING> AND (select public.token_fresh())
--                    (created, or - if a read policy of that name already
--                    exists - given the floor when it lacks it)
--          INSERT  : WITH CHECK <original WITH CHECK>
--          UPDATE  : USING <original USING> WITH CHECK <original WITH CHECK>
--          DELETE  : USING <original USING>
--          (same roles, same PERMISSIVE/RESTRICTIVE; WITH CHECK falls back
--          to USING when the original had none, which is what PostgreSQL
--          applied), then the FOR ALL policy is dropped. If any of the three
--          write policy names is already taken, the table is left untouched
--          and reported, so no write rule is ever widened or narrowed.
--   only the read policy present
--       -> has the floor: nothing; lacks it: the floor is AND-ed in.
--   neither -> reported, nothing changed.
-- Expressions are read from pg_policies, not retyped, so writes keep exactly
-- the rule the database had. Note (same as 0046): PostgreSQL also applies
-- SELECT policies to the rows an UPDATE/DELETE reads, so a STALE token's
-- UPDATE/DELETE finds no rows; a fresh token's writes are unchanged.
--
-- Ends with a NOTICE listing every SELECT/ALL policy for signed-in users that
-- scopes rows to an account (auth.uid(), auth.jwt(), is_business_owner) and
-- still lacks token_fresh() - anywhere in public, not only these ten tables.
--
-- Idempotent: a second run finds the split shape and changes nothing.
--
-- Order: 0043 -> 0044 -> 0046 -> 0047 (0047 needs token_fresh() from 0044;
-- without it, it stops with an error before changing anything).
--
-- BEFORE running it on the live database, list what is there (READ-ONLY):
--
--   select tablename, policyname, cmd, permissive, roles, qual, with_check,
--          coalesce(qual, '') ~ 'token_fresh' as has_floor
--     from pg_policies
--    where schemaname = 'public'
--      and tablename in ('products', 'promotions', 'services', 'shipping_settings',
--                        'staff_invites', 'staff_time_off', 'vouchers', 'waitlist', 'reviews',
--                        'businesses')
--    order by tablename, policyname;

do $$
begin
  if to_regprocedure('public.token_fresh()') is null then
    raise exception '0047: public.token_fresh() is missing - run 0043 and 0044 first';
  end if;
end $$;

do $$
declare
  t record;
  a record;
  r record;
  roles_sql text;
  check_expr text;
  taken text;
begin
  for t in
    select * from (values
      ('products',          'products owner all',          'products owner read',          'products owner'),
      ('promotions',        'promotions owner all',        'promotions owner read',        'promotions owner'),
      ('services',          'services owner all',          'services owner read',          'services owner'),
      ('shipping_settings', 'shipping owner all',          'shipping owner read',          'shipping owner'),
      ('staff_invites',     'staff_invites business all',  'staff_invites business read',  'staff_invites business'),
      ('staff_time_off',    'staff_time_off business all', 'staff_time_off business read', 'staff_time_off business'),
      ('vouchers',          'vouchers business all',       'vouchers business read',       'vouchers business'),
      ('waitlist',          'waitlist business all',       'waitlist business read',       'waitlist business'),
      ('reviews',           'reviews author write',        'reviews author read',          'reviews author'),
      ('businesses',        'businesses owner write',      'businesses owner read',        'businesses owner')
    ) as v(tbl, all_pol, read_pol, base)
  loop
    if to_regclass(format('public.%I', t.tbl)) is null then
      raise notice '0047: table % not found, skipped', t.tbl;
      continue;
    end if;

    select * into a from pg_policies
     where schemaname = 'public' and tablename = t.tbl and policyname = t.all_pol and cmd = 'ALL';
    if found then
      if a.qual is null then
        raise notice '0047: % on % has no USING expression - left untouched, check it by hand', t.all_pol, t.tbl;
        continue;
      end if;
      select string_agg(case when x = 'public' then 'public' else quote_ident(x) end, ', ')
        into roles_sql from unnest(a.roles) x;
      select string_agg(policyname, ', ') into taken from pg_policies
       where schemaname = 'public' and tablename = t.tbl
         and policyname in (t.base || ' insert', t.base || ' update', t.base || ' delete');
      if taken is not null then
        raise notice '0047: % on % not split: write policy name(s) already taken (%) - check by hand', t.all_pol, t.tbl, taken;
        continue;
      end if;
      check_expr := coalesce(a.with_check, a.qual);

      select * into r from pg_policies
       where schemaname = 'public' and tablename = t.tbl and policyname = t.read_pol;
      if not found then
        execute format('create policy %I on public.%I as %s for select to %s using ((%s) and (select public.token_fresh()))',
                       t.read_pol, t.tbl, lower(a.permissive), roles_sql, a.qual);
      elsif r.cmd <> 'SELECT' then
        raise notice '0047: % on % exists but is not FOR SELECT - % left untouched, check by hand', t.read_pol, t.tbl, t.all_pol;
        continue;
      elsif coalesce(r.qual, '') !~ 'token_fresh' then
        execute format('alter policy %I on public.%I using ((%s) and (select public.token_fresh()))', t.read_pol, t.tbl, r.qual);
      end if;

      execute format('create policy %I on public.%I as %s for insert to %s with check (%s)',
                     t.base || ' insert', t.tbl, lower(a.permissive), roles_sql, check_expr);
      execute format('create policy %I on public.%I as %s for update to %s using (%s) with check (%s)',
                     t.base || ' update', t.tbl, lower(a.permissive), roles_sql, a.qual, check_expr);
      execute format('create policy %I on public.%I as %s for delete to %s using (%s)',
                     t.base || ' delete', t.tbl, lower(a.permissive), roles_sql, a.qual);
      execute format('drop policy %I on public.%I', t.all_pol, t.tbl);
      raise notice '0047: split % on % (read floored, writes unchanged)', t.all_pol, t.tbl;
      continue;
    end if;

    select * into r from pg_policies
     where schemaname = 'public' and tablename = t.tbl and policyname = t.read_pol and cmd = 'SELECT';
    if found then
      if coalesce(r.qual, '') !~ 'token_fresh' then
        execute format('alter policy %I on public.%I using ((%s) and (select public.token_fresh()))', t.read_pol, t.tbl, r.qual);
        raise notice '0047: floor added to % on %', t.read_pol, t.tbl;
      end if;
    else
      raise notice '0047: neither % nor % found on % - nothing to floor', t.all_pol, t.read_pol, t.tbl;
    end if;
  end loop;
end $$;

-- The gap report: every account-scoped read for signed-in users still
-- without the floor.
do $$
declare
  gaps text;
begin
  select string_agg(format('%s.%s (%s)', tablename, policyname, cmd), '; ' order by tablename, policyname)
    into gaps
    from pg_policies
   where schemaname = 'public'
     and cmd in ('SELECT', 'ALL')
     and roles && array['authenticated', 'public']::name[]
     and coalesce(qual, '') ~ '(auth\.uid\(\)|auth\.jwt\(\)|is_business_owner\()'
     and coalesce(qual, '') !~ 'token_fresh';
  if gaps is null then
    raise notice '0047: every account-scoped SELECT/ALL policy for signed-in users has token_fresh()';
  else
    raise notice '0047: GAP - account-scoped SELECT/ALL policies for signed-in users WITHOUT token_fresh(): %', gaps;
  end if;
end $$;
