-- 0060: exact client lifetime spend (QA C4).
--
-- clients.total_spent is an INTEGER of whole pounds, so a £35.50 visit was
-- stored as 36 and the CRM showed "Total spent £36.00". This adds the exact
-- figure in minor units (pence / cents / kuruş) next to it.
--
-- Additive and re-runnable: one nullable column, nothing changed or dropped.
-- NULL means "not tracked in minor units yet" - readers then fall back to
-- total_spent * 100 (src/lib/businessData.ts, src/lib/crm/crmServer.ts), and
-- src/lib/clientsServer.ts starts maintaining the column from the next
-- counted outcome. Old code that does not know the column keeps working.
-- total_spent itself is still written (rounded) for anything that reads it.

alter table public.clients add column if not exists total_spent_minor bigint;

comment on column public.clients.total_spent_minor is
  'Lifetime spend of completed bookings in minor units. NULL = legacy row, use total_spent * 100.';
