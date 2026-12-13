import "server-only";

import type Stripe from "stripe";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { getStripe } from "@/lib/stripeClient";
import { getEmailFrom, getResend } from "@/lib/resendServer";
import { getOrCreateStripeCustomer } from "@/lib/subscriptionsServer";
import { STRIPE_SETUP_SERVICE, STRIPE_SETUP_SERVICE_PURPOSE, isStripeSetupPrice, stripeSetupPriceId } from "@/lib/billingCatalogue";
import { isLocalContactVerificationBypassEnabled } from "@/lib/localEnvironment";
import { normalizePhone } from "@/lib/crm/core";
import { isMissingOwnKeysSchema } from "@/lib/businessStripeKeys";

/**
 * r58: the paid "We set up Stripe for you" service (£9 one-off).
 *
 * Bought with a Checkout Session on the PLATFORM Stripe account (getStripe()
 * - never a business's own key or Connect). The platform webhook records the
 * paid session in public.stripe_setup_requests (unique per session, so a
 * redelivery records nothing twice), emails the owner a confirmation and
 * tells the team. The admin panel lists the requests and marks them done.
 */

export interface SetupRequestSummary {
  id: string;
  status: "open" | "done";
  paidAt: string | null;
}

export async function openSetupRequest(businessId: string): Promise<SetupRequestSummary | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("stripe_setup_requests")
    .select("id, status, paid_at")
    .eq("business_id", businessId)
    .eq("status", "open")
    .order("paid_at", { ascending: false })
    .limit(1);
  // Before migration 0069: no requests can exist.
  if (error && isMissingOwnKeysSchema(error)) return null;
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) && data.length > 0 ? (data[0] as Record<string, unknown>) : null;
  return row ? { id: String(row.id), status: "open", paidAt: (row.paid_at as string | null) ?? null } : null;
}

export class SetupServiceUnavailableError extends Error {
  constructor() {
    super("The Stripe set-up service is not available right now.");
    this.name = "SetupServiceUnavailableError";
  }
}

/**
 * Is the configured Price really the one-time GBP 9.00 one? Asked of Stripe
 * and cached (10 minutes when it is, 1 minute when it is not), so the £9
 * banner is only shown when the button can actually work (round 5, G9).
 */
let priceCheck: { priceId: string; usable: boolean; until: number } | null = null;

export async function setupPriceUsable(): Promise<boolean> {
  const priceId = stripeSetupPriceId();
  if (!priceId) return false;
  if (priceCheck && priceCheck.priceId === priceId && Date.now() < priceCheck.until) return priceCheck.usable;
  let usable = false;
  try {
    usable = isStripeSetupPrice(await getStripe().prices.retrieve(priceId));
  } catch {
    usable = false;
  }
  if (!usable) console.error("[stripe setup service] STRIPE_PRICE_STRIPE_SETUP is not an active one-time GBP 9.00 price (or Stripe is unreachable).");
  priceCheck = { priceId, usable, until: Date.now() + (usable ? 10 * 60_000 : 60_000) };
  return usable;
}

/** The test seam for the cache above. */
export function forgetSetupPriceCheck(): void {
  priceCheck = null;
}

/**
 * An unpaid £9 Checkout this business already has open, if any: opening a
 * second one (another tab) would let the owner pay twice (G9). Stripe is the
 * record of open sessions, so nothing extra is stored.
 */
async function openSetupSession(stripe: Stripe, customer: string, businessId: string): Promise<string | null> {
  const open = await stripe.checkout.sessions.list({ customer, status: "open", limit: 20 });
  for (const session of open.data ?? []) {
    if (session.metadata?.purpose === STRIPE_SETUP_SERVICE_PURPOSE && session.metadata?.businessId === businessId && session.url) return session.url;
  }
  return null;
}

