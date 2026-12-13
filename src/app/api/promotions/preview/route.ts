import { NextResponse } from "next/server";
import { isUuid } from "@/lib/commerceRows";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { matchingOffPeakDiscount, storedOffPeakRules } from "@/lib/offPeakDiscounts";
import { timezoneForCountry } from "@/lib/markets";
import { venueSlotMillis } from "@/lib/londonTime";
import { isPublishedBusinessRow } from "@/lib/publicDataSafety.mjs";
import { BOOKABLE_BUSINESS_COLUMNS } from "@/lib/bookingServer";
import { evaluatePromotionForBooking, findPromotionByCode, promotionRefusalKey } from "@/lib/promotionsServer";

/**
 * POST /api/promotions/preview - "Have a code?" in the booking dialog
 * (r54 E13): is this code good for this service, person and time, and what
 * is the price with it? A read-only check: nothing is reserved or redeemed,
 * and the booking itself (POST /api/bookings, /api/payments/booking-intent)
 * checks again under the promotion's lock. Prices come from the database,
 * never the request.
 *
 * 200 { ok: true, code, originalMinor, discountMinor, priceMinor, currency }
 * 200 { ok: false, error }   - the reason, in the reader's language
 */
export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    const user = await requireServerUser(request);
    // A guessing guard: codes are short.
    await enforceDurableRateLimit(`promotion-preview:${user.uid}`, 60, 10 * 60 * 1000);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const businessId = String(body.businessId || "");
    const serviceId = String(body.serviceId || "");
    const staffId = typeof body.staffId === "string" && body.staffId ? body.staffId : null;
    const dateStr = typeof body.dateStr === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.dateStr) ? body.dateStr : "";
    const time = typeof body.time === "string" && /^\d{2}:\d{2}$/.test(body.time) ? body.time : "";
    const code = typeof body.code === "string" ? body.code.trim().slice(0, 40) : "";
    if (!isUuid(businessId) || !isUuid(serviceId) || !code) {
      return NextResponse.json({ ok: false, error: t("bookings.promotionInvalid") });
    }

    const admin = getSupabaseAdmin();
    const [{ data: business }, { data: service }] = await Promise.all([
      admin.from("businesses").select(`${BOOKABLE_BUSINESS_COLUMNS}, settings, extra, matching_profile`).eq("id", businessId).maybeSingle(),
      admin.from("services").select("id, price_minor, currency, active").eq("id", serviceId).eq("business_id", businessId).maybeSingle(),
    ]);
    if (!business || !isPublishedBusinessRow(business) || !service || service.active === false) {
      return NextResponse.json({ ok: false, error: t("bookings.promotionInvalid") });
    }

    // Same order as the booking: off-peak first, then the code.
    let originalMinor = Math.max(0, Math.round(Number(service.price_minor) || 0));
    if (dateStr && time) {
      const zone = timezoneForCountry((business.matching_profile as Record<string, unknown> | null)?.country);
      const rule = matchingOffPeakDiscount(storedOffPeakRules(business.settings, business.extra), venueSlotMillis(dateStr, time, zone), zone);
      if (rule) originalMinor = Math.round(originalMinor * (1 - rule.discountPercent / 100));
    }

    const promotion = await findPromotionByCode(businessId, code);
    if (!promotion) return NextResponse.json({ ok: false, error: t("bookings.promotionInvalid") });
    const verdict = evaluatePromotionForBooking(promotion, { serviceId, staffId, priceMinor: originalMinor });
    if (!verdict.ok) return NextResponse.json({ ok: false, error: t(promotionRefusalKey(verdict.code)) });

    // This customer's own allowance (read only; the booking holds it).
    if (promotion.perCustomerLimit) {
      const { count, error } = await admin
        .from("promotion_redemptions")
        .select("id", { count: "exact", head: true })
        .eq("promotion_id", promotion.id)
        .eq("customer_id", user.uid);
      if (error) throw new Error(error.message);
      if ((count ?? 0) >= promotion.perCustomerLimit) {
        return NextResponse.json({ ok: false, error: t("bookings.promotionCustomerLimit") });
      }
    }

    return NextResponse.json({
      ok: true,
      code: promotion.code,
      originalMinor,
      discountMinor: verdict.discountMinor,
      priceMinor: Math.max(0, originalMinor - verdict.discountMinor),
      currency: String(service.currency || "GBP"),
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: publicErrorMessage(error, t("bookings.promotionCheckFailed"), localeFromRequest(request)) },
      { status: serverErrorStatus(error) }
    );
  }
}
