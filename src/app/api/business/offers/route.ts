import { NextResponse } from "next/server";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { publicErrorMessage } from "@/lib/publicError";
import { OfferImageError, OfferNotFoundError, offerServiceCatalogue, createOffer, deleteOffer, listBusinessOffers, publishOffer, sanitizeOfferInput, updateOffer } from "@/lib/offersServer";
import { catalogueMessages } from "@/lib/i18n/messages/catalogue";
import { businessCountry } from "@/lib/entitlements";
import { resolveBusinessPlan } from "@/lib/subscriptionsServer";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { currencyForCountry, type SupportedCurrency } from "@/lib/markets";

/**
 * The business's own offer management, replacing the client-side Firestore
 * addDoc/updateDoc/deleteDoc in OffersManager.
 *
 * There is no payment step any more. Offers are sold as part of the plan (see
 * plans.ts), so POST creates the offer LIVE when the plan allows one and
 * refuses when it does not - Free runs none, Small gets five a calendar month.
 * `{ renew: true, offerId }` republishes or extends an existing offer at no
 * charge for the plan's own run length; it stacks onto the current window
 * rather than truncating it, and is how offers stranded by the old £7 fee get
 * published.
 */

async function offerCurrency(businessId: string): Promise<SupportedCurrency> {
  return currencyForCountry(await businessCountry(businessId));
}

export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    const offers = await listBusinessOffers(user.uid);
    return NextResponse.json({ offers });
  } catch (error: unknown) {
    const message = publicErrorMessage(error, t("offers.loadFailed"), locale);
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`offers:${user.uid}`, 30, 60 * 60 * 1000);

    const body = (await request.json()) as Record<string, unknown>;
    const plan = await resolveBusinessPlan(user.uid);

    // Republish or extend an existing offer. Nothing to pay, and the run length
    // is the plan's - so the same button gives Small a week and Big a month.
    if (body.renew === true) {
      const offerId = typeof body.offerId === "string" ? body.offerId : "";
      if (!offerId) return NextResponse.json({ error: t("boost.missingOfferId") }, { status: 400 });
      const offers = await listBusinessOffers(user.uid);
      if (!offers.some((item) => item.id === offerId)) {
        return NextResponse.json({ error: t("boost.offerGone") }, { status: 404 });
      }
      const result = await publishOffer({ offerId, businessId: user.uid, plan, locale });
      if ("error" in result) {
        return NextResponse.json({ error: result.error, planLimitReached: true }, { status: result.status });
      }
      return NextResponse.json({ offer: result.offer });
    }

    const input = sanitizeOfferInput(body, locale, user.uid, await offerServiceCatalogue(user.uid));
    if ("error" in input) return NextResponse.json({ error: input.error }, { status: 400 });

    const result = await createOffer(user.uid, input, await offerCurrency(user.uid), plan, locale);
    if ("error" in result) {
      return NextResponse.json({ error: result.error, planLimitReached: true }, { status: result.status });
    }
    return NextResponse.json({ offer: result.offer });
  } catch (error: unknown) {
    console.error("business offers POST error:", error);
    const message = publicErrorMessage(error, t("offers.saveFailed"), locale);
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function PUT(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`offers:${user.uid}`, 30, 60 * 60 * 1000);

    const body = (await request.json()) as Record<string, unknown>;
    const offerId = typeof body.offerId === "string" ? body.offerId : "";
    if (!offerId) return NextResponse.json({ error: t("boost.missingOfferId") }, { status: 400 });

    const input = sanitizeOfferInput(body, locale, undefined, await offerServiceCatalogue(user.uid));
    if ("error" in input) return NextResponse.json({ error: input.error }, { status: 400 });

    const offer = await updateOffer(offerId, user.uid, input, await offerCurrency(user.uid));
    return NextResponse.json({ offer });
  } catch (error: unknown) {
    if (error instanceof OfferNotFoundError) return NextResponse.json({ error: t("boost.offerGone") }, { status: 404 });
    if (error instanceof OfferImageError) return NextResponse.json({ error: makeT(catalogueMessages, locale)("offers.error.imageUpload") }, { status: 400 });
    console.error("business offers PUT error:", error);
    const message = publicErrorMessage(error, t("offers.updateFailed"), locale);
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function DELETE(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const offerId = typeof body.offerId === "string" ? body.offerId : "";
    if (!offerId) return NextResponse.json({ error: t("boost.missingOfferId") }, { status: 400 });
    await deleteOffer(offerId, user.uid);
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    if (error instanceof OfferNotFoundError) return NextResponse.json({ error: t("boost.offerGone") }, { status: 404 });
    const message = publicErrorMessage(error, t("offers.deleteFailed"), locale);
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
