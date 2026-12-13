-- LOW: businesses.logo / header_image may only hold safe image references.
--
-- `logo` stays client-writable through the Data API (0030-era grant
-- `update (logo) on public.businesses to authenticated`), and both columns are
-- rendered as <img src> on public pages. The API now validates them
-- (isAllowedStoredImage in src/lib/businessImages.ts); this constraint
-- enforces the same rule for writes that bypass the API:
--   empty / null, a site-relative path (preset cover images), an https URL,
--   or a base64 PNG/JPEG/WebP data URL. No javascript:, http:, //host or SVG.
--
-- NOT VALID: existing rows are not re-checked (so applying this cannot fail
-- on legacy data); every new INSERT/UPDATE is. Run
--   alter table public.businesses validate constraint businesses_logo_safe_check;
--   alter table public.businesses validate constraint businesses_header_image_safe_check;
-- after cleaning any legacy values, to make them fully enforced.

alter table public.businesses drop constraint if exists businesses_logo_safe_check;
alter table public.businesses add constraint businesses_logo_safe_check check (
  logo is null
  or logo = ''
  or logo ~ '^https://[^[:space:]"''<>]+$'
  or logo ~ '^/[A-Za-z0-9._/-]+$' and logo !~ '^//'
  or logo ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'
) not valid;

alter table public.businesses drop constraint if exists businesses_header_image_safe_check;
alter table public.businesses add constraint businesses_header_image_safe_check check (
  header_image is null
  or header_image = ''
  or header_image ~ '^https://[^[:space:]"''<>]+$'
  or header_image ~ '^/[A-Za-z0-9._/-]+$' and header_image !~ '^//'
  or header_image ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'
) not valid;
