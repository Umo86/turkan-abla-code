# Instagram feed on the homepage

The homepage "Socialise with us" section shows the latest 6 posts from
**@turkanabla.co.uk**. New posts appear on their own within about 30 minutes.
Without an access key the section still shows the handle, the follow button and
placeholder tiles, so nothing looks broken.

Footer, mobile menu and coming-soon links to the account work without any setup.
The handle lives in `src/lib/social.ts`.

## One-time setup (about 15 minutes)

1. **Make the Instagram account a Professional account.** In the Instagram app:
   Settings > Account type and tools > Switch to professional account
   (Business or Creator are both fine). The API only works with Professional accounts.
2. **Create a Meta app.** Go to https://developers.facebook.com/apps, click
   **Create app**, and pick the use case **Manage messaging and content on
   Instagram** (if you are asked for an app type, choose **Business**).
3. **Open the Instagram setup.** In the app's **Dashboard**, open that use case,
   then **API setup with Instagram Login** in the left menu. Click **Add all
   required permissions** (this includes `instagram_business_basic`, which is
   all the feed needs).
4. **Add the account.** Under **Generate access tokens**, click **Add account**,
   log in as @turkanabla.co.uk and accept. If Meta says the account must be a
   tester first: App roles > Roles > add it as an **Instagram Tester**, then accept
   the invite in Instagram (Settings > Website permissions > Apps and websites >
   Tester invites) and try again.
5. **Generate the key.** Click **Generate token** next to the account, log in
   again if asked, and copy the long access key it shows. Keys from the
   dashboard are long-lived (60 days).
6. **Paste it into the site.** Sign in to the admin area at `/gs`, open the
   **Instagram** tab, paste the key into "New long-lived access key" and click
   **Save key**. It should say "Connected to @turkanabla.co.uk". Use **Test key**
   any time to check it still works.

That's it. You do not need to put the key in Vercel.

## Keeping it alive

- A daily job (`/api/cron/instagram-token`, in `vercel.json`) renews the key
  once a week, or sooner when it is within 20 days of expiring, and saves the new
  one. The admin tab shows the expiry date.
- The key only dies if the site cannot renew it for 60 days (for example the
  Instagram password was changed, the app was removed, or the account stopped
  being Professional). Then the homepage quietly shows placeholders. Repeat
  steps 5 and 6 to fix it.
- **Remove key** in the admin tab deletes the stored key.

## For developers

- Database: migration `supabase/migrations/0036_integration_tokens.sql` creates
  `public.integration_tokens` (server-only, RLS on, no policies). Apply it before
  saving a key.
- Optional fallback: the `INSTAGRAM_ACCESS_TOKEN` env var is used when the table
  has no key. The first cron run renews it into the database.
- Code: `src/lib/instagram.ts` (pure mapping and refresh rules),
  `src/lib/instagramServer.ts` (token storage, API calls, 30-minute cache),
  `src/components/instagram/` (homepage section), `src/app/api/admin/instagram`
  and `src/app/gs/components/InstagramTab.tsx` (admin).
- Meta docs:
  [get started](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/get-started),
  [media fields](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media),
  [refresh access token](https://developers.facebook.com/documentation/instagram-platform/reference/refresh_access_token).
