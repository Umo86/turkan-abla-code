-- 0061: backfill clients.total_spent_minor where it is PROVABLY exact (QA C4).
--
-- OWNER DECISION before running on production. Applied to the TEST branch only.
--
-- A client's total_spent was built by src/lib/clientsServer.ts as the sum of
-- round(price_minor / 100) over the bookings recorded as 'completed' in
-- clients.data.crmOutcomes. For a row where
--   * every such booking still exists for the same business,
--   * every one has a price_minor, and
--   * the sum of their rounded prices equals total_spent EXACTLY,
-- the exact figure is the sum of their price_minor. Only those rows are
-- written. Any row whose total cannot be explained that way (owner-edited,
-- walk-in history, a booking re-priced or deleted since) is left NULL and
-- keeps showing the legacy whole-unit figure.
--
-- Idempotent: only touches rows where total_spent_minor IS NULL. Requires 0060.

with counted as (
  select c.id as client_id,
         c.total_spent,
         count(o.key)                                        as outcomes,
         count(b.id)                                         as found,
         count(b.price_minor)                                as priced,
         coalesce(sum(round(b.price_minor / 100.0)), 0)      as rounded_major,
         coalesce(sum(b.price_minor), 0)                     as exact_minor
    from public.clients c
    left join lateral jsonb_each_text(
           case when jsonb_typeof(c.data -> 'crmOutcomes') = 'object' then c.data -> 'crmOutcomes' else '{}'::jsonb end
         ) o on o.value = 'completed'
    left join public.bookings b
           -- The cast sits inside CASE: Postgres does not promise to test the
           -- regex before casting in a plain AND, and one malformed key would
           -- abort the whole backfill.
           on b.id = case when o.key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then o.key::uuid end
          and b.business_id = c.business_id
   where c.total_spent_minor is null
   group by c.id, c.total_spent
)
update public.clients c
   set total_spent_minor = counted.exact_minor
  from counted
 where c.id = counted.client_id
   and c.total_spent_minor is null
   and counted.outcomes = counted.found
   and counted.found = counted.priced
   and counted.rounded_major = c.total_spent;