/** Starts the £9 Checkout on the platform account (or reopens the one already open). Returns its URL. */
export async function startSetupCheckout(input: { businessId: string; email: string; origin: string; locale: string }): Promise<string> {
  const priceId = stripeSetupPriceId();
  if (!priceId) throw new SetupServiceUnavailableError();
  const stripe = getStripe();
  // The Price must really be the one-time GBP 9.00 one (a mis-set env var
  // must not charge the owner something else).
  forgetSetupPriceCheck();
  if (!(await setupPriceUsable())) throw new SetupServiceUnavailableError();
  const customer = await getOrCreateStripeCustomer(input.businessId, input.email);
  const already = await openSetupSession(stripe, customer, input.businessId);
  if (already) return already;
  // Checkout pre-fills the phone from the Customer: give it the business's
  // saved number (best effort - the owner can change it on the page).
  const { data: business } = await getSupabaseAdmin().from("businesses").select("business_phone, matching_profile").eq("id", input.businessId).maybeSingle();
  const country = String(((business?.matching_profile ?? {}) as Record<string, unknown>).country || "GB");
  const savedPhone = normalizePhone(business?.business_phone, country);
  if (savedPhone) await stripe.customers.update(customer, { phone: savedPhone }).catch(() => undefined);
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer,
    line_items: [{ price: priceId, quantity: 1 }],
    // A number to call for the set-up (Stripe makes it required when on).
    phone_number_collection: { enabled: true },
    success_url: `${input.origin}/dashboard?tab=payouts&setup=paid`,
    cancel_url: `${input.origin}/dashboard?tab=payouts&setup=cancelled`,
    metadata: {
      purpose: STRIPE_SETUP_SERVICE_PURPOSE,
      businessId: input.businessId,
      contactEmail: input.email.slice(0, 200),
      locale: input.locale === "tr" ? "tr" : "en",
    },
  });
  if (!session.url) throw new SetupServiceUnavailableError();
  return session.url;
}

function ownerEmail(locale: string, businessName: string, phone: string | null): { subject: string; text: string } {
  if (locale === "tr") {
    return {
      subject: "Stripe kurulumu: talebinizi aldık",
      text: [
        "Merhaba,",
        "",
        `Stripe kurulum hizmeti için ödemeniz alındı (£9, tek seferlik) - ${businessName || "işletmeniz"} için.`,
        phone
          ? `1 iş günü içinde sizi ${phone} numarasından arayacağız ya da e-posta göndereceğiz. Kurulumu birlikte yapacağız: doğru izinlerle anahtarı oluşturup Turkan Abla'ya bağlayacağız.`
          : "1 iş günü içinde size e-posta ile ulaşıp kurulumu birlikte yapacağız: doğru izinlerle anahtarı oluşturup Turkan Abla'ya bağlayacağız.",
        "",
        "Turkan Abla",
      ].join("\n"),
    };
  }
  return {
    subject: "Stripe set-up: we have your request",
    text: [
      "Hello,",
      "",
      `Thank you - your payment for the Stripe set-up service (£9, one-off) for ${businessName || "your business"} has been received.`,
      phone
        ? `We'll call you on ${phone} or email you within 1 working day to set this up: we create the key with the right permissions and connect it for you.`
        : "We'll email you within 1 working day to set this up: we create the key with the right permissions and connect it for you.",
      "",
      "Turkan Abla",
    ].join("\n"),
  };
}

function teamAddress(): string | null {
  const direct = String(process.env.STRIPE_SETUP_NOTIFY_EMAIL || "").trim();
  if (direct) return direct;
  const admins = String(process.env.ADMIN_EMAILS || "").split(",").map((value) => value.trim()).filter(Boolean);
  return admins[0] || null;
}

/** The phone Checkout collected, as E.164 (or null). Server-only data. */
export function setupContactPhone(session: Pick<Stripe.Checkout.Session, "customer_details">): string | null {
  return normalizePhone(session.customer_details?.phone, "GB") || null;
}

/**
 * checkout.session.completed (platform) for the set-up service. Idempotent:
 * the row is unique per session, and only the call that inserted it emails.
 */
