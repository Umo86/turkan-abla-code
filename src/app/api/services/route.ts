import { NextResponse } from "next/server";
import { SERVICE_MAX_MINUTES, SERVICE_MIN_MINUTES, serviceDurationProblem, servicePriceProblem, type ServiceValueField } from "@/lib/serviceValidation";
import { businessCurrency } from "@/lib/entitlements";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import type { DeliveryMode, Service, SupportedCurrency } from "@/lib/commerceTypes";
import { sanitizeText } from "@/lib/validation";
import { sanitizeDepositConfig, NO_DEPOSIT } from "@/lib/deposits";
import { syncMatchingProfileServices } from "@/lib/servicesServer";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { blankRequiredFields } from "@/lib/businessFields";
import { normalizeCurrency } from "@/lib/markets";

/**
 * The business service catalogue, backed by `public.services`.
 *
 * Ported from Firestore `users/{businessId}/services`. That split was the
 * reason a business could finish onboarding - which writes the Supabase
 * `services` table - and then find the dashboard's Services tab completely
 * empty, because this route was reading a different database.
 *
 * Column mapping (see supabase/migrations/0001_initial_schema.sql:125-140):
 * the wire format is camelCase with `priceMinor` in MINOR units, and the table
 * stores snake_case with `price_minor`. Fields with no column - schemaVersion,
 * createdAt and updatedAt - live in `extra`.
 *
 * This route is now the ONLY writer of the service catalogue: onboarding
 * collects categories, not priced services. Every successful write therefore
 * also refreshes `businesses.matching_profile.services`, which is what
 * recommendations.ts filters on and what the public business card reads - see
 * syncMatchingProfileServices for why that copy exists at all.
 */

const allowedModes = new Set<DeliveryMode>(["physical", "mobile", "online"]);

type ServiceRow = {
  id: string;
  business_id: string;
  category: string | null;
  name: string;
  duration_minutes: number;
  price_minor: number;
  currency: string;
  delivery_modes: unknown;
  lead_time_hours: number;
  active: boolean;
  staff_ids: unknown;
  extra: Record<string, unknown> | null;
};

/** 400 with field errors for a bad price or length, or null when fine. */
function serviceValueErrors(
  body: Record<string, unknown>,
  t: (key: "services.invalidPrice" | "services.zeroPrice" | "services.invalidDuration", vars?: Record<string, string | number>) => string,
  check: { price: boolean; duration: boolean }
): NextResponse | null {
  const fields: Partial<Record<ServiceValueField, string>> = {};
  const price = check.price ? servicePriceProblem(body.priceMinor, body.free) : null;
  if (price === "invalid") fields.price = t("services.invalidPrice");
  if (price === "zero") fields.price = t("services.zeroPrice");
  if (check.duration && serviceDurationProblem(body.durationMinutes)) {
    fields.duration = t("services.invalidDuration", { min: SERVICE_MIN_MINUTES, max: SERVICE_MAX_MINUTES });
  }
  if (Object.keys(fields).length === 0) return null;
  return NextResponse.json({ error: fields.price || fields.duration, code: "service_invalid", fields }, { status: 400 });
}

/** Row -> the camelCase shape every existing caller already expects. */
function rowToService(row: ServiceRow): Service {
  const extra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Record<string, unknown>;
  return {
    schemaVersion: 1,
    id: row.id,
    businessId: row.business_id,
    category: row.category ?? "",
    name: row.name,
    durationMinutes: Number(row.duration_minutes) || 0,
    priceMinor: Number(row.price_minor) || 0,
    currency: (normalizeCurrency(row.currency)) as SupportedCurrency,
    deliveryModes: Array.isArray(row.delivery_modes) ? (row.delivery_modes as DeliveryMode[]) : [],
    leadTimeHours: Number(row.lead_time_hours) || 0,
    active: row.active !== false,
    staffIds: Array.isArray(row.staff_ids) ? (row.staff_ids as string[]) : [],
    // Deposit lives in extra (no column); absent on services made before the
    // feature, so a missing value reads as "no deposit".
    deposit: extra.deposit ? sanitizeDepositConfig(extra.deposit) : { ...NO_DEPOSIT },
    // "This service is free": the only way a price of 0 is accepted (QA H5).
    free: extra.free === true,
    createdAt: Number(extra.createdAt) || 0,
    updatedAt: Number(extra.updatedAt) || 0,
  };
}

