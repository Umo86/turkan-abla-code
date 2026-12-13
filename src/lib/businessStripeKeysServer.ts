import "server-only";

import Stripe from "stripe";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { getStripe } from "@/lib/stripeClient";
import {
  OwnKeysError,
  SecretDecryptError,
  connectOwnKeys,
  decryptSecret,
  disconnectOwnKeys,
  isMissingOwnKeysSchema,
  keyRingFromEnv,
  ownCardChargesFromRow,
  ownKeysUsability,
  publicKeysStatus,
  siteStripeMode,
  type KeyCheckStripe,
  type KeysStore,
  type PublicKeysStatus,
  type StoredKeysRow,
  type StripeMode,
} from "@/lib/businessStripeKeys";
import { isOwnKeysLedger, ownKeysAccountOf, ownKeysLedger, refundRoutingFor, requestOptionsFor } from "@/lib/connectRouting";

/**
 * Server half of a business's OWN Stripe keys (r58; rules and crypto in
 * src/lib/businessStripeKeys.ts). Everything that needs the business's key
 * goes through here: no other module decrypts it.
 *
 * Nothing in this file logs, returns or throws a key, a webhook secret or
 * Stripe's raw error text.
 */

const KEYS_COLUMNS =
  "business_id, secret_key_encrypted, publishable_key, stripe_account_id, account_name, account_country, default_currency, charges_enabled, mode, key_kind, secret_key_last4, webhook_secret_encrypted, webhook_endpoint_id, last_checked_at, updated_by";

/** A Stripe client on the business's own key. Never cached across requests. */
export function makeBusinessStripe(secretKey: string): Stripe {
  return new Stripe(secretKey, { maxNetworkRetries: 1, timeout: 20_000 });
}

const makeKeyCheckStripe = (secretKey: string) => makeBusinessStripe(secretKey) as unknown as KeyCheckStripe;

export function ownKeysFeatureOn(): boolean {
  return keyRingFromEnv() !== null;
}

let warnedOff = false;
function warnFeatureOff(): void {
  if (warnedOff) return;
  warnedOff = true;
  console.warn("[own stripe keys] BUSINESS_KEYS_ENCRYPTION_KEY is missing or not 32 bytes (base64): businesses cannot use their own Stripe keys until it is set.");
}

function toRow(data: Record<string, unknown>): StoredKeysRow {
  return {
    business_id: String(data.business_id),
    secret_key_encrypted: String(data.secret_key_encrypted || ""),
    publishable_key: String(data.publishable_key || ""),
    stripe_account_id: String(data.stripe_account_id || ""),
    account_name: (data.account_name as string | null) ?? null,
    account_country: (data.account_country as string | null) ?? null,
    default_currency: (data.default_currency as string | null) ?? null,
    charges_enabled: data.charges_enabled === true,
    mode: data.mode === "live" ? "live" : "test",
    key_kind: data.key_kind === "secret" ? "secret" : "restricted",
    secret_key_last4: String(data.secret_key_last4 || ""),
    webhook_secret_encrypted: (data.webhook_secret_encrypted as string | null) ?? null,
    webhook_endpoint_id: (data.webhook_endpoint_id as string | null) ?? null,
    last_checked_at: String(data.last_checked_at || ""),
    updated_by: (data.updated_by as string | null) ?? null,
  };
}

// ---------------------------------------------------------------------------
// Migration 0069 not applied yet (round 5, G1)
// ---------------------------------------------------------------------------

/**
 * The code can deploy before migration 0069. Every read of the own-keys
 * tables treats "table/column does not exist" as "no own keys" (the app then
 * behaves exactly as before r58: Connect or cash), and remembers it for a
 * minute so the pages do not keep hitting the error.
 */
const SCHEMA_RECHECK_MS = 60_000;
let schemaMissingUntil = 0;
let schemaKnownReady = false;

export function noteOwnKeysSchemaMissing(): void {
  schemaKnownReady = false;
  schemaMissingUntil = Date.now() + SCHEMA_RECHECK_MS;
}

