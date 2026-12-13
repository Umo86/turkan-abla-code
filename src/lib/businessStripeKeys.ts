/**
 * A business's OWN Stripe API keys (r58) - the pure half.
 *
 * A business owner can paste their own Stripe secret key (a restricted key is
 * recommended) and publishable key. Card payments for that business's
 * bookings, deposits, no-show fees, shop orders, gift cards and deals are
 * then made with THEIR key, straight into THEIR Stripe account. Stripe
 * Connect stays as the second option; precedence is own keys > Connect >
 * cash only (choosePaymentRoute).
 *
 * Platform billing (Silver/Gold plans, search boost, placements, SMS/email
 * packs) never touches these keys: it always uses the platform key
 * (src/lib/stripeClient.ts).
 *
 * Secrets at rest: the secret key and the webhook signing secret are stored
 * ONLY encrypted (AES-256-GCM, a random 12-byte IV per value, the 16-byte tag
 * kept, the business id and field name bound in as additional data so a
 * ciphertext cannot be moved to another business or column). Stored as
 * "v1:<iv>:<tag>:<ciphertext>" (base64url). The 32-byte key comes from the
 * BUSINESS_KEYS_ENCRYPTION_KEY env var (base64). Without it the feature is
 * OFF - nothing is ever stored in plain text. Rotation: put the new key in
 * BUSINESS_KEYS_ENCRYPTION_KEY and the old one in
 * BUSINESS_KEYS_ENCRYPTION_KEY_PREVIOUS; values decrypt with either, and are
 * re-encrypted with the new key the next time they are saved.
 *
 * Test keys (the design choice): the mode of the keys must match the SITE.
 * The live site accepts live keys only; a preview / local site accepts test
 * keys only (siteStripeMode). So a production booking can never be "paid"
 * with a test key (no real money would move while the booking looked paid),
 * and a preview deployment - which may run on a copy of production data -
 * can never take real money. A stored row whose mode does not match the site
 * is ignored (the business falls back to Connect, else cash).
 *
 * Dependency-free apart from node:crypto, for `node --test`.
 */

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { STRIPE_CONNECT_COUNTRY_CODES, marketOf, normalizeCountry, stripeCurrency, takesOnlinePayments } from "./markets.ts";

// ---------------------------------------------------------------------------
// Encryption
// ---------------------------------------------------------------------------

export const ENCRYPTION_FORMAT_VERSION = "v1";
export const ENCRYPTION_ENV = "BUSINESS_KEYS_ENCRYPTION_KEY";
export const ENCRYPTION_ENV_PREVIOUS = "BUSINESS_KEYS_ENCRYPTION_KEY_PREVIOUS";

export type SecretField = "secret_key" | "webhook_secret";

export interface KeyRing {
  current: Buffer;
  previous: Buffer | null;
}

/** A base64 env value that decodes to exactly 32 bytes, or null. */
export function parseEncryptionKey(value: unknown): Buffer | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || /REPLACE_WITH/i.test(trimmed)) return null;
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(trimmed)) return null;
  const bytes = Buffer.from(trimmed.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  return bytes.length === 32 ? bytes : null;
}

/** The key ring from the environment, or null when the feature is off. */
export function keyRingFromEnv(env: Record<string, string | undefined> = process.env): KeyRing | null {
  const current = parseEncryptionKey(env[ENCRYPTION_ENV]);
  if (!current) return null;
  return { current, previous: parseEncryptionKey(env[ENCRYPTION_ENV_PREVIOUS]) };
}

function aad(businessId: string, field: SecretField): Buffer {
  return Buffer.from(`business_stripe_keys:${businessId}:${field}`, "utf8");
}

const b64url = (buffer: Buffer) => buffer.toString("base64url");

