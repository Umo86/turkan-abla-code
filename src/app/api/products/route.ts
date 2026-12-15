import { validPriceMinor, validStock } from "@/lib/shopValidation";
import { NextResponse } from "next/server";
import { businessCurrency } from "@/lib/entitlements";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isUuid, rowToProduct } from "@/lib/commerceRows";
import { requireAppCheck, requireServerRole, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { canUseStore } from "@/lib/plans";
import { resolveBusinessPlan } from "@/lib/subscriptionsServer";
import { sanitizeText } from "@/lib/validation";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { blankRequiredFields } from "@/lib/businessFields";
import { normalizeCurrency } from "@/lib/markets";
import { isOwnOfferImageUrl } from "@/lib/offerRules";

// The product catalogue, backed by public.products (was Firestore
// users/{businessId}/products). Wire format stays the camelCase Product shape;
// the row is snake_case - see rowToProduct in src/lib/commerceRows.ts.

/** Most units of one product a shop can hold. */
const MAX_PRODUCT_STOCK = 1_000_000;

function invalidProduct(body: Record<string, unknown>, reserved = 0) {
  return !validPriceMinor(body.priceMinor) || typeof body.sku !== "string" || body.sku.trim().length > 80 ||
    (body.kind !== "gift_card" && !validStock(body.stock === undefined ? 0 : body.stock, reserved)) ||
    (body.isOnOffer === true && (!validPriceMinor(body.offerPriceMinor) || Number(body.offerPriceMinor) >= Number(body.priceMinor)));
}

/** Validates and clamps a client payload into an insertable row. */
function productRow(
  body: Record<string, unknown>,
  businessId: string,
  marketCurrency: string,
  existing: { stockReserved?: number; extra?: Record<string, unknown> } = {}
) {
  const kind = body.kind === "gift_card" ? "gift_card" : "physical";
  const fulfillmentModes = Array.isArray(body.fulfillmentModes)
    ? body.fulfillmentModes.filter((mode) => ["shipping", "collection", "digital"].includes(String(mode))).slice(0, 3)
    : kind === "gift_card" ? ["digital"] : ["collection"];
  const priceMinor = Math.max(0, Math.min(100_000_000, Math.round(Number(body.priceMinor) || 0)));
  // Sale price must genuinely undercut the list price, else the offer is
  // DISABLED - never silently clamped to a price the owner didn't choose.
  const rawOffer = Math.max(0, Math.round(Number(body.offerPriceMinor) || 0));
  const offerValid = rawOffer > 0 && rawOffer < priceMinor;
  const offerPriceMinor = offerValid ? rawOffer : 0;
  const isOnOffer = body.isOnOffer === true && offerValid;
  return {
    business_id: businessId,
    kind,
    name: sanitizeText(String(body.name || ""), 120),
    description: sanitizeText(String(body.description || ""), 2000),
    sku: sanitizeText(String(body.sku || ""), 80).toUpperCase(),
    price_minor: priceMinor,
    // Clamped to the business's market currency (see /api/services).
    currency: normalizeCurrency(marketCurrency),
    // Capped (r51): 1e12 used to reach the integer column and 500 with raw Postgres text.
    stock: kind === "gift_card" ? 2_147_483_647 : Math.min(MAX_PRODUCT_STOCK, Math.max(0, Math.floor(Number(body.stock) || 0))),
    stock_reserved: Math.max(0, Number(existing.stockReserved) || 0),
    // Only photos this business uploaded here (M6): a link to another site
    // would load on public pages, leak visitors' IPs and skip any checks.
    images: Array.isArray(body.images) ? body.images.filter((value): value is string => isOwnOfferImageUrl(value, businessId)).slice(0, 8) : [],
    active: body.active !== false,
    fulfillment_modes: fulfillmentModes,
    // MERGE the stored extra - a hard overwrite here silently wiped every
    // key this route doesn't know about (including the offer fields).
    extra: { ...(existing.extra || {}), schemaVersion: 1, isOnOffer, offerPriceMinor },
  };
}

/** Why the storefront is refused: it comes with the paid plans, in every country. */
const STORE_REFUSAL_KEY = "products.paidPlanRequired" as const;

export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    const user = await requireServerUser(request);
    const requested = new URL(request.url).searchParams.get("businessId");
    const businessId = requested || (user.role === "business" ? user.uid : String(user.profile.businessId || ""));
    if (!businessId) return NextResponse.json({ error: t("products.businessRequired") }, { status: 400 });
    if (!isUuid(businessId)) return NextResponse.json({ products: [] });
    const { data, error } = await getSupabaseAdmin().from("products").select("*").eq("business_id", businessId);
    if (error) throw new Error(error.message);
    const owner = user.uid === businessId;
    // The shop is on Silver and Gold only (PLANS[plan].store). A Bronze
    // business's products - including ones created before a downgrade - are
    // kept but hidden from everyone except the owner, exactly as the public
    // profile (/api/businesses) and the checkout already do. They come back
    // the moment the business is on a plan with the shop again.
    if (!owner && !canUseStore(await resolveBusinessPlan(businessId))) return NextResponse.json({ products: [] });
    const allProducts = (data ?? []).map((row) => rowToProduct(row as Record<string, unknown>));
    const products = allProducts.filter((product) => owner || product.active === true).map((product) => owner ? product : ({ id: product.id, kind: product.kind, name: product.name, description: product.description, sku: product.sku, priceMinor: product.priceMinor, currency: product.currency, images: product.images.filter((url) => isOwnOfferImageUrl(url, businessId)), active: product.active, fulfillmentModes: product.fulfillmentModes, isOnOffer: product.isOnOffer, offerPriceMinor: product.offerPriceMinor, inStock: product.kind === "gift_card" || product.stock > product.stockReserved }));
    return NextResponse.json({ products });
  } catch (error) { return NextResponse.json({ error: publicErrorMessage(error, t("products.loadFailed"), locale) }, { status: serverErrorStatus(error) }); }
}

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request); const user = await requireServerRole(request, ["business"]); const body = await request.json() as Record<string, unknown>;
    // The storefront is a paid feature. Enforced here as well as in the UI:
    // hiding a tab stops an honest user, not a crafted request.
    if (!canUseStore(await resolveBusinessPlan(user.uid))) {
      return NextResponse.json({ error: t(STORE_REFUSAL_KEY), planLimitReached: true }, { status: 403 });
    }
    // r28: blank name or SKU is a field error, in the usual `fields` shape.
    const missing = blankRequiredFields({ name: body.name ?? "", sku: body.sku ?? "" }, ["name", "sku"]);
    if (Object.keys(missing).length > 0) return NextResponse.json({ error: t("common.requiredFields"), code: "invalid_fields", fields: missing }, { status: 400 });
    if (invalidProduct(body)) return NextResponse.json({ error: t("products.invalid") }, { status: 400 });
    const row = productRow(body, user.uid, await businessCurrency(user.uid));
    if (!row.name || !row.sku || row.price_minor < 1) return NextResponse.json({ error: t("products.fieldsRequired") }, { status: 400 });
    const { data, error } = await getSupabaseAdmin().from("products").insert(row).select().single();
    if (error?.code === "23505") return NextResponse.json({ error: t("products.duplicate") }, { status: 409 });
    if (error) throw new Error(error.message);
    return NextResponse.json({ product: rowToProduct(data as Record<string, unknown>) }, { status: 201 });
  } catch (error) { return NextResponse.json({ error: publicErrorMessage(error, t("products.createFailed"), locale) }, { status: serverErrorStatus(error) }); }
}