/** True while 0069 was recently found missing (no need to ask again yet). */
export function ownKeysSchemaKnownMissing(): boolean {
  return Date.now() < schemaMissingUntil;
}

let warnedSchema = false;
function warnSchemaMissing(): void {
  noteOwnKeysSchemaMissing();
  if (warnedSchema) return;
  warnedSchema = true;
  console.warn("[own stripe keys] migration 0069 is not applied: own Stripe keys are off until it is (Connect and cash work as before).");
}

/** Is migration 0069 in? (Cached: yes for ever, no for a minute.) */
export async function ownKeysSchemaReady(): Promise<boolean> {
  if (schemaKnownReady) return true;
  if (ownKeysSchemaKnownMissing()) return false;
  const admin = getSupabaseAdmin();
  const [keys, column] = await Promise.all([
    admin.from("business_stripe_keys").select("business_id").limit(1),
    admin.from("businesses").select("own_stripe_charges_enabled").limit(1),
  ]);
  for (const result of [keys, column]) {
    if (result.error) {
      if (isMissingOwnKeysSchema(result.error)) {
        warnSchemaMissing();
        return false;
      }
      throw new Error("Could not read the saved payment keys.");
    }
  }
  schemaKnownReady = true;
  return true;
}

/** The database side of the keys, also keeping businesses.own_stripe_charges_enabled in step. */
export const keysStore: KeysStore = {
  async read(businessId) {
    if (ownKeysSchemaKnownMissing()) return null;
    const { data, error } = await getSupabaseAdmin().from("business_stripe_keys").select(KEYS_COLUMNS).eq("business_id", businessId).maybeSingle();
    if (error) {
      if (isMissingOwnKeysSchema(error)) {
        warnSchemaMissing();
        return null;
      }
      throw new Error("Could not read the saved payment keys.");
    }
    return data ? toRow(data as Record<string, unknown>) : null;
  },
  async write(row) {
    const admin = getSupabaseAdmin();
    const { error } = await admin
      .from("business_stripe_keys")
      .upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: "business_id" });
    if (error) throw new Error("Could not save the payment keys.");
    const { error: flagError } = await admin.from("businesses").update({ own_stripe_charges_enabled: row.charges_enabled }).eq("id", row.business_id);
    if (flagError) throw new Error("Could not save the payment keys.");
  },
  async remove(businessId) {
    const admin = getSupabaseAdmin();
    const { error } = await admin.from("business_stripe_keys").delete().eq("business_id", businessId);
    if (error) throw new Error("Could not remove the payment keys.");
    const { error: flagError } = await admin.from("businesses").update({ own_stripe_charges_enabled: null }).eq("id", businessId);
    if (flagError) throw new Error("Could not remove the payment keys.");
  },
};

/**
 * The public status for the owner's Payouts tab: also whether the saved keys
 * can really be used here (decryptable, this site's mode, feature on) and
 * whether 0069 is in at all ("available soon" before it).
 */
export async function ownKeysStatus(businessId: string): Promise<PublicKeysStatus> {
  const ring = keyRingFromEnv();
  const siteMode = siteStripeMode();
  const available = await ownKeysSchemaReady();
  const row = available ? await keysStore.read(businessId) : null;
  return publicKeysStatus(row, siteMode, ring !== null, { usability: row ? ownKeysUsability(row, ring, siteMode) : undefined, available });
}

/**
 * The customer-facing card state from own keys, for many businesses at once:
 * businessId -> whether its USABLE own keys can take charges. A business
 * missing from the map has no usable own keys (none, feature off, other mode,
 * undecryptable, or 0069 not applied): Connect decides, else cash.
 */