/** Encrypts one secret value for one business and column. */
export function encryptSecret(plaintext: string, key: Buffer, businessId: string, field: SecretField): string {
  if (!plaintext) throw new Error("Nothing to encrypt.");
  if (key.length !== 32) throw new Error("The encryption key must be 32 bytes.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad(businessId, field));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENCRYPTION_FORMAT_VERSION}:${b64url(iv)}:${b64url(tag)}:${b64url(ciphertext)}`;
}

export class SecretDecryptError extends Error {
  constructor() {
    // Deliberately says nothing about the value.
    super("A stored payment key could not be read. The owner must enter the keys again.");
    this.name = "SecretDecryptError";
  }
}

function decryptWith(key: Buffer, iv: Buffer, tag: Buffer, ciphertext: Buffer, extra: Buffer): string | null {
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(extra);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** Decrypts a stored value. Any tampering (or the wrong business/field) throws. */
export function decryptSecret(stored: unknown, ring: KeyRing, businessId: string, field: SecretField): string {
  if (typeof stored !== "string") throw new SecretDecryptError();
  const parts = stored.split(":");
  if (parts.length !== 4 || parts[0] !== ENCRYPTION_FORMAT_VERSION) throw new SecretDecryptError();
  const [, ivText, tagText, ctText] = parts;
  const iv = Buffer.from(ivText, "base64url");
  const tag = Buffer.from(tagText, "base64url");
  const ciphertext = Buffer.from(ctText, "base64url");
  if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0) throw new SecretDecryptError();
  const extra = aad(businessId, field);
  for (const key of [ring.current, ring.previous]) {
    if (!key) continue;
    const plain = decryptWith(key, iv, tag, ciphertext, extra);
    if (plain !== null) return plain;
  }
  throw new SecretDecryptError();
}

/** True for a value in the stored encrypted format (never a raw key). */
export function looksEncrypted(value: unknown): boolean {
  return typeof value === "string" && /^v1:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]+$/.test(value);
}

// ---------------------------------------------------------------------------
// Key formats and the site's mode
// ---------------------------------------------------------------------------

export type StripeMode = "live" | "test";
export type SecretKeyKind = "secret" | "restricted";

const SECRET_RE = /^(sk|rk)_(live|test)_[0-9A-Za-z]{16,255}$/;
const PUBLISHABLE_RE = /^pk_(live|test)_[0-9A-Za-z]{16,255}$/;

export function classifySecretKey(value: string): { kind: SecretKeyKind; mode: StripeMode } | null {
  const match = SECRET_RE.exec(value);
  if (!match) return null;
  return { kind: match[1] === "rk" ? "restricted" : "secret", mode: match[2] as StripeMode };
}

export function classifyPublishableKey(value: string): { mode: StripeMode } | null {
  const match = PUBLISHABLE_RE.exec(value);
  return match ? { mode: match[1] as StripeMode } : null;
}

/** The last four characters of a key: all the browser is ever shown of it. */
export function last4(value: string): string {
  return value.slice(-4);
}

/**
 * Newer Stripe keys carry the account they belong to right after the mode
 * prefix ("sk_live_51<account>..."), so a secret and a publishable key of
 * the same account share that fragment. Only used to REFUSE an obvious
 * mismatch: keys without the fragment are not judged here.
 */
export function accountFragment(key: string): string | null {
  const match = /^(?:sk|rk|pk)_(?:live|test)_5(1[0-9A-Za-z]{15})/.exec(key);
  return match ? match[1] : null;
}

/**
 * The mode a business's keys must be in on this deployment. The production
 * site takes real money only; anything else (Vercel previews, local) takes
 * test keys only. A live PLATFORM key outside Vercel production (a self-hosted
 * live site) also counts as live.
 */
export function siteStripeMode(env: Record<string, string | undefined> = process.env): StripeMode {
  if (env.VERCEL_ENV === "production") return "live";
  if (env.VERCEL_ENV === "preview" || env.VERCEL_ENV === "development") return "test";
  const platformKey = String(env.STRIPE_SECRET_KEY || "");
  return /^(sk|rk)_live_/.test(platformKey) ? "live" : "test";
}

// ---------------------------------------------------------------------------
// Error codes the API returns (the UI translates them; never Stripe's text)
// ---------------------------------------------------------------------------

export const OWN_KEYS_ERROR_CODES = [
  "feature_off",
  "not_available",
  "secret_missing",
  "secret_format",
  "secret_is_publishable",
  "publishable_missing",
  "publishable_format",
  "publishable_is_secret",
  "mode_mismatch",
  "test_key_on_live_site",
  "live_key_on_test_site",
  "keys_different_accounts",
  "key_invalid",
  "missing_permission",
  "charges_disabled",
  "country_not_supported",
  "currency_mismatch",
  "business_cash_only",
  "stripe_unreachable",
  "webhook_failed",
  "not_connected",
] as const;
export type OwnKeysErrorCode = (typeof OWN_KEYS_ERROR_CODES)[number];

