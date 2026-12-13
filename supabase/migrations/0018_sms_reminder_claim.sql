-- ---------------------------------------------------------------------------
-- 0018 — a claim marker of its own for the SMS reminder.
--
-- The reminder cron now runs TWO sweeps over different windows: the email keeps
-- its 24-hour horizon, while the SMS goes out only inside the lead window the
-- tier promises (SMS_REMINDER_LEAD_HOURS, default 2). Two windows means two
-- claims. Reusing reminder_sent_at would break both directions:
--
--   * the email sweep runs first and stamps the row, so the SMS sweep would
--     never see the booking again and the text would never go out; and
--   * were the order reversed, the row would be claimed hours before the SMS
--     window opened, so the email would be the one lost.
--
-- Same shape and same claim protocol as reminder_sent_at (0010): a nullable
-- bigint of epoch millis, taken with a conditional
-- `update ... where sms_reminder_sent_at is null returning id`, which is atomic
-- against concurrent runs. The cron clears it back to null when the send does
-- not happen (no credit, provider refusal), so a later sweep still inside the
-- window can retry.
--
-- NOTE: the plan gate (Small/Big only) lives in the route, not here — it is
-- resolved from vendor_subscriptions before any credit is consumed.
-- ---------------------------------------------------------------------------

alter table public.bookings
  add column if not exists sms_reminder_sent_at bigint;

-- Mirrors bookings_reminder_window_idx from 0010. The SMS window query is
-- `start_ms between now and now + lead` filtered on an unclaimed row, so the
-- partial index keeps the sweep off a full scan and stays tiny — rows drop out
-- of it as soon as they are claimed.
create index if not exists bookings_sms_reminder_window_idx
  on public.bookings (start_ms) where sms_reminder_sent_at is null;

comment on column public.bookings.sms_reminder_sent_at is
  'Epoch ms when the SMS reminder was claimed by the cron. Null = not yet sent. Separate from reminder_sent_at because the SMS window (SMS_REMINDER_LEAD_HOURS, default 2h) is shorter than the email''s 24h.';
