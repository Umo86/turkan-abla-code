-- 0046: the session floor (public.token_fresh(), migration 0044) for BUSINESS
-- and STAFF reads through the Neon Data API.
--
-- Why: a business account's first profile is now created only after its
-- email is proved, and at that moment every other session is ended and
-- account_verification.sessions_not_before is set (bindProvingSession in
-- src/lib/verifyLaterServer.ts). A JWT minted before that moment - e.g. by
-- someone who started the sign-up with her address - must not read the new
-- business's rows (clients, bookings, payouts...) until it expires.
--
-- What: every business-owner SELECT policy (is_business_owner(...) or
-- owner_id = auth.uid()) and the staff SELECT policy (staff_time_off own read)
-- becomes "<the same expression> AND (select public.token_fresh())".
-- token_fresh() is TRUE when the account has no account_verification row or
-- no floor, so every existing business, staff and admin account reads exactly
-- what it read before; only a token issued before a recorded floor is refused.
--
-- Write policies keep their exact expressions. The one policy that covered
-- reads AND writes ("clients owner all", FOR ALL) is split into a SELECT
-- policy (with the floor) and INSERT / UPDATE / DELETE policies with the
-- original expression unchanged. Note: PostgreSQL also applies SELECT
-- policies to the existing rows an UPDATE/DELETE has to read (WHERE,
-- RETURNING), so a stale token's UPDATE/DELETE finds no client rows - the
-- same as it could not read them.
--
-- Idempotent: safe to run again (ALTER POLICY sets the whole expression;
-- the clients split drops and recreates by name).

do $$
declare
  p record;
begin
  for p in
    select * from (values
      ('booking_payments',              'booking_payments business read',  'is_business_owner(business_id)'),
      ('bookings',                      'bookings business read',          'is_business_owner(business_id)'),
      ('business_seats',                'business_seats owner read',       'is_business_owner(business_id)'),
      ('customer_vendor_relationships', 'cvr business read',               'is_business_owner(business_id)'),
      ('email_campaigns',               'email_campaigns owner read',      'is_business_owner(business_id)'),
      ('gift_cards',                    'gift_cards owner business read',  'is_business_owner(business_id)'),
      ('loyalty_accounts',              'loyalty business read',           'is_business_owner(business_id)'),
      ('offer_boosts',                  'offer_boosts owner read',         'is_business_owner(business_id)'),
      ('orders',                        'orders business read',            'is_business_owner(business_id)'),
      ('payout_requests',               'payout_requests owner read',      'is_business_owner(business_id)'),
      ('placement_slots',               'placement_slots owner read',      'is_business_owner(business_id)'),
      ('products',                      'products owner read',             'is_business_owner(business_id)'),
      ('promotion_redemptions',         'promo redemptions owner read',    'is_business_owner(business_id)'),
      ('promotions',                    'promotions owner read',           'is_business_owner(business_id)'),
      ('reviews',                       'reviews business read',           'is_business_owner(business_id)'),
      ('services',                      'services owner read',             'is_business_owner(business_id)'),
      ('shipping_settings',             'shipping owner read',             'is_business_owner(business_id)'),
      ('sms_credit_balances',           'sms balance owner read',          'is_business_owner(business_id)'),
      ('sms_credit_ledger',             'sms ledger owner read',           'is_business_owner(business_id)'),
      ('special_offers',                'special_offers owner read',       'is_business_owner(business_id)'),
      ('staff_invites',                 'staff_invites business read',     'is_business_owner(business_id)'),
      ('staff_time_off',                'staff_time_off business read',    'is_business_owner(business_id)'),
      ('subscription_invoices',         'subscription_invoices owner read','is_business_owner(business_id)'),
      ('vendor_subscriptions',          'vendor_subscriptions owner read', 'is_business_owner(business_id)'),
      ('vouchers',                      'vouchers business read',          'is_business_owner(business_id)'),
      ('waitlist',                      'waitlist business read',          'is_business_owner(business_id)'),
      ('payment_refunds',               'payment_refunds business read',
        'exists (select 1 from public.booking_payments p where p.id = payment_refunds.payment_id and public.is_business_owner(p.business_id))'),
      ('businesses',                    'businesses owner read',           '(select auth.uid()) = owner_id'),
      ('staff_time_off',                'staff_time_off own read',         'staff_id = (select auth.uid())')
    ) as t(tbl, pol, expr)
  loop
    if exists (select 1 from pg_policies where schemaname = 'public' and tablename = p.tbl and policyname = p.pol and cmd = 'SELECT') then
      execute format('alter policy %I on public.%I using ((%s) and (select public.token_fresh()))', p.pol, p.tbl, p.expr);
    else
      raise notice '0046: SELECT policy % on % not found, skipped', p.pol, p.tbl;
    end if;
  end loop;
end $$;

-- clients: split "clients owner all" so only the READ gets the floor.
do $$
begin
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'clients') then
    drop policy if exists "clients owner all" on public.clients;
    drop policy if exists "clients owner read" on public.clients;
    drop policy if exists "clients owner insert" on public.clients;
    drop policy if exists "clients owner update" on public.clients;
    drop policy if exists "clients owner delete" on public.clients;
    create policy "clients owner read" on public.clients for select to authenticated
      using (public.is_business_owner(business_id) and (select public.token_fresh()));
    create policy "clients owner insert" on public.clients for insert to authenticated
      with check (public.is_business_owner(business_id));
    create policy "clients owner update" on public.clients for update to authenticated
      using (public.is_business_owner(business_id))
      with check (public.is_business_owner(business_id));
    create policy "clients owner delete" on public.clients for delete to authenticated
      using (public.is_business_owner(business_id));
  end if;
end $$;
