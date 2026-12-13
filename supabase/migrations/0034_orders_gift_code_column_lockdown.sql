-- M2: plain gift-card codes must not be readable by the business through the
-- Data API.
--
-- orders.issued_gift_card_codes holds the PLAIN codes of gift cards bought in
-- an order (shown once to the purchaser). The "orders business read" RLS
-- policy lets the business owner SELECT their orders rows, and a table-level
-- SELECT grant exposes every column - so a business could read its
-- customers' unredeemed codes straight from PostgREST and spend them.
-- /api/orders already blanks the codes for business callers; this closes the
-- direct path.
--
-- Column privileges cannot subtract from a table-level grant, so the table
-- SELECT is revoked and re-granted column by column, minus the codes. The
-- column list is read from the catalogue so columns added live (or later)
-- stay readable without editing this file. The server reads orders with the
-- owner role and is unaffected; customers still see their codes through
-- /api/orders and the checkout success page.

revoke select on public.orders from public, authenticated, anonymous;

do $$
declare
  v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    into v_cols
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'orders'
     and column_name <> 'issued_gift_card_codes';
  execute format('grant select (%s) on public.orders to authenticated', v_cols);
end;
$$;

comment on column public.orders.issued_gift_card_codes is
  'Plain gift-card codes for the purchaser. Not granted to authenticated/anonymous (0034); read only via /api/orders.';
