import { createClient } from "@/utils/supabase/client";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";

// Relative, extension-explicit imports: the i18n layer is deliberately
// alias-free so node --test can type-strip it, and nothing here may reach for
// LocaleContext - this module is called from client components AND plain node.
import type { Locale } from "./i18n/config.ts";
import { DEFAULT_LOCALE } from "./i18n/config.ts";
import { translate } from "./i18n/t.ts";
import { formatDateTime } from "./i18n/format.ts";
import { catalogueMessages } from "./i18n/messages/catalogue.ts";

export type VoucherStatus = "valid" | "redeemed" | "expired";

export interface Voucher {
  id: string;
  offerId: string;
  offerTitle: string;
  businessId: string;
  businessName: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  code: string;
  amountPaid: number;
  /** Charge currency (GBP/EUR); present on freshly issued vouchers. */
  currency?: string;
  originalPrice: number;
  status: VoucherStatus;
  stripeSessionId: string;
  purchasedAt: number;
  expiresAt: string | null;
  redeemedAt?: number;
  sessionsTotal?: number; // set when purchased from a "package" (session bundle) offer
  sessionsRemaining?: number; // decremented on each redemption; voucher only flips to "redeemed" at 0
}

function mapVoucher(row: Record<string, unknown>): Voucher {
  return {
    id: String(row.id),
    offerId: String(row.offer_id ?? ""),
    offerTitle: String(row.offer_title ?? ""),
    businessId: String(row.business_id ?? ""),
    businessName: String(row.business_name ?? ""),
    customerId: String(row.customer_id ?? ""),
    customerName: String(row.customer_name ?? ""),
    customerEmail: String(row.customer_email ?? ""),
    code: String(row.code ?? ""),
    amountPaid: Number(row.amount_paid ?? 0),
    originalPrice: Number(row.original_price ?? 0),
    status: (row.status as VoucherStatus) ?? "valid",
    stripeSessionId: String(row.stripe_session_id ?? ""),
    purchasedAt: Number(row.purchased_at ?? 0),
    expiresAt: (row.expires_at as string) ?? null,
    redeemedAt: row.redeemed_at ? Number(row.redeemed_at) : undefined,
    sessionsTotal: row.sessions_total != null ? Number(row.sessions_total) : undefined,
    sessionsRemaining: row.sessions_remaining != null ? Number(row.sessions_remaining) : undefined,
  };
}

export async function fetchVouchersForCustomer(customerId: string): Promise<Voucher[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("vouchers")
    .select("*")
    .eq("customer_id", customerId)
    .order("purchased_at", { ascending: false });
  if (error) throw new Error(error.message);
  const vouchers = (data ?? []).map(mapVoucher);
  // vouchers has no currency column, so the amount a customer paid would always
  // read as pounds. The offer it came from carries the currency; offers that are
  // no longer publicly readable (expired) simply keep the sterling default.
  const offerIds = [...new Set(vouchers.map((v) => v.offerId).filter(Boolean))];
  if (offerIds.length > 0) {
    const { data: offers } = await supabase.from("special_offers").select("id, currency").in("id", offerIds);
    const currencyByOffer = new Map((offers ?? []).map((o) => [String(o.id), String(o.currency || "")]));
    for (const voucher of vouchers) {
      const currency = currencyByOffer.get(voucher.offerId);
      if (currency) voucher.currency = currency.toUpperCase();
    }
  }
  return vouchers;
}

// Redeems a voucher code at the given business. RLS restricts vouchers to their
// owning business, so this can only ever redeem the caller's own business's
// vouchers.
//
// `locale` only affects the thrown messages, which are shown to the owner
// verbatim; it defaults to English so a node test or a server caller needs no
// argument. Note that `toUpperCase()` here is deliberately locale-INVARIANT:
// the code is compared as data (see the warning in src/lib/locations.ts).
export async function redeemVoucherByCode(
  code: string,
  locale: Locale = DEFAULT_LOCALE
): Promise<Voucher> {
  const t = (key: keyof typeof catalogueMessages.en, vars?: Record<string, string>) =>
    translate(catalogueMessages, locale, key, vars);
  const normalizedCode = code.trim().toUpperCase();

  // Server route (/api/vouchers/redeem), not the browser RPC: it lets staff
  // with an active seat redeem too (L9), and does the same single
  // conditional UPDATE, so two scans of one code can never both redeem it.
  const token = await getSupabaseAccessToken();
  const response = await fetch("/api/vouchers/redeem", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader().catch(() => ({}))) },
    body: JSON.stringify({ code: normalizedCode }),
  });
  const result = (await response.json().catch(() => ({}))) as { voucher?: Record<string, unknown>; reason?: string; redeemedAt?: number; error?: string };
  if (response.ok && result.voucher) return mapVoucher(result.voucher);
  if (result.reason === "voucher_already_redeemed") {
    const millis = Number(result.redeemedAt) || Date.now();
    throw new Error(t("voucherLib.alreadyRedeemed", { date: formatDateTime(locale, new Date(millis)) }));
  }
  if (result.reason === "voucher_expired") throw new Error(t("voucherLib.expired"));
  if (result.reason === "voucher_not_found" || result.reason === "voucher_not_redeemable") throw new Error(t("voucherLib.notFound"));
  throw new Error(result.error || t("voucherLib.notFound"));
}
