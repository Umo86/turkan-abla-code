import { NextResponse } from "next/server";
import { businessCurrency } from "@/lib/entitlements";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { rowToShippingSettings } from "@/lib/commerceRows";
import { requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { normalizeCurrency } from "@/lib/markets";

// Backed by public.shipping_settings (was Firestore users/{uid}/settings/shipping).

export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    const user = await requireServerRole(request, ["business"]);
    const { data, error } = await getSupabaseAdmin().from("shipping_settings").select("*").eq("business_id", user.uid).maybeSingle();
    if (error) throw new Error(error.message);
    return NextResponse.json({ shippingSettings: data ? rowToShippingSettings(data as Record<string, unknown>) : null });
  } catch (error) { return NextResponse.json({ error: publicErrorMessage(error, t("shipping.loadFailed"), localeFromRequest(request)) }, { status: serverErrorStatus(error) }); }
}

export async function PUT(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request); const user = await requireServerRole(request, ["business"]); const body = await request.json() as Record<string, unknown>;
    const countries = Array.isArray(body.supportedCountries) ? body.supportedCountries.filter((country) => country === "GB" || country === "TR") : [];
    const row = {
      business_id: user.uid,
      // The business's market currency, not the client's (see /api/services).
      currency: normalizeCurrency(await businessCurrency(user.uid)),
      collection_enabled: body.collectionEnabled === true,
      shipping_enabled: body.shippingEnabled === true,
      supported_countries: countries,
      flat_rate_minor: Math.max(0, Math.floor(Number(body.flatRateMinor) || 0)),
      free_shipping_threshold_minor: body.freeShippingThresholdMinor === null || body.freeShippingThresholdMinor === "" ? null : Math.max(0, Math.floor(Number(body.freeShippingThresholdMinor) || 0)),
      extra: { schemaVersion: 1 },
    };
    if (!row.collection_enabled && !row.shipping_enabled) return NextResponse.json({ error: t("shipping.enableOne") }, { status: 400 });
    const { data, error } = await getSupabaseAdmin().from("shipping_settings").upsert(row, { onConflict: "business_id" }).select().single();
    if (error) throw new Error(error.message);
    return NextResponse.json({ shippingSettings: rowToShippingSettings(data as Record<string, unknown>) });
  } catch (error) { return NextResponse.json({ error: publicErrorMessage(error, t("shipping.saveFailed"), localeFromRequest(request)) }, { status: serverErrorStatus(error) }); }
}