export class OwnKeysError extends Error {
  readonly code: OwnKeysErrorCode;
  /** For missing_permission: the Stripe permission's readable name. */
  readonly permission: string | null;
  constructor(code: OwnKeysErrorCode, permission: string | null = null) {
    super(`own_keys:${code}`);
    this.name = "OwnKeysError";
    this.code = code;
    this.permission = permission;
  }
}

/** Format checks on what the owner pasted, before Stripe is called. */
export function checkPastedKeys(input: { secretKey: unknown; publishableKey: unknown; siteMode: StripeMode }):
  | { ok: true; secretKey: string; publishableKey: string; kind: SecretKeyKind; mode: StripeMode }
  | { ok: false; code: OwnKeysErrorCode } {
  const secretKey = typeof input.secretKey === "string" ? input.secretKey.trim() : "";
  const publishableKey = typeof input.publishableKey === "string" ? input.publishableKey.trim() : "";
  if (!secretKey) return { ok: false, code: "secret_missing" };
  if (PUBLISHABLE_RE.test(secretKey)) return { ok: false, code: "secret_is_publishable" };
  const secret = classifySecretKey(secretKey);
  if (!secret) return { ok: false, code: "secret_format" };
  if (!publishableKey) return { ok: false, code: "publishable_missing" };
  if (SECRET_RE.test(publishableKey)) return { ok: false, code: "publishable_is_secret" };
  const publishable = classifyPublishableKey(publishableKey);
  if (!publishable) return { ok: false, code: "publishable_format" };
  if (secret.mode !== publishable.mode) return { ok: false, code: "mode_mismatch" };
  if (secret.mode !== input.siteMode) {
    return { ok: false, code: secret.mode === "test" ? "test_key_on_live_site" : "live_key_on_test_site" };
  }
  const a = accountFragment(secretKey);
  const b = accountFragment(publishableKey);
  if (a && b && a !== b) return { ok: false, code: "keys_different_accounts" };
  return { ok: true, secretKey, publishableKey, kind: secret.kind, mode: secret.mode };
}

// ---------------------------------------------------------------------------
// What the restricted key must allow - derived from the calls the code makes
// ---------------------------------------------------------------------------

export interface RequiredPermission {
  /** As it is named in the Stripe Dashboard's restricted-key form. */
  resource: string;
  access: "Read" | "Write";
  /** Why the site needs it (EN; the UI translates the resource list itself). */
  usedFor: string;
}

export const REQUIRED_PERMISSIONS: readonly RequiredPermission[] = [
  { resource: "PaymentIntents", access: "Write", usedFor: "deposits, full payments and no-show fees" },
  { resource: "SetupIntents", access: "Write", usedFor: "saving a customer's card for a no-show fee" },
  { resource: "Customers", access: "Write", usedFor: "keeping a saved card with the customer" },
  { resource: "PaymentMethods", access: "Read", usedFor: "finding the saved card for a no-show fee" },
  // Stripe's permissions reference puts refunds under the Charges permission
  // (GET /v1/refunds = charge_read, POST /v1/refunds/{id} = charge_write):
  // the restricted-key form has no separate Refunds row to tick.
  { resource: "Charges", access: "Write", usedFor: "refunds and cancellations, and reading refunds back" },
  { resource: "Checkout Sessions", access: "Write", usedFor: "shop orders, gift cards and deals" },
  { resource: "Coupons", access: "Write", usedFor: "gift card and loyalty discounts in the shop" },
  { resource: "Events", access: "Read", usedFor: "checking each payment update really came from Stripe" },
  { resource: "Webhook Endpoints", access: "Write", usedFor: "telling the site when a payment succeeds" },
  { resource: "Account", access: "Read", usedFor: "checking the account can take payments" },
];

/** A parameter no Stripe endpoint knows: a probe is refused AFTER the permission check, creating nothing. */
export const PROBE_PARAM = "turkan_abla_permission_probe";