export async function ownCardStates(businessIds: string[]): Promise<Map<string, boolean>> {
  const states = new Map<string, boolean>();
  const ring = keyRingFromEnv();
  const ids = [...new Set(businessIds.filter(Boolean))];
  if (!ring || ids.length === 0 || ownKeysSchemaKnownMissing()) return states;
  const siteMode = siteStripeMode();
  const columns = "business_id, mode, charges_enabled, secret_key_encrypted";
  const admin = getSupabaseAdmin();
  // Few businesses have own keys: past a page of ids, read the (small) table whole.
  const { data, error } =
    ids.length > 100
      ? await admin.from("business_stripe_keys").select(columns)
      : await admin.from("business_stripe_keys").select(columns).in("business_id", ids);
  if (error) {
    if (isMissingOwnKeysSchema(error)) {
      warnSchemaMissing();
      return states;
    }
    throw new Error("Could not read the saved payment keys.");
  }
  const wanted = new Set(ids);
  for (const raw of (data ?? []) as Array<Record<string, unknown>>) {
    const row = { business_id: String(raw.business_id), mode: raw.mode === "live" ? "live" as const : "test" as const, secret_key_encrypted: String(raw.secret_key_encrypted || ""), charges_enabled: raw.charges_enabled === true };
    if (!wanted.has(row.business_id)) continue;
    const charges = ownCardChargesFromRow(row, ring, siteMode);
    if (charges !== null) states.set(row.business_id, charges);
  }
  return states;
}

/**
 * Sets own_stripe_charges_enabled on business rows from the USABLE own keys
 * (G1 + G3): the stored column is never selected, so the app works before
 * 0069, and a key this server cannot use never advertises card payments.
 */
export async function withOwnCardState<R extends { id?: unknown }>(rows: R[]): Promise<Array<R & { own_stripe_charges_enabled: boolean | null }>> {
  const states = await ownCardStates(rows.map((row) => String(row.id ?? "")));
  return rows.map((row) => ({ ...row, own_stripe_charges_enabled: states.get(String(row.id ?? "")) ?? null }));
}

/** The same for one business row (id given separately when not selected). */
export async function withOwnCardStateFor<R extends object>(businessId: string, row: R): Promise<R & { own_stripe_charges_enabled: boolean | null }> {
  const states = await ownCardStates([businessId]);
  return { ...row, own_stripe_charges_enabled: states.get(businessId) ?? null };
}

/** Saves (or replaces) a business's keys after checking them with Stripe. */
export async function saveOwnKeys(input: {
  businessId: string;
  businessCountry: unknown;
  secretKey: unknown;
  publishableKey: unknown;
  actorId: string;
  origin: string;
}): Promise<PublicKeysStatus> {
  const ring = keyRingFromEnv();
  if (!ring) {
    warnFeatureOff();
    throw new OwnKeysError("feature_off");
  }
  // Before migration 0069 nothing could be stored: refuse BEFORE Stripe is
  // asked anything or a webhook endpoint is created in the owner's account.
  if (!(await ownKeysSchemaReady())) throw new OwnKeysError("not_available");
  const base = (process.env.NEXT_PUBLIC_APP_URL || input.origin).replace(/\/+$/, "");
  return connectOwnKeys(
    { ring, siteMode: siteStripeMode(), makeStripe: makeKeyCheckStripe, store: keysStore, webhookUrl: `${base}/api/stripe/business-webhook/${input.businessId}` },
    { businessId: input.businessId, businessCountry: input.businessCountry, secretKey: input.secretKey, publishableKey: input.publishableKey, actorId: input.actorId }
  );
}

/** Owner removes the keys (or the account is deleted): endpoint deleted best effort, values wiped. */
export async function removeOwnKeys(businessId: string): Promise<{ removed: boolean; webhookDeleted: boolean }> {
  const result = await disconnectOwnKeys({ ring: keyRingFromEnv(), makeStripe: makeKeyCheckStripe, store: keysStore }, businessId);
  // The saved-card links into that account are useless without its key.
  await getSupabaseAdmin().from("business_stripe_customers").delete().eq("business_id", businessId);
  return result;
}

export interface OwnKeysClient {
  stripe: Stripe;
  publishableKey: string;
  accountId: string;
  ledger: string;
  mode: StripeMode;
  chargesEnabled: boolean;
}

