-- 0039: CRM campaigns get a 'preparing' status.
--
-- 0038 inserted a new campaign as 'scheduled' (scheduled_at = now for "send
-- now") BEFORE its audience was snapshotted and funded. A CRM cron landing in
-- that window claimed the empty campaign, found nothing to send and closed it
-- as 'failed'; the request then funded the messages, and they sat 'queued'
-- forever with the credits taken. A crash between insert and funding left an
-- unfunded 'scheduled' campaign the cron kept retrying.
--
-- Now a campaign is created 'preparing' (invisible to the cron, not
-- cancellable) and flips to 'scheduled' only after crm_fund succeeded.
-- Re-runnable.

alter table public.crm_campaigns drop constraint if exists crm_campaigns_status_check;
alter table public.crm_campaigns add constraint crm_campaigns_status_check
  check (status in ('preparing', 'scheduled', 'sending', 'sent', 'failed', 'cancelled'));