/** The webhook events the payment code acts on (mirrors the Connect webhook). */
export const BUSINESS_WEBHOOK_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
  "payment_intent.processing",
  "payment_intent.succeeded",
  "payment_intent.payment_failed",
  "payment_intent.canceled",
  "charge.refunded",
  "charge.refund.updated",
  "account.updated",
] as const;

/** "rak_payment_intent_write" -> "Payment Intent: Write". */
export function permissionLabel(rak: string): string {
  const parts = rak.replace(/^rak_/, "").split("_").filter(Boolean);
  if (parts.length === 0) return rak;
  const last = parts[parts.length - 1];
  const access = last === "write" ? "Write" : last === "read" ? "Read" : "";
  const nameParts = access ? parts.slice(0, -1) : parts;
  const name = nameParts.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
  return access ? `${name}: ${access}` : name;
}

/**
 * Stripe's permission ids (rak_...) -> the row name in the restricted-key
 * form, as REQUIRED_PERMISSIONS lists it (round 5, G10): refunds sit under
 * Charges, webhooks under Webhook Endpoints.
 */
const RAK_RESOURCES: Array<[RegExp, string]> = [
  [/^rak_payment_intent_/, "PaymentIntents"],
  [/^rak_setup_intent_/, "SetupIntents"],
  [/^rak_customer_/, "Customers"],
  [/^rak_payment_method_/, "PaymentMethods"],
  [/^rak_(charge|refund)_/, "Charges"],
  [/^rak_checkout_session_/, "Checkout Sessions"],
  [/^rak_coupon_/, "Coupons"],
  [/^rak_event_/, "Events"],
  [/^rak_webhook(_endpoint)?_/, "Webhook Endpoints"],
  [/^rak_account_/, "Account"],
];

/** "rak_refund_write" -> "Charges: Write" (the permission list's own words); unknown ids are spelled out. */
export function requiredPermissionLabel(rak: string): string {
  const id = rak.toLowerCase();
  const resource = RAK_RESOURCES.find(([pattern]) => pattern.test(id))?.[1];
  if (!resource) return permissionLabel(id);
  return `${resource}: ${id.endsWith("_write") ? "Write" : "Read"}`;
}

/** The permission named in a Stripe permission error message, if any. */
export function permissionFromStripeMessage(message: unknown): string | null {
  const match = /'(rak_[a-z0-9_]+)'/i.exec(typeof message === "string" ? message : "");
  return match ? requiredPermissionLabel(match[1]) : null;
}

type StripeishError = { type?: unknown; statusCode?: unknown; code?: unknown; message?: unknown };

/** How a Stripe error from a key check is answered. Never echoes Stripe's text. */
export function classifyStripeError(error: unknown, fallbackPermission: string): OwnKeysError | "permitted" {
  const e = (error ?? {}) as StripeishError;
  const type = String(e.type || "");
  const status = Number(e.statusCode || 0);
  if (type === "StripePermissionError" || status === 403) {
    return new OwnKeysError("missing_permission", permissionFromStripeMessage(e.message) ?? fallbackPermission);
  }
  if (type === "StripeAuthenticationError" || status === 401) return new OwnKeysError("key_invalid");
  // A parameter error (400) happens after the permission check passed. A 404
  // is NOT a pass: on a create/list call it means the endpoint itself was not
  // found, so the real call would fail too - refuse rather than say OK.
  if (status === 404) return new OwnKeysError("stripe_unreachable");
  if (type === "StripeInvalidRequestError" || status === 400) return "permitted";
  return new OwnKeysError("stripe_unreachable");
}

// ---------------------------------------------------------------------------
// The minimal Stripe surface the key check uses (a fake in tests)
// ---------------------------------------------------------------------------

export interface StripeAccountLike {
  id: string;
  charges_enabled?: boolean | null;
  country?: string | null;
  default_currency?: string | null;
  business_profile?: { name?: string | null } | null;
  settings?: { dashboard?: { display_name?: string | null } | null } | null;
}

type AnyCreate = (params: Record<string, unknown>) => Promise<unknown>;
type AnyList = (params: Record<string, unknown>) => Promise<unknown>;

