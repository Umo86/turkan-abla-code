-- ---------------------------------------------------------------------------
-- A1 (CRITICAL): Move the admin flag out of the self-writable `extra` jsonb.
--
-- Before this, admin status lived in profiles.extra.isAdmin. But 0002 grants
-- UPDATE(extra) to `authenticated`, and the "profiles self update" RLS policy
-- (0001) only checks auth.uid()=id — so ANY signed-in user could, with the
-- public anon key and their own JWT, run:
--     update profiles set extra = '{"isAdmin":true}' where id = <own uid>
-- and then pass requireAdmin() on every /api/admin/* route (all-user PII,
-- delete users, pricing, refunds, gift cards, SMS/campaigns). extra.role also
-- shadowed the clamped `role` column, bypassing requireServerRole(['admin']).
--
-- Fix: a dedicated is_admin column that `authenticated` has NO update grant on
-- (new columns are not covered by 0002's column allowlist), plus a scrub of the
-- untrusted keys from the client-writable blob. The application layer stops
-- reading admin/role from extra (see src/lib/profileMapping.ts).
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists is_admin boolean not null default false;

-- Backfill genuine admins from the old location before we scrub it.
update public.profiles
  set is_admin = true
  where coalesce((extra->>'isAdmin')::boolean, false) = true
    and is_admin = false;

-- Remove the now-untrusted security keys from the self-writable jsonb so a
-- lingering value can never be read as authoritative again.
update public.profiles
  set extra = (extra - 'isAdmin' - 'admin' - 'role')
  where extra is not null
    and extra ?| array['isAdmin', 'admin', 'role'];

-- Belt-and-suspenders: is_admin is not in 0002's granted column list, but assert
-- explicitly that the browser role can never write it (survives a future blanket
-- grant). service_role (used by the server-only bootstrap route) is unaffected.
revoke update (is_admin) on public.profiles from authenticated;