/** Validates and clamps a client payload into an insertable row. */
function serviceRow(
  body: Record<string, unknown>,
  businessId: string,
  marketCurrency: string,
  baseExtra: Record<string, unknown> = {}
) {
  const now = Date.now();
  const modes = Array.isArray(body.deliveryModes)
    ? body.deliveryModes.filter((mode): mode is DeliveryMode => allowedModes.has(mode as DeliveryMode))
    : [];
  const staffIds = Array.isArray(body.staffIds)
    ? [...new Set(body.staffIds.filter((value): value is string => typeof value === "string"))].slice(0, 100)
    : [];

  return {
    business_id: businessId,
    category: sanitizeText(String(body.category ?? ""), 80),
    name: sanitizeText(String(body.name ?? ""), 120),
    duration_minutes: Math.min(720, Math.max(5, Math.round(Number(body.durationMinutes) || 0))),
    price_minor: Math.min(100_000_000, Math.max(0, Math.round(Number(body.priceMinor) || 0))),
    // The business's MARKET currency, never the client's choice: a GBP price
    // on an EU business (or lira on a UK one) would be charged in the wrong
    // currency or refused at checkout.
    currency: normalizeCurrency(marketCurrency),
    delivery_modes: modes,
    lead_time_hours: Math.min(2160, Math.max(0, Math.round(Number(body.leadTimeHours) || 0))),
    active: body.active !== false,
    staff_ids: staffIds,
    // Deposit config, validated/clamped. Only written when the client sends
    // the key, so a partial PATCH cannot silently clear a deposit.
    extra: {
      ...baseExtra,
      schemaVersion: 1,
      ...("deposit" in body ? { deposit: sanitizeDepositConfig(body.deposit) } : {}),
      ...("free" in body ? { free: body.free === true } : {}),
      createdAt: Number(baseExtra.createdAt) || now,
      updatedAt: now,
    },
  };
}

export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    const user = await requireServerRole(request, ["business", "staff"]);
    // Staff read their employer's catalogue, not their own.
    const businessId = user.role === "business" ? user.uid : String(user.profile.businessId || "");
    if (!businessId) return NextResponse.json({ services: [] });

    const { data, error } = await getSupabaseAdmin()
      .from("services")
      .select("*")
      .eq("business_id", businessId)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);

    return NextResponse.json({ services: ((data ?? []) as ServiceRow[]).map(rowToService) });
  } catch (error) {
    return NextResponse.json(
      { error: publicErrorMessage(error, t("services.loadFailed"), locale) },
      { status: serverErrorStatus(error) }
    );
  }
}

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    // Staff can add their OWN services too (the owner asked for both): a
    // staff-created service is forced to staff_ids = [self], so it is bookable
    // only with them and never changes anyone else's menu or prices.
    const user = await requireServerRole(request, ["business", "staff"]);
    const isStaff = user.role === "staff";
    const businessId = isStaff ? String(user.profile.businessId || "") : user.uid;
    if (!businessId) {
      return NextResponse.json({ error: t("common.noBusinessLink") }, { status: 400 });
    }
    const body = (await request.json()) as Record<string, unknown>;
    // r28: the name and category are required: missing or blank is a field error.
    const missing = blankRequiredFields({ name: body.name ?? "", category: body.category ?? "" }, ["name", "category"]);
    if (Object.keys(missing).length > 0) return NextResponse.json({ error: t("common.requiredFields"), code: "invalid_fields", fields: missing }, { status: 400 });
    // Price and length are checked, never coerced (QA H5).
    const invalid = serviceValueErrors(body, t, { price: true, duration: true });
    if (invalid) return invalid;

    const row = serviceRow(body, businessId, await businessCurrency(businessId));
    if (isStaff) row.staff_ids = [user.uid];
    if (!row.category || !row.name || row.delivery_modes.length === 0) {
      return NextResponse.json({ error: t("services.fieldsRequired") }, { status: 400 });
    }

    const { data, error } = await getSupabaseAdmin().from("services").insert(row).select("*").single();
    if (error) throw new Error(error.message);

    // Best-effort: the service is already saved, and a stale searchable copy is
    // a far smaller problem than telling the business their save failed.
    await syncMatchingProfileServices(businessId).catch((caught) => console.error("matching profile sync failed:", caught));

    return NextResponse.json({ service: rowToService(data as ServiceRow) }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: publicErrorMessage(error, t("services.createFailed"), locale) },
      { status: serverErrorStatus(error) }
    );
  }
}