export interface KeyCheckStripe {
  accounts: { retrieve: () => Promise<StripeAccountLike> };
  paymentIntents: { create: AnyCreate };
  setupIntents: { create: AnyCreate };
  customers: { create: AnyCreate };
  paymentMethods: { list: AnyList };
  charges: { list: AnyList };
  refunds: { create: AnyCreate };
  checkout: { sessions: { create: AnyCreate } };
  coupons: { create: AnyCreate };
  events: { list: AnyList };
  webhookEndpoints: {
    create: (params: { url: string; enabled_events: string[]; description?: string; metadata?: Record<string, string> }) => Promise<{ id: string; secret?: string | null }>;
    del: (id: string) => Promise<unknown>;
  };
}

/** Checks an account can take this business's card payments. */
export function evaluateAccount(account: StripeAccountLike, businessCountry: unknown): OwnKeysErrorCode | null {
  if (!takesOnlinePayments(businessCountry)) return "business_cash_only";
  const country = normalizeCountry(account.country);
  if (!STRIPE_CONNECT_COUNTRY_CODES.includes(country)) return "country_not_supported";
  const expected = stripeCurrency(marketOf(businessCountry).bookingCurrency);
  if (String(account.default_currency || "").toLowerCase() !== expected) return "currency_mismatch";
  if (account.charges_enabled !== true) return "charges_disabled";
  return null;
}

export function accountDisplayName(account: StripeAccountLike): string | null {
  const name = account.settings?.dashboard?.display_name || account.business_profile?.name || "";
  return name ? String(name).slice(0, 120) : null;
}

/** Every probe: [permission label, call]. Each must be REFUSED for a bad parameter, never succeed. */
function permissionProbes(stripe: KeyCheckStripe): Array<[string, () => Promise<unknown>]> {
  const probe = { [PROBE_PARAM]: "1" };
  return [
    ["PaymentIntents: Write", () => stripe.paymentIntents.create(probe)],
    ["SetupIntents: Write", () => stripe.setupIntents.create(probe)],
    ["Customers: Write", () => stripe.customers.create(probe)],
    ["PaymentMethods: Read", () => stripe.paymentMethods.list({ limit: 1 })],
    ["Charges: Read", () => stripe.charges.list({ limit: 1 })],
    ["Charges: Write", () => stripe.refunds.create(probe)],
    ["Checkout Sessions: Write", () => stripe.checkout.sessions.create(probe)],
    ["Coupons: Write", () => stripe.coupons.create(probe)],
    ["Events: Read", () => stripe.events.list({ limit: 1 })],
  ];
}

export interface VerifiedKeys {
  accountId: string;
  accountName: string | null;
  accountCountry: string;
  defaultCurrency: string;
  chargesEnabled: boolean;
}

/**
 * Asks Stripe, with the owner's key, whether these keys can run this
 * business's payments. Creates nothing (the write checks are refused by
 * Stripe for an unknown parameter, which only happens once the permission
 * check has passed). Throws OwnKeysError.
 */
export async function verifyKeysWithStripe(stripe: KeyCheckStripe, input: { businessCountry: unknown; publishableKey: string }): Promise<VerifiedKeys> {
  let account: StripeAccountLike;
  try {
    account = await stripe.accounts.retrieve();
  } catch (error) {
    const outcome = classifyStripeError(error, "Account: Read");
    throw outcome === "permitted" ? new OwnKeysError("stripe_unreachable") : outcome;
  }
  if (!account || typeof account.id !== "string" || !account.id.startsWith("acct_")) throw new OwnKeysError("stripe_unreachable");
  const problem = evaluateAccount(account, input.businessCountry);
  if (problem) throw new OwnKeysError(problem);
  // (The publishable key's account is compared with the secret key's in
  // checkPastedKeys. Stripe offers no read with a publishable key that would
  // name its account without creating something, so that is as far as the
  // check goes; a mismatch that slips through fails at the first payment.)
  void input.publishableKey;

  for (const [label, call] of permissionProbes(stripe)) {
    try {
      await call();
    } catch (error) {
      const outcome = classifyStripeError(error, label);
      if (outcome !== "permitted") throw outcome;
    }
  }
  return {
    accountId: account.id,
    accountName: accountDisplayName(account),
    accountCountry: normalizeCountry(account.country),
    defaultCurrency: String(account.default_currency || "").toLowerCase(),
    chargesEnabled: account.charges_enabled === true,
  };
}

// ---------------------------------------------------------------------------
// Connect / disconnect flows (storage and Stripe injected)
// ---------------------------------------------------------------------------

