-- Inspect existing duplicate codes before deployment. Never discard an owner's product.
create unique index if not exists products_active_business_sku
on public.products (business_id, upper(btrim(sku)))
where active and nullif(btrim(sku), '') is not null;