export async function PATCH(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business", "staff"]);
    const isStaff = user.role === "staff";
    const businessId = isStaff ? String(user.profile.businessId || "") : user.uid;
    if (!businessId) {
      return NextResponse.json({ error: t("common.noBusinessLink") }, { status: 400 });
    }
    const body = (await request.json()) as Record<string, unknown>;
    const id = String(body.id || "");
    if (!id) return NextResponse.json({ error: t("services.idRequired") }, { status: 400 });

    const admin = getSupabaseAdmin();
    // Scoped to the caller's own business, so an owner cannot edit someone
    // else's service by guessing an id.
    const { data: existing, error: readError } = await admin
      .from("services")
      .select("*")
      .eq("id", id)
      .eq("business_id", businessId)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!existing) return NextResponse.json({ error: t("services.notFound") }, { status: 404 });

    const current = existing as ServiceRow;
    // Staff may only touch services that are theirs ALONE. Shared services and
    // the owner's menu (empty staff_ids = everyone) stay owner-managed - a
    // stylist must not be able to reprice the whole salon.
    if (isStaff) {
      const owners = Array.isArray(current.staff_ids) ? (current.staff_ids as string[]) : [];
      if (!(owners.length === 1 && owners[0] === user.uid)) {
        return NextResponse.json(
          { error: t("services.ownOnly") },
          { status: 403 }
        );
      }
    }

    // r28: a name that is sent may not be blank (PATCH used to store an
    // empty name). The category is not judged here: rows from before it was
    // required must stay editable.
    const missing = blankRequiredFields(body, ["name"]);
    if (Object.keys(missing).length > 0) return NextResponse.json({ error: t("common.requiredFields"), code: "invalid_fields", fields: missing }, { status: 400 });

    // Only a CHANGED price or length is checked, so an older service (say a
    // £0 one from before the free option) can still be switched off (QA H5).
    const priceChanged = "priceMinor" in body && Number(body.priceMinor) !== Number(current.price_minor);
    const freeChanged = "free" in body && (body.free === true) !== ((current.extra as Record<string, unknown> | null)?.free === true);
    const durationChanged = "durationMinutes" in body && Number(body.durationMinutes) !== Number(current.duration_minutes);
    const invalid = serviceValueErrors(
      { ...rowToService(current), ...body },
      t,
      { price: priceChanged || freeChanged, duration: durationChanged }
    );
    if (invalid) return invalid;

    const baseExtra = (current.extra && typeof current.extra === "object" ? current.extra : {}) as Record<string, unknown>;
    // Merge over the existing row so a partial PATCH does not blank fields.
    const merged = serviceRow({ ...rowToService(current), ...body }, businessId, await businessCurrency(businessId), baseExtra);
    if (isStaff) merged.staff_ids = [user.uid];

    const { data, error } = await admin
      .from("services")
      .update(merged)
      .eq("id", id)
      .eq("business_id", businessId)
      .select("*")
      .single();
    if (error) throw new Error(error.message);

    await syncMatchingProfileServices(businessId).catch((caught) => console.error("matching profile sync failed:", caught));

    return NextResponse.json({ service: rowToService(data as ServiceRow) });
  } catch (error) {
    return NextResponse.json(
      { error: publicErrorMessage(error, t("services.updateFailed"), locale) },
      { status: serverErrorStatus(error) }
    );
  }
}
