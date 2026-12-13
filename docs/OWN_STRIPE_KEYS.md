# Businesses' own Stripe keys (r58)

Business owners can paste their own Stripe keys in **Dashboard → Payments**. Card payments for their bookings, deposits, no-show fees, shop orders, gift cards and deals then go straight to their own Stripe account. Stripe Connect stays as the other option. The order is: own keys first, then Connect, then cash only.

Platform billing (plans, search boost, placements, SMS/email packs, the £9 set-up service) always uses the platform key (`STRIPE_SECRET_KEY`). It never uses a business's key.

## Setting it up (once, per environment)

1. Make a 32-byte key:

   ```sh
   openssl rand -base64 32
   ```

2. Put it in Vercel as **`BUSINESS_KEYS_ENCRYPTION_KEY`** (server-only, never `NEXT_PUBLIC_`). Use a **different** value for Production and for Preview/Development.
3. Run migration `supabase/migrations/0069_business_stripe_keys.sql`.

The code may deploy before or after the migration. Until 0069 is in, the site behaves exactly as it did before r58: nobody has own keys, Connect and cash work as before, the Payments tab says "Own Stripe keys will be available soon", saving keys is refused before Stripe is asked anything, and the £9 offer is hidden. (The missing tables/column are detected per read and remembered for a minute.)

If the variable is missing (or isn't 32 bytes), the feature is off. Owners see "not switched on yet". Nothing gets stored, and any keys already saved are ignored, so those businesses fall back to Connect or cash.

Whether a business shows "pay by card" is worked out on the server from keys that can really be used **here**: saved, feature on, the site's mode, and decryptable with the current (or previous) encryption key. The stored `businesses.own_stripe_charges_enabled` flag is no longer read. Keys that can't be used fall back to Connect, else cash; customers never see an error for it.

**Do not lose this key.** Saved keys can't be read without it, so owners would have to paste their keys again. If it happens, those businesses fall back to Connect or cash at once, and their Payments tab says "Your keys need to be entered again" with the form to paste them.

### Rotating the key

1. Move the current value to `BUSINESS_KEYS_ENCRYPTION_KEY_PREVIOUS`.
2. Put a new value in `BUSINESS_KEYS_ENCRYPTION_KEY`.

Stored values can be read with either key. They are re-encrypted with the new key the next time the owner saves. Once every business has saved again, remove the old key.

## Live and test keys

The live site accepts **live keys only**. Previews and local development accept **test keys only**. The site counts as live when `VERCEL_ENV=production`, or, outside Vercel, when the platform key is `sk_live_`.

This means a real booking can never look paid with a test key. It also means a preview running on a copy of production data can never take real money.

## Optional

- `STRIPE_PRICE_STRIPE_SETUP`: the Price id for the £9 "We set up Stripe for you" service. It must be a one-time GBP £9.00 Price. Without it, the offer is hidden.
- `STRIPE_SETUP_NOTIFY_EMAIL`: where paid set-up requests are emailed. If not set, the first address in `ADMIN_EMAILS` is used.

## Deleting a business that uses its own keys

Before the login is deleted (which removes the stored keys with it), the site refunds, with the business's own key, every paid upcoming booking and every paid shop order not yet shipped or completed, then deletes the webhook endpoint in the business's Stripe account and wipes the keys. If any refund can't be made (Stripe refuses or is down, or the keys can no longer be used), nothing is deleted and the owner is asked to check their keys and try again.

## Refunds after keys are removed or replaced

If a customer cancels a booking that was paid with keys the owner has since removed or replaced, the cancellation still goes through. The site can't refund it, so the customer is told the business will refund them, the owner is emailed the payment details, and the payment shows "Refund owed" in the owner's Payments tab.
