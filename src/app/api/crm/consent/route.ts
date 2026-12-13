import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit } from "@/lib/serverAuth";
import { CrmError, crmErrorResponse, crmT, isUuid, requireCrmOwner } from "@/lib/crm/crmApi";
import { isSuppressed, loadCrmBusiness, recordConsent } from "@/lib/crm/crmServer";
import { channelAddress, isCrmChannel } from "@/lib/crm/core";

export const dynamic = "force-dynamic";

/**
 * Owner records (or withdraws) a client's marketing consent for ONE channel.
 *
 * Granting needs `attest: true` - the owner confirming the client agreed to
 * hear from them on that channel - and an address for the channel. It is
 * REFUSED for an address the client opted out of (unsubscribe link, STOP,
 * complaint) or that hard-bounced: an owner can never re-subscribe someone
 * who said no. Every change writes an audit event with the owner as actor.
 */
export async function POST(request: Request) {
  const t = crmT(request);
  try {
    const user = await requireCrmOwner(request);
    await enforceDurableRateLimit(`crm-consent:${user.uid}`, 600, 60 * 60 * 1000);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (!isUuid(body.clientId) || !isCrmChannel(body.channel)) throw new CrmError("err.badRequest", 400);
    const granted = body.granted === true;
    const admin = getSupabaseAdmin();

    // Ownership: the client row must belong to the caller's business.
    const { data: client } = await admin
      .from("clients")
      .select("id, business_id, email, phone")
      .eq("id", body.clientId)
      .eq("business_id", user.uid)
      .maybeSingle();
    if (!client) throw new CrmError("err.clientNotFound", 404);

    const business = await loadCrmBusiness(user.uid, admin);
    const address = channelAddress(body.channel, client, business.country);
    if (granted) {
      if (body.attest !== true) throw new CrmError("err.attestRequired", 400);
      if (!address) throw new CrmError(body.channel === "email" ? "err.noEmailAddress" : "err.noPhoneAddress", 400);
      if (await isSuppressed(user.uid, body.channel, address, admin)) throw new CrmError("err.consentSuppressed", 409);
    }
    await recordConsent(
      { businessId: user.uid, clientId: String(client.id), channel: body.channel, granted, source: "manual", address, actor: `owner:${user.uid}`, detail: { attested: granted } },
      admin
    );
    return NextResponse.json({ ok: true, consent: { status: granted ? "granted" : "withdrawn", source: "manual", at: new Date().toISOString() } });
  } catch (error) {
    return crmErrorResponse(error, t);
  }
}
