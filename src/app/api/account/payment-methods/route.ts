import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import {
  cardAvailableInCountry,
  checkPaymentMethodsChoice,
  choicesForCountry,
  effectivePaymentMethodsForRow,
} from "@/lib/paymentMethods";
import { normalizeCountry } from "@/lib/markets";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { withOwnCardStateFor } from "@/lib/businessStripeKeysServer";

/**
 * "How will your customers pay?" - the owner's own setting
 * (businesses.payment_methods, migration 0064; rules in src/lib/paymentMethods.ts).
 *
 * GET  -> the choice, what this country allows, and whether card payments
 *         are actually on (Stripe connected and able to take charges).
 * POST { paymentMethods: "cash" | "card" | "both" } -> saves it.
 *
 * Written with the service role from the caller's OWN row (id = verified
 * uid): browsers have no write grant on businesses (0024), so this route is
 * the only way the owner changes it. Card is refused where Stripe accounts do
 * not exist (Turkey). Choosing card does not connect anything by itself - the
 * owner connects their own Stripe account from the Payouts tab - and until
 * that account can take charges, customers simply pay at the salon.
 */

async function readRow(uid: string) {
  const { data, error } = await getSupabaseAdmin()
    .from("businesses")
    .select("payment_methods, matching_profile, stripe_connect_account_id, stripe_connect_charges_enabled")
    .eq("id", uid)
    .maybeSingle();
  if (error) throw new Error(error.message);
  // Own keys' card state from the USABLE saved keys (G1/G3).
  return data ? withOwnCardStateFor(uid, data) : null;
}

function view(row: NonNullable<Awaited<ReturnType<typeof readRow>>>) {
  const country = normalizeCountry(((row.matching_profile ?? {}) as Record<string, unknown>).country);
  const effective = effectivePaymentMethodsForRow(row);
  return {
    paymentMethods: effective.choice,
    country,
    cardAvailable: cardAvailableInCountry(country),
    choices: choicesForCountry(country),
    stripeConnected: Boolean(row.stripe_connect_account_id),
    cardReady: effective.card,
    cardPending: effective.cardPending,
  };
}

export async function GET(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    const row = await readRow(user.uid);
    if (!row) return NextResponse.json({ error: t("common.businessNotFound") }, { status: 404 });
    return NextResponse.json(view(row));
  } catch (error) {
    return NextResponse.json({ error: publicErrorMessage(error, t("paymentMethods.loadFailed"), localeFromRequest(request)) }, { status: serverErrorStatus(error) });
  }
}

export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`payment-methods:${user.uid}`, 30, 60 * 60 * 1000);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const row = await readRow(user.uid);
    if (!row) return NextResponse.json({ error: t("common.businessNotFound") }, { status: 404 });

    const country = ((row.matching_profile ?? {}) as Record<string, unknown>).country;
    const check = checkPaymentMethodsChoice(body.paymentMethods, country);
    if (!check.ok) {
      return NextResponse.json(
        { error: t(check.code === "card_unavailable" ? "paymentMethods.cardUnavailable" : "paymentMethods.invalid"), code: check.code },
        { status: 400 }
      );
    }
    const { error } = await getSupabaseAdmin().from("businesses").update({ payment_methods: check.value }).eq("id", user.uid);
    if (error) throw new Error(error.message);
    return NextResponse.json(view({ ...row, payment_methods: check.value }));
  } catch (error) {
    return NextResponse.json({ error: publicErrorMessage(error, t("paymentMethods.saveFailed"), localeFromRequest(request)) }, { status: serverErrorStatus(error) });
  }
}
