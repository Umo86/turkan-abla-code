-- 0028: staff_time_off write lockdown.
--
-- The "business all" policy from 0016 only checks is_business_owner(business_id)
-- - it never checks that staff_id belongs to that business. So any business
-- owner could insert a row with THEIR business_id and a COMPETITOR's staff_id
-- straight through PostgREST, and every booking for that stylist would then be
-- refused as "away" (the booking route looked leave up by staff_id alone).
--
-- Every legitimate write already goes through /api/staff/time-off, which uses
-- the service role (bypasses grants), so direct client writes are revoked here,
-- the same lockdown 0024 and 0027 applied to the other vendor tables. Reads are
-- untouched: owners still see their team's leave, staff still see their own.

revoke insert, update, delete on public.staff_time_off from authenticated;
revoke insert, update, delete on public.staff_time_off from anon;

-- Rows written cross-business before this lockdown need no cleanup: the
-- booking route now looks leave up by business_id AND staff_id, so a row
-- carrying another business's id no longer affects anyone's diary.
