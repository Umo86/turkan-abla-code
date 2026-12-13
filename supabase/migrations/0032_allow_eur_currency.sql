-- EU/EEA + CH/NO businesses price services, products, offers and gift cards in
-- EUR (src/lib/markets.ts). 0001 only allowed GBP and TRY on these tables, so
-- every EUR write from an EU business would fail the CHECK. Widen them.
-- Platform fees charged TO a business stay GBP and are not stored in these
-- columns.

do $$
declare
  t text;
begin
  foreach t in array array['services','products','shipping_settings','gift_cards','loyalty_accounts','special_offers']
  loop
    execute format('alter table public.%I drop constraint if exists %I', t, t || '_currency_check');
    execute format(
      'alter table public.%I add constraint %I check (currency in (''GBP'',''EUR'',''TRY''))',
      t, t || '_currency_check'
    );
  end loop;
end $$;
