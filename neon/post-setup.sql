-- Changes applied on Neon after the schema was copied from Supabase.
-- Already run on branches `main` and `preview-trial` (24 Oct 2026); kept here
-- so a fresh branch or project can be brought to the same state.

-- RLS helper used by the `clients owner all` policy (the one table the browser
-- writes through the Data API). Its SQL body calls auth.uid() by name, and on
-- Neon the `auth` schema belongs to cloud_admin with no USAGE for the
-- `authenticated` role, so every call failed with "permission denied for
-- schema auth". Running it as the owner is safe: it reads no table, it only
-- compares the argument with the caller's own JWT subject.
alter function public.is_business_owner(uuid) security definer;