/**
 * The business's own Stripe client, or null when it has no usable keys here
 * (none saved, feature off, or keys of the other mode than this site).
 */
export async function loadOwnKeys(businessId: string): Promise<OwnKeysClient | null> {
  if (!businessId) return null;
  const row = await keysStore.read(businessId);
  if (!row) return null;
  const ring = keyRingFromEnv();
  if (!ring) {
    warnFeatureOff();
    return null;
  }
  if (row.mode !== siteStripeMode()) return null;
  let secret: string;
  try {
    secret = decryptSecret(row.secret_key_encrypted, ring, businessId, "secret_key");
  } catch (error) {
    // Lost or rotated encryption key (G3): unusable here, never a 500 for a
    // customer - the business falls back to Connect, else cash, and its
    // Payments tab asks the owner to paste the keys again.
    if (error instanceof SecretDecryptError) {
      console.warn("[own stripe keys] saved keys cannot be decrypted on this server (business", businessId, "): the owner must enter them again.");
      return null;
    }
    throw error;
  }
  return {
    stripe: makeBusinessStripe(secret),
    publishableKey: row.publishable_key,
    accountId: row.stripe_account_id,
    ledger: ownKeysLedger(row.stripe_account_id),
    mode: row.mode,
    chargesEnabled: row.charges_enabled,
  };
}

/** True when the business has own keys saved (whether or not usable on this site). False before 0069. */
export async function hasOwnKeysRow(businessId: string): Promise<boolean> {
  return (await keysStore.read(businessId)) !== null;
}

export class OwnKeysUnavailableError extends Error {
  constructor() {
    super("This payment was taken with the business's own Stripe keys, which are no longer connected. Refund or manage it in the Stripe Dashboard.");
    this.name = "OwnKeysUnavailableError";
  }
}

export interface StripeLocation {
  stripe: Stripe;
  requestOptions: { stripeAccount?: string };
  refundParams: { reverse_transfer?: true; refund_application_fee?: true };
}

/**
 * Where to read, cancel or refund a charge recorded with this ledger value
 * (booking_payments / orders stripe_direct_account). An own-keys charge goes
 * back to THIS business's own key - and only if those keys are still for the
 * account the charge was made on; never anywhere else.
 */
export async function stripeForLedger(ledger: unknown, businessId: string | null | undefined): Promise<StripeLocation> {
  if (isOwnKeysLedger(ledger)) {
    const own = businessId ? await loadOwnKeys(String(businessId)) : null;
    if (!own || own.accountId !== ownKeysAccountOf(ledger)) throw new OwnKeysUnavailableError();
    return { stripe: own.stripe, requestOptions: {}, refundParams: {} };
  }
  return { stripe: getStripe(), requestOptions: requestOptionsFor(ledger), refundParams: refundRoutingFor(ledger) };
}

/**
 * Does this ledger value (from a webhook or a success URL) belong to this
 * business? Own keys: the business's saved account. Connect: its account id.
 */
export async function ledgerBelongsToBusiness(businessId: string, ledger: string): Promise<boolean> {
  if (!businessId || !ledger) return false;
  if (isOwnKeysLedger(ledger)) {
    const row = await keysStore.read(businessId);
    return Boolean(row && row.stripe_account_id === ownKeysAccountOf(ledger));
  }
  const { data, error } = await getSupabaseAdmin().from("businesses").select("stripe_connect_account_id").eq("id", businessId).maybeSingle();
  if (error) throw new Error(error.message);
  return data?.stripe_connect_account_id === ledger;
}

