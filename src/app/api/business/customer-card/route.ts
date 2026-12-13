import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { UUID_RE, loadCustomerCardForBusiness } from "@/lib/customerCardServer";

/**
 * GET /api/business/customer-card?customerId=<uuid>
 *
 * A customer's private profile as THIS business sees it (src/lib/customerCard.ts):
 * first name + last initial, picture, history with this business only,
 * member since, preferred language and the notes she chose to share.
 *
 * Only a signed-in BUSINESS account (its business id is its user id), and
 * only for a customer with at least one booking at that business. Anything
 * else - no booking, another business's customer, not a customer, a bad id -
 * is the same 404, so the answer never says whether the person exists.
 * requireServerUser applies the session floor (a token minted before the
 * account's floor is refused), like the token_fresh() floor in RLS.
 *
 * Never cached, never indexed.
 */
const PRIVATE_HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

export async function GET(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    const user = await requireServerUser(request);
    if (user.role !== "business") {
      return NextResponse.json({ error: t("customerCard.businessOnly") }, { status: 403, headers: PRIVATE_HEADERS });
    }
    const customerId = new URL(request.url).searchParams.get("customerId") || "";
    if (!UUID_RE.test(customerId)) {
      return NextResponse.json({ error: t("customerCard.notFound") }, { status: 404, headers: PRIVATE_HEADERS });
    }
    const card = await loadCustomerCardForBusiness(getSupabaseAdmin(), user.uid, customerId);
    if (!card) {
      return NextResponse.json({ error: t("customerCard.notFound") }, { status: 404, headers: PRIVATE_HEADERS });
    }
    return NextResponse.json({ card }, { headers: PRIVATE_HEADERS });
  } catch (error: unknown) {
    const message = publicErrorMessage(error, t("customerCard.loadFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error), headers: PRIVATE_HEADERS });
  }
}
