import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { PARTNER_OFFER_COLUMNS, rowToPartnerOffer, type PartnerOfferRow } from "@/lib/partnerOffers";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

/**
 * The business-facing side of partner offers: list what's live, and count a
 * click when the owner follows an affiliate link. Businesses never see
 * click_count - that's the admin's commission signal.
 */

export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    await requireServerRole(request, ["business", "staff"]);

    const { data, error } = await getSupabaseAdmin()
      .from("partner_offers")
      .select(PARTNER_OFFER_COLUMNS)
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false });
    // Degrade to an empty catalogue while migration 0012 is not applied yet -
    // the tab shows its friendly empty state instead of an error.
    if (error) {
      console.error("partner offers read failed:", error.message);
      return NextResponse.json({ offers: [] });
    }

    const offers = ((data ?? []) as PartnerOfferRow[]).map(rowToPartnerOffer)
      // Click counts are for the admin panel only.
      .map(({ clickCount: _clickCount, ...offer }) => offer);
    return NextResponse.json({ offers });
  } catch (error: unknown) {
    const message = publicErrorMessage(error, t("partnerOffers.loadFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

/** Click beacon - fire-and-forget from the dashboard, so it always 200s. */
export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    await requireServerRole(request, ["business", "staff"]);

    const body = (await request.json()) as { id?: unknown };
    const id = typeof body.id === "string" ? body.id : "";
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      const { error } = await getSupabaseAdmin().rpc("increment_partner_offer_click", { p_offer: id });
      if (error) console.error("partner offer click failed:", error.message);
    }
    return NextResponse.json({ ok: true });
  } catch (error: unknown) {
    const message = publicErrorMessage(error, t("partnerOffers.clickFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