/** account.updated from the business's own account: mirror whether it can take charges. */
export async function syncOwnKeysAccount(businessId: string, account: Stripe.Account): Promise<void> {
  const admin = getSupabaseAdmin();
  const { data, error } = await admin
    .from("business_stripe_keys")
    .update({ charges_enabled: account.charges_enabled === true, last_checked_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("business_id", businessId)
    .eq("stripe_account_id", account.id)
    .select("business_id");
  if (error) throw new Error(error.message);
  if (Array.isArray(data) && data.length > 0) {
    const { error: flagError } = await admin.from("businesses").update({ own_stripe_charges_enabled: account.charges_enabled === true }).eq("id", businessId);
    if (flagError) throw new Error(flagError.message);
  }
}

/**
 * Verifies a delivery to /api/stripe/business-webhook/[businessId] with that
 * business's own signing secret, then RE-READS the event from Stripe with the
 * business's key. The owner can see the signing secret in their Dashboard,
 * so a signature alone could be forged by them; an event that Stripe itself
 * returns from their account cannot.
 */
export async function verifyBusinessWebhook(
  businessId: string,
  payload: string,
  signature: string
): Promise<{ event: Stripe.Event; own: OwnKeysClient } | null> {
  const row = await keysStore.read(businessId);
  const ring = keyRingFromEnv();
  if (!row || !ring || !row.webhook_secret_encrypted) return null;
  let webhookSecret: string;
  try {
    webhookSecret = decryptSecret(row.webhook_secret_encrypted, ring, businessId, "webhook_secret");
  } catch {
    return null;
  }
  let signed: Stripe.Event;
  try {
    signed = Stripe.webhooks.constructEvent(payload, signature, webhookSecret);
  } catch {
    return null;
  }
  const own = await loadOwnKeys(businessId);
  if (!own) return null;
  let event: Stripe.Event;
  try {
    event = await own.stripe.events.retrieve(signed.id);
  } catch (error) {
    // Stripe says this account has no such event (signed for another
    // account): refuse (400), do not invite retries. Anything else throws.
    if ((error as { statusCode?: unknown })?.statusCode === 404) return null;
    throw error;
  }
  if (event.type !== signed.type) return null;
  return { event, own };
}

/**
 * The customer's Stripe Customer INSIDE this business's own account (cards
 * saved there for no-show fees). Created on first use. Keyed by business AND
 * account, so a card is never looked up under another business or account.
 */
export async function ownKeysCustomerFor(
  own: OwnKeysClient,
  businessId: string,
  profile: { id: string; email?: string | null },
  create: boolean
): Promise<string | null> {
  const admin = getSupabaseAdmin();
  const { data } = await admin
    .from("business_stripe_customers")
    .select("stripe_customer_id")
    .eq("business_id", businessId)
    .eq("stripe_account_id", own.accountId)
    .eq("profile_id", profile.id)
    .maybeSingle();
  if (data?.stripe_customer_id) return String(data.stripe_customer_id);
  if (!create) return null;
  const customer = await own.stripe.customers.create(
    { email: profile.email || undefined, metadata: { turkanAblaProfileId: profile.id, businessId } },
    { idempotencyKey: `own-customer-${businessId}-${own.accountId}-${profile.id}` }
  );
  const { error } = await admin
    .from("business_stripe_customers")
    .upsert({ business_id: businessId, stripe_account_id: own.accountId, profile_id: profile.id, stripe_customer_id: customer.id }, { onConflict: "business_id,stripe_account_id,profile_id" });
  if (error) throw new Error(error.message);
  return customer.id;
}

/**
 * A deleted CUSTOMER: her Stripe Customers in businesses' own accounts are
 * deleted (best effort, with each business's key) and the links removed.
 */
export async function deleteCustomerOwnKeyCustomers(profileId: string): Promise<void> {
  const admin = getSupabaseAdmin();
  const { data } = await admin.from("business_stripe_customers").select("business_id, stripe_account_id, stripe_customer_id").eq("profile_id", profileId);
  for (const link of (data ?? []) as Array<{ business_id: string; stripe_account_id: string; stripe_customer_id: string }>) {
    try {
      const own = await loadOwnKeys(link.business_id);
      if (own && own.accountId === link.stripe_account_id) await own.stripe.customers.del(link.stripe_customer_id);
    } catch {
      console.warn("[account delete] a saved card in a business's own Stripe account could not be removed (business", link.business_id, ")");
    }
  }
  await admin.from("business_stripe_customers").delete().eq("profile_id", profileId);
}