/** A stored row (column names as in migration 0069). */
export interface StoredKeysRow {
  business_id: string;
  secret_key_encrypted: string;
  publishable_key: string;
  stripe_account_id: string;
  account_name: string | null;
  account_country: string | null;
  default_currency: string | null;
  charges_enabled: boolean;
  mode: StripeMode;
  key_kind: SecretKeyKind;
  secret_key_last4: string;
  webhook_secret_encrypted: string | null;
  webhook_endpoint_id: string | null;
  last_checked_at: string;
  updated_by: string | null;
}

export interface KeysStore {
  read(businessId: string): Promise<StoredKeysRow | null>;
  write(row: StoredKeysRow): Promise<void>;
  remove(businessId: string): Promise<void>;
}

export interface ConnectDeps {
  ring: KeyRing | null;
  siteMode: StripeMode;
  makeStripe: (secretKey: string) => KeyCheckStripe;
  store: KeysStore;
  /** The absolute URL Stripe will post this business's events to. */
  webhookUrl: string;
  now?: () => Date;
}

/** Best-effort removal of a stored row's webhook endpoint, with ITS key. */
export async function deleteStoredWebhook(row: StoredKeysRow | null, ring: KeyRing | null, makeStripe: (secretKey: string) => KeyCheckStripe): Promise<boolean> {
  if (!row?.webhook_endpoint_id || !ring) return false;
  try {
    const secret = decryptSecret(row.secret_key_encrypted, ring, row.business_id, "secret_key");
    await makeStripe(secret).webhookEndpoints.del(row.webhook_endpoint_id);
    return true;
  } catch {
    // Already gone, key revoked, Stripe down: the stored values are wiped anyway.
    return false;
  }
}

/**
 * Validates the pasted keys with Stripe, creates the webhook endpoint in the
 * owner's account, stores everything (secrets encrypted) and removes the
 * endpoint of any keys this replaces. Returns the PUBLIC status only.
 */
export async function connectOwnKeys(
  deps: ConnectDeps,
  input: { businessId: string; businessCountry: unknown; secretKey: unknown; publishableKey: unknown; actorId: string | null }
): Promise<PublicKeysStatus> {
  if (!deps.ring) throw new OwnKeysError("feature_off");
  const pasted = checkPastedKeys({ secretKey: input.secretKey, publishableKey: input.publishableKey, siteMode: deps.siteMode });
  if (!pasted.ok) throw new OwnKeysError(pasted.code);

  const stripe = deps.makeStripe(pasted.secretKey);
  const verified = await verifyKeysWithStripe(stripe, { businessCountry: input.businessCountry, publishableKey: pasted.publishableKey });

  // Read the keys this replaces BEFORE anything is created in the owner's
  // account: a database error here leaves nothing behind (G7).
  const previous = await deps.store.read(input.businessId);

  let endpoint: { id: string; secret?: string | null };
  try {
    endpoint = await stripe.webhookEndpoints.create({
      url: deps.webhookUrl,
      enabled_events: [...BUSINESS_WEBHOOK_EVENTS],
      description: "Turkan Abla bookings and shop payments",
      metadata: { businessId: input.businessId, source: "turkan-abla" },
    });
  } catch (error) {
    const outcome = classifyStripeError(error, "Webhook Endpoints: Write");
    throw outcome === "permitted" ? new OwnKeysError("webhook_failed") : outcome;
  }
  if (!endpoint?.id || typeof endpoint.secret !== "string" || !endpoint.secret.startsWith("whsec_")) {
    await stripe.webhookEndpoints.del(endpoint?.id ?? "").catch(() => undefined);
    throw new OwnKeysError("webhook_failed");
  }

  // From here on, ANY failure (encryption, the database) deletes the new
  // endpoint (best effort) before answering: never an orphan in the owner's account.
  let row: StoredKeysRow;
  try {
    row = {
      business_id: input.businessId,
      secret_key_encrypted: encryptSecret(pasted.secretKey, deps.ring.current, input.businessId, "secret_key"),
      publishable_key: pasted.publishableKey,
      stripe_account_id: verified.accountId,
      account_name: verified.accountName,
      account_country: verified.accountCountry,
      default_currency: verified.defaultCurrency,
      charges_enabled: verified.chargesEnabled,
      mode: pasted.mode,
      key_kind: pasted.kind,
      secret_key_last4: last4(pasted.secretKey),
      webhook_secret_encrypted: encryptSecret(endpoint.secret, deps.ring.current, input.businessId, "webhook_secret"),
      webhook_endpoint_id: endpoint.id,
      last_checked_at: (deps.now?.() ?? new Date()).toISOString(),
      updated_by: input.actorId,
    };
    await deps.store.write(row);
  } catch (error) {
    await Promise.resolve()
      .then(() => stripe.webhookEndpoints.del(endpoint.id))
      .catch(() => undefined);
    throw error;
  }
  // Replaced keys: their endpoint goes (best effort, with the OLD key).
  if (previous && previous.webhook_endpoint_id && previous.webhook_endpoint_id !== endpoint.id) {
    await deleteStoredWebhook(previous, deps.ring, deps.makeStripe);
  }
  return publicKeysStatus(row, deps.siteMode, true);
}

