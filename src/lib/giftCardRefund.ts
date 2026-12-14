// Lock all cards issued by the order together, including when a cancellation
// is retried after Stripe accepted the refund but the database was unavailable.
// A spent, missing or reserved card requires manual reconciliation.
// Never restore spendability after an ambiguous provider response.
export const HOLD_ORDER_CARDS = `
  with cards as materialized (
    select id, status, balance_minor, initial_balance_minor, reserved_minor, history
      from public.gift_cards
     where order_id::text = $1 and business_id = $2::uuid
     order by id for update
  ), eligible as (
    select count(*) = $3::int and bool_and(
      balance_minor = initial_balance_minor and reserved_minor = 0 and
      (status = 'active' or (status = 'suspended' and
       coalesce(history, '[]'::jsonb) @> '[{"reason":"order_refund_hold"}]'::jsonb))
    ) as ok from cards
  ), held as (
    update public.gift_cards g
       set status = 'suspended',
           history = coalesce(g.history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
             'type','suspended','reason','order_refund_hold','orderId',$1::text,'at',$4::bigint))
      from cards c
     where g.id = c.id and c.status = 'active' and (select ok from eligible)
     returning g.id
  )
  select ok, (select count(*) from held) as changed from eligible`;

export function hasRefundHold(history: unknown): boolean {
  return Array.isArray(history) && history.some(entry =>
    entry?.reason === "order_refund_hold" || entry?.reason === "order_refunded" || entry?.reason === "order_disputed");
}
