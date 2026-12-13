-- Repo parity for a fix already applied to the live database by the owner.
--
-- 0031 created consume_sms_credits_bulk / refund_sms_credits_bulk as SECURITY
-- DEFINER without revoking the default PUBLIC execute grant, which let any
-- Data API caller (authenticated or anonymous) debit or credit any business's
-- SMS balance. 0031 now revokes them itself for new environments; this file
-- records the same revoke for environments that ran the original 0031.
-- Idempotent: revoking an absent privilege is a no-op.

revoke all on function public.consume_sms_credits_bulk(uuid, integer, uuid) from public, authenticated, anonymous;
revoke all on function public.refund_sms_credits_bulk(uuid, integer, uuid)  from public, authenticated, anonymous;