export async function recordSetupPayment(session: Stripe.Checkout.Session): Promise<boolean> {
  if (session.payment_status !== "paid") return false;
  const businessId = String(session.metadata?.businessId || "");
  if (!/^[0-9a-f-]{36}$/i.test(businessId)) {
    console.warn("[stripe setup service] paid session without a business:", session.id);
    return false;
  }
  if ((session.amount_total ?? 0) < STRIPE_SETUP_SERVICE.priceMinor || String(session.currency || "").toLowerCase() !== STRIPE_SETUP_SERVICE.currency) {
    console.warn("[stripe setup service] paid session with an unexpected amount:", session.id);
    return false;
  }
  const admin = getSupabaseAdmin();
  // Paid twice (two Checkouts opened before either was paid): the second
  // payment is refunded on the platform account and not recorded (G9).
  const { data: openRows, error: openError } = await admin
    .from("stripe_setup_requests")
    .select("stripe_session_id")
    .eq("business_id", businessId)
    .eq("status", "open")
    .limit(5);
  if (openError) throw new Error(openError.message);
  const otherOpen = ((openRows ?? []) as Array<{ stripe_session_id?: unknown }>).some((row) => row.stripe_session_id && row.stripe_session_id !== session.id);
  if (otherOpen) {
    const paymentIntent = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
    if (paymentIntent) {
      try {
        await getStripe().refunds.create(
          { payment_intent: paymentIntent, metadata: { reason: "stripe_setup_service_duplicate", businessId } },
          { idempotencyKey: `stripe-setup-duplicate-refund-${session.id}` }
        );
      } catch (error) {
        // A redelivery after the idempotency key expired (24 h): Stripe says
        // it is already refunded - done, not a webhook failure to retry.
        if ((error as { code?: unknown })?.code !== "charge_already_refunded") throw error;
      }
    }
    console.warn("[stripe setup service] second paid set-up request refunded:", session.id);
    return false;
  }
  const contactEmail = String(session.metadata?.contactEmail || session.customer_details?.email || "").slice(0, 200) || null;
  const locale = session.metadata?.locale === "tr" ? "tr" : "en";
  const contactPhone = setupContactPhone(session);
  const { data, error } = await admin
    .from("stripe_setup_requests")
    .upsert(
      {
        business_id: businessId,
        stripe_session_id: session.id,
        amount_minor: session.amount_total ?? STRIPE_SETUP_SERVICE.priceMinor,
        currency: STRIPE_SETUP_SERVICE.currency,
        contact_email: contactEmail,
        contact_phone: contactPhone,
        locale,
        status: "open",
      },
      { onConflict: "stripe_session_id", ignoreDuplicates: true }
    )
    .select("id");
  if (error) throw new Error(error.message);
  const inserted = Array.isArray(data) && data.length > 0;
  if (!inserted) return false;

  const { data: business } = await admin.from("businesses").select("business_name, company_name").eq("id", businessId).maybeSingle();
  const businessName = String(business?.business_name || business?.company_name || "");
  if (isLocalContactVerificationBypassEnabled()) return true;
  try {
    if (contactEmail) {
      const mail = ownerEmail(locale, businessName, contactPhone);
      await getResend().emails.send({ from: `Turkan Abla <${getEmailFrom()}>`, to: contactEmail, subject: mail.subject, text: mail.text });
    }
  } catch {
    console.error("[stripe setup service] owner confirmation email failed:", session.id);
  }
  try {
    const team = teamAddress();
    if (team) {
      await getResend().emails.send({
        from: `Turkan Abla <${getEmailFrom()}>`,
        to: team,
        subject: `Stripe set-up paid: ${businessName || businessId}`,
        text: [
          `Business: ${businessName || "-"} (${businessId})`,
          `Contact email: ${contactEmail || "-"}`,
          `Phone: ${contactPhone || "-"}`,
          `Language: ${locale}`,
          `Paid: £${((session.amount_total ?? 0) / 100).toFixed(2)}`,
          "Open /gs -> Stripe set-up to mark it done.",
        ].join("\n"),
      });
    }
  } catch {
    console.error("[stripe setup service] team notification failed:", session.id);
  }
  return true;
}

export interface AdminSetupRequest {
  id: string;
  businessId: string;
  businessName: string;
  contactEmail: string;
  contactPhone: string;
  paidAt: string | null;
  amountMinor: number;
  status: "open" | "done";
  doneAt: string | null;
}

export async function listSetupRequests(): Promise<AdminSetupRequest[]> {
  const admin = getSupabaseAdmin();
  const { data, error } = await admin
    .from("stripe_setup_requests")
    .select("id, business_id, contact_email, contact_phone, paid_at, amount_minor, status, done_at")
    .order("paid_at", { ascending: false })
    .limit(500);
  if (error && isMissingOwnKeysSchema(error)) return [];
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const ids = [...new Set(rows.map((row) => String(row.business_id)))];
  const names = new Map<string, string>();
  if (ids.length > 0) {
    const { data: businesses } = await admin.from("businesses").select("id, business_name, company_name").in("id", ids);
    for (const b of (businesses ?? []) as Array<Record<string, unknown>>) names.set(String(b.id), String(b.business_name || b.company_name || ""));
  }
  return rows.map((row) => ({
    id: String(row.id),
    businessId: String(row.business_id),
    businessName: names.get(String(row.business_id)) || "",
    contactEmail: String(row.contact_email || ""),
    contactPhone: /^\+[1-9]\d{6,14}$/.test(String(row.contact_phone || "")) ? String(row.contact_phone) : "",
    paidAt: (row.paid_at as string | null) ?? null,
    amountMinor: Number(row.amount_minor || 0),
    status: row.status === "done" ? "done" : "open",
    doneAt: (row.done_at as string | null) ?? null,
  }));
}

export async function markSetupRequest(id: string, status: "open" | "done", adminUid: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from("stripe_setup_requests")
    .update(status === "done" ? { status, done_at: new Date().toISOString(), done_by: adminUid } : { status, done_at: null, done_by: null })
    .eq("id", id)
    .select("id");
  if (error) throw new Error(error.message);
  return Array.isArray(data) && data.length > 0;
}