/** Removes the keys: endpoint deleted (best effort), every stored value wiped. */
export async function disconnectOwnKeys(
  deps: { ring: KeyRing | null; makeStripe: (secretKey: string) => KeyCheckStripe; store: KeysStore },
  businessId: string
): Promise<{ removed: boolean; webhookDeleted: boolean }> {
  const row = await deps.store.read(businessId);
  if (!row) return { removed: false, webhookDeleted: false };
  const webhookDeleted = await deleteStoredWebhook(row, deps.ring, deps.makeStripe);
  await deps.store.remove(businessId);
  return { removed: true, webhookDeleted };
}

// ---------------------------------------------------------------------------
// What the browser may see
// ---------------------------------------------------------------------------

export interface PublicKeysStatus {
  connected: boolean;
  featureOn: boolean;
  /** live/test, last 4 of the secret key, account id + name, readiness. */
  mode: StripeMode | null;
  keyKind: SecretKeyKind | null;
  last4: string | null;
  accountId: string | null;
  accountName: string | null;
  chargesEnabled: boolean;
  webhookOk: boolean;
  /** The stored keys' mode is not this site's mode: they are not used here. */
  modeMismatch: boolean;
  /** The stored key cannot be decrypted on this server: paste the keys again. */
  needsReentry: boolean;
  /** Saved keys are used for card payments here right now (and can take charges). */
  usable: boolean;
  /** Migration 0069 is in: the feature can be offered at all ("available soon" otherwise). */
  available: boolean;
  siteMode: StripeMode;
}

/** ALLOW-LIST of what leaves the server. Secrets cannot be in here by construction. */
export function publicKeysStatus(
  row: StoredKeysRow | null,
  siteMode: StripeMode,
  featureOn: boolean,
  extra: { usability?: OwnKeysUsability; available?: boolean } = {}
): PublicKeysStatus {
  const available = extra.available !== false;
  if (!row) {
    return { connected: false, featureOn, mode: null, keyKind: null, last4: null, accountId: null, accountName: null, chargesEnabled: false, webhookOk: false, modeMismatch: false, needsReentry: false, usable: false, available, siteMode };
  }
  // Without a ring the caller cannot tell; a row just written is usable.
  const usability: OwnKeysUsability = extra.usability ?? (!featureOn ? "feature_off" : row.mode !== siteMode ? "mode_mismatch" : "usable");
  const last = /^[0-9A-Za-z]{4}$/.test(row.secret_key_last4) ? row.secret_key_last4 : null;
  return {
    connected: true,
    featureOn,
    mode: row.mode === "live" ? "live" : "test",
    keyKind: row.key_kind === "restricted" ? "restricted" : "secret",
    last4: last,
    accountId: /^acct_[0-9A-Za-z]+$/.test(row.stripe_account_id) ? row.stripe_account_id : null,
    accountName: row.account_name ? String(row.account_name).slice(0, 120) : null,
    chargesEnabled: row.charges_enabled === true,
    webhookOk: Boolean(row.webhook_endpoint_id && row.webhook_secret_encrypted),
    modeMismatch: row.mode !== siteMode,
    needsReentry: usability === "undecryptable",
    usable: usability === "usable" && row.charges_enabled === true,
    available,
    siteMode,
  };
}

