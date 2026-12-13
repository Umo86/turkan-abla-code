import { NextResponse } from "next/server";
import { verifyBusinessWebhook } from "@/lib/businessStripeKeysServer";
import { claimEvent, dispatchAccountEvent, finishEvent } from "@/lib/stripeAccountEvents";

/**
 * r58: Stripe events from ONE business's own Stripe account (the endpoint the
 * site creates there when the owner saves their keys).
 *
 * Every delivery is checked with THAT business's signing secret (stored
 * encrypted), then the event is read back from Stripe with the business's
 * key - so neither a stranger nor the owner (who can see the signing secret
 * in their Dashboard) can make the site act on an event Stripe did not send.
 * It is then handled by the same code as the Connect webhook
 * (src/lib/stripeAccountEvents.ts), scoped to this business, and claimed
 * once per business + event id so a redelivery is a no-op.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request, { params }: { params: Promise<{ businessId: string }> }) {
  const { businessId } = await params;
  if (!UUID_RE.test(businessId)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "Missing Stripe signature." }, { status: 400 });

  const payload = await request.text();
  let verified: Awaited<ReturnType<typeof verifyBusinessWebhook>>;
  try {
    verified = await verifyBusinessWebhook(businessId, payload, signature);
  } catch {
    // Stripe unreachable while re-reading the event: let Stripe retry.
    console.error("[business webhook] could not confirm an event for business", businessId);
    return NextResponse.json({ error: "Could not confirm this event." }, { status: 500 });
  }
  if (!verified) return NextResponse.json({ error: "Invalid webhook signature." }, { status: 400 });

  const { event, own } = verified;
  const claimId = `own:${businessId}:${event.id}`;
  try {
    const fresh = await claimEvent(event, claimId);
    if (!fresh) return NextResponse.json({ received: true, duplicate: true });
  } catch {
    console.error("[business webhook] claim error:", event.id);
    return NextResponse.json({ error: "Could not record this event." }, { status: 500 });
  }

  try {
    await dispatchAccountEvent(event, { kind: "own_keys", ledger: own.ledger, stripe: own.stripe, requestOptions: {}, businessId });
    await finishEvent(claimId);
    return NextResponse.json({ received: true });
  } catch (error) {
    console.error("[business webhook] handler error:", event.type, event.id, error instanceof Error ? error.name : "");
    await finishEvent(claimId, error).catch(() => undefined);
    return NextResponse.json({ error: "Webhook handler failed." }, { status: 500 });
  }
}
