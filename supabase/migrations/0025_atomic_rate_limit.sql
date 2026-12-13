-- ---------------------------------------------------------------------------
-- B1 (MEDIUM): Make the durable rate limiter atomic.
--
-- enforceDurableRateLimit() did SELECT-then-UPDATE, so a burst of concurrent
-- requests all read the same count and each incremented from it — sailing past
-- the cap. This RPC folds the read, window-reset, and increment into a single
-- atomic INSERT ... ON CONFLICT DO UPDATE, returning whether the caller is still
-- within the limit. One statement = no lost-update race.
-- ---------------------------------------------------------------------------

create or replace function public.increment_rate_limit(
  p_id text,
  p_limit integer,
  p_window_ms bigint
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now   timestamptz := now();
  v_count integer;
begin
  insert into public.rate_limits (id, count, reset_at)
    values (p_id, 1, v_now + make_interval(secs => p_window_ms / 1000.0))
  on conflict (id) do update
    set count = case when public.rate_limits.reset_at <= v_now then 1
                     else public.rate_limits.count + 1 end,
        reset_at = case when public.rate_limits.reset_at <= v_now
                        then v_now + make_interval(secs => p_window_ms / 1000.0)
                        else public.rate_limits.reset_at end
  returning count into v_count;

  -- true  => request is allowed (still within the window's limit)
  -- false => over the limit, caller should reject
  return v_count <= p_limit;
end;
$$;

-- Only the server (service_role) ever calls this; the browser roles must not.
revoke all on function public.increment_rate_limit(text, integer, bigint) from public, anon, authenticated;
grant execute on function public.increment_rate_limit(text, integer, bigint) to service_role;