export async function PATCH(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request); const user = await requireServerRole(request, ["business"]); const body = await request.json() as Record<string, unknown>; const id = String(body.id || "");
    if (!isUuid(id)) return NextResponse.json({ error: t("products.notFound") }, { status: 404 });
    // Editing is gated the same way as creating - otherwise a business that
    // drops to Free could still change prices on a shop customers cannot see.
    // Deactivating is deliberately NOT blocked (see the `active:false` escape
    // below) so nobody is trapped with a product they cannot take down.
    if (body.active !== false && !canUseStore(await resolveBusinessPlan(user.uid))) {
      return NextResponse.json({ error: t(STORE_REFUSAL_KEY), planLimitReached: true }, { status: 403 });
    }
    if (body.active === false && Object.keys(body).some(key => key !== "id" && key !== "active") && !canUseStore(await resolveBusinessPlan(user.uid))) {
      return NextResponse.json({ error: t(STORE_REFUSAL_KEY), planLimitReached: true }, { status: 403 });
    }
    // r28: a name or SKU that is sent may not be blank (PATCH stored it empty).
    const missing = blankRequiredFields(body, ["name", "sku"]);
    if (Object.keys(missing).length > 0) return NextResponse.json({ error: t("common.requiredFields"), code: "invalid_fields", fields: missing }, { status: 400 });
    const admin = getSupabaseAdmin();
    const { data: existingRow } = await admin.from("products").select("*").eq("id", id).eq("business_id", user.uid).maybeSingle();
    if (!existingRow) return NextResponse.json({ error: t("products.notFound") }, { status: 404 });
    const existing = rowToProduct(existingRow as Record<string, unknown>);
    const merged = { ...existing, ...body };
    if (merged.kind !== existing.kind || invalidProduct(merged, existing.stockReserved)) {
      return NextResponse.json({ error: t("products.invalid") }, { status: 400 });
    }
    if (existing.kind === "physical" && body.expectedStock !== undefined && body.expectedStock !== existing.stock) {
      return NextResponse.json({ error: t("products.conflict") }, { status: 409 });
    }
    const { stock_reserved: _reserved, ...row } = productRow(merged, user.uid, await businessCurrency(user.uid), existing);
    if (!row.name || !row.sku) return NextResponse.json({ error: t("products.fieldsRequired") }, { status: 400 });
    const { data, error } = await admin.from("products").update(row).eq("id", id).eq("business_id", user.uid)
      .eq("stock", existing.stock).eq("stock_reserved", existing.stockReserved).maybeSingle();
    if (!error && !data) return NextResponse.json({ error: t("products.conflict") }, { status: 409 });
    if (error?.code === "23505") return NextResponse.json({ error: t("products.duplicate") }, { status: 409 });
    if (error) throw new Error(error.message);
    return NextResponse.json({ product: rowToProduct(data as Record<string, unknown>) });
  } catch (error) { return NextResponse.json({ error: publicErrorMessage(error, t("products.updateFailed"), locale) }, { status: serverErrorStatus(error) }); }
}

export async function DELETE(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request); const user = await requireServerRole(request, ["business"]); const id = new URL(request.url).searchParams.get("id") || "";
    if (!isUuid(id)) return NextResponse.json({ error: t("products.notFound") }, { status: 404 });
    const admin = getSupabaseAdmin();
    const { data: existing } = await admin.from("products").select("id").eq("id", id).eq("business_id", user.uid).maybeSingle();
    if (!existing) return NextResponse.json({ error: t("products.notFound") }, { status: 404 });
    const { error } = await admin.from("products").update({ active: false }).eq("id", id);
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true });
  }
  catch (error) { return NextResponse.json({ error: publicErrorMessage(error, t("products.deactivateFailed"), locale) }, { status: serverErrorStatus(error) }); }
}