// ---------------------------------------------------------------------------
// Can stored keys be used HERE? (round 5, G1 / G3)
// ---------------------------------------------------------------------------

/**
 * Is this database error "migration 0069 is not applied yet"? The tables
 * (business_stripe_keys, business_stripe_customers, stripe_setup_requests)
 * or the businesses.own_stripe_charges_enabled column do not exist, or
 * PostgREST's schema cache has not got them. The app then behaves as before
 * r58: no own keys anywhere, Connect / cash as they were.
 */
export function isMissingOwnKeysSchema(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  const text = typeof message === "string" ? message : "";
  const aboutOwnKeys = /business_stripe_keys|business_stripe_customers|stripe_setup_requests|own_stripe_charges_enabled/i.test(text);
  // 42P01 undefined_table, 42703 undefined_column, PGRST205 table not in the
  // schema cache, PGRST204 column not in the schema cache.
  if (code === "42P01" || code === "42703" || code === "PGRST205" || code === "PGRST204") return aboutOwnKeys || !text;
  return aboutOwnKeys && /does not exist|schema cache|could not find/i.test(text);
}

/**
 *   usable         the keys work on this deployment
 *   feature_off    BUSINESS_KEYS_ENCRYPTION_KEY missing / not 32 bytes
 *   mode_mismatch  live keys on a test site, or test keys on the live site
 *   undecryptable  the encryption key was lost or rotated without _PREVIOUS:
 *                  the owner must paste the keys again
 */
export type OwnKeysUsability = "usable" | "feature_off" | "mode_mismatch" | "undecryptable";

export function ownKeysUsability(
  row: Pick<StoredKeysRow, "business_id" | "mode" | "secret_key_encrypted">,
  ring: KeyRing | null,
  siteMode: StripeMode
): OwnKeysUsability {
  if (!ring) return "feature_off";
  if (row.mode !== siteMode) return "mode_mismatch";
  try {
    decryptSecret(row.secret_key_encrypted, ring, row.business_id, "secret_key");
    return "usable";
  } catch {
    return "undecryptable";
  }
}

/**
 * What a business's card route looks like from its own keys, for the
 * customer-facing "pay by card" decision: null when there are no USABLE own
 * keys (then Connect decides, else cash), otherwise whether Stripe says the
 * account can take charges. Never the stored flag alone.
 */
export function ownCardChargesFromRow(
  row: Pick<StoredKeysRow, "business_id" | "mode" | "secret_key_encrypted" | "charges_enabled"> | null | undefined,
  ring: KeyRing | null,
  siteMode: StripeMode
): boolean | null {
  if (!row) return null;
  return ownKeysUsability(row, ring, siteMode) === "usable" ? row.charges_enabled === true : null;
}

// ---------------------------------------------------------------------------
// Precedence: own keys > Connect > cash only
// ---------------------------------------------------------------------------

export type PaymentRoute = "own_keys" | "connect" | "cash";

export function choosePaymentRoute(input: {
  ownKeys: { present: boolean; featureOn: boolean; mode: StripeMode | null; siteMode: StripeMode } | null;
  connect: { accountId: string | null } | null;
}): PaymentRoute {
  const own = input.ownKeys;
  // Saved own keys win - when they can be used on this deployment at all.
  if (own?.present && own.featureOn && own.mode === own.siteMode) return "own_keys";
  if (input.connect?.accountId) return "connect";
  return "cash";
}

/**
 * The code for a refusal that is not an OwnKeysError (round 5, G5): the
 * browser translates it. Too many attempts is not "sign in again".
 */
export function requestRefusalCode(status: number): "too_many_requests" | "forbidden" | "auth" | "failed" {
  if (status === 429) return "too_many_requests";
  if (status === 403) return "forbidden";
  if (status === 401) return "auth";
  return "failed";
}

/** Defence for logs and errors: masks anything shaped like a Stripe secret. */
export function redactSecrets(text: string): string {
  return text
    .replace(/\b(sk|rk)_(live|test)_[0-9A-Za-z]+/g, "$1_$2_[redacted]")
    .replace(/\bwhsec_[0-9A-Za-z]+/g, "whsec_[redacted]")
    .replace(/\bv1:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]+/g, "[encrypted]");
}
