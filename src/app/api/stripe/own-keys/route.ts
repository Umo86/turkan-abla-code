import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { writeAdminAudit } from "@/lib/adminApi";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { OwnKeysError, REQUIRED_PERMISSIONS, requestRefusalCode, type PublicKeysStatus } from "@/lib/businessStripeKeys";
import { ownKeysStatus, removeOwnKeys, saveOwnKeys } from "@/lib/businessStripeKeysServer";
import { showStripeSetupOffer, stripeSetupPriceId } from "@/lib/billingCatalogue";
import { openSetupRequest, setupPriceUsable } from "@/lib/stripeSetupServiceServer";
import { takesOnlinePayments } from "@/lib/markets";

/**
 * r58: the business owner's OWN Stripe keys (src/lib/businessStripeKeys.ts).
 *
 *   GET     status for the Payouts tab: connected?, live/test, last 4 of the
 *           secret key, account id + name, webhook OK - and the restricted
 *           key permissions the site needs.
 *   POST    { secretKey, publishableKey }: checked with Stripe, the webhook
 *           endpoint created in the owner's account, saved (secrets
 *           encrypted). Replaces any keys saved before.
 *   DELETE  removes the keys: the webhook endpoint is deleted (best effort)
 *           and every stored value wiped.
 *
 * Owner only (the "business" role; staff cannot), blocked for an unverified
 * account (src/lib/verifyLater.ts), rate limited, and audited. Answers carry
 * ONLY the public status: never a key, a webhook secret, ciphertext or
 * Stripe's own error text (errors are codes the browser translates).
 */

/** The £9 "We set up Stripe for you" offer: shown, requested (with date), or hidden. */
async function setupService(businessId: string, status: PublicKeysStatus, country: unknown) {
  // Before migration 0069 the service cannot be recorded: no offer.
  if (!status.available) return { offer: false, requestedAt: null };
  const open = await openSetupRequest(businessId).catch(() => null);
  // Only offered when it can really be bought: the Price checked with Stripe
  // (cached), and a business in a country that takes card payments.
  const priceUsable = stripeSetupPriceId() !== null && takesOnlinePayments(country) && !status.connected && !open ? await setupPriceUsable().catch(() => false) : false;
  return {
    offer: showStripeSetupOffer({ priceConfigured: priceUsable, ownKeysConnected: status.connected, openRequest: Boolean(open) }),
    requestedAt: open && !status.connected ? open.paidAt : null,
  };
}

async function businessCountry(businessId: string): Promise<unknown> {
  const { data, error } = await getSupabaseAdmin().from("businesses").select("matching_profile").eq("id", businessId).maybeSingle();
  if (error || !data) throw new Error("Business not found.");
  return ((data.matching_profile ?? {}) as Record<string, unknown>).country;
}

async function body(businessId: string, status: PublicKeysStatus, country?: unknown) {
  const where = country === undefined ? await businessCountry(businessId) : country;
  return { status, permissions: REQUIRED_PERMISSIONS, setupService: await setupService(businessId, status, where) };
}

function errorAnswer(error: unknown): NextResponse {
  if (error instanceof OwnKeysError) {
    const status = error.code === "feature_off" || error.code === "not_available" ? 503 : error.code === "stripe_unreachable" || error.code === "webhook_failed" ? 502 : 400;
    return NextResponse.json({ error: error.code, code: error.code, permission: error.permission }, { status });
  }
  const status = serverErrorStatus(error);
  // Only the error's NAME is logged: nothing the owner pasted can be in it.
  console.error("[own stripe keys] request failed:", error instanceof Error ? error.name : typeof error);
  const code = requestRefusalCode(status);
  return NextResponse.json({ error: code, code }, { status });
}

export async function GET(request: Request) {
  try {
    const user = await requireServerRole(request, ["business"]);
    return NextResponse.json(await body(user.uid, await ownKeysStatus(user.uid)));
  } catch (error) {
    return errorAnswer(error);
  }
}

export async function POST(request: Request) {
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    // Each save calls Stripe ~11 times and creates a webhook endpoint.
    await enforceDurableRateLimit(`own-stripe-keys:${user.uid}`, 10, 60 * 60 * 1000);
    const input = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    const country = await businessCountry(user.uid);

    const status = await saveOwnKeys({
      businessId: user.uid,
      businessCountry: country,
      secretKey: input.secretKey,
      publishableKey: input.publishableKey,
      actorId: user.uid,
      origin: request.headers.get("origin") || new URL(request.url).origin,
    });
    await writeAdminAudit({
      adminUid: user.uid,
      adminEmail: user.email,
      action: "business.own_stripe_keys.saved",
      targetPath: `businesses/${user.uid}`,
      diff: { mode: status.mode, keyKind: status.keyKind, last4: status.last4, accountId: status.accountId, chargesEnabled: status.chargesEnabled },
    });
    return NextResponse.json(await body(user.uid, status, country));
  } catch (error) {
    return errorAnswer(error);
  }
}

export async function DELETE(request: Request) {
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`own-stripe-keys:${user.uid}`, 10, 60 * 60 * 1000);
    const result = await removeOwnKeys(user.uid);
    if (result.removed) {
      await writeAdminAudit({
        adminUid: user.uid,
        adminEmail: user.email,
        action: "business.own_stripe_keys.removed",
        targetPath: `businesses/${user.uid}`,
        diff: { webhookDeleted: result.webhookDeleted },
      });
    }
    return NextResponse.json({ ...(await body(user.uid, await ownKeysStatus(user.uid))), webhookDeleted: result.webhookDeleted });
  } catch (error) {
    return errorAnswer(error);
  }
}
