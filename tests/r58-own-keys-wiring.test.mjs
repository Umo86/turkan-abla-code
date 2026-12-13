// r58: own Stripe keys - every payment path is wired through the business's
// own key, platform billing is not, secrets never reach an answer or a log,
// webhooks and deletion behave, and the migration is safe.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { UNVERIFIED_CAPABILITIES, unverifiedAccess } from "../src/lib/verifyLater.ts";
import { ownStripeKeysMessages } from "../src/lib/i18n/messages/ownStripeKeys.ts";
import { OWN_KEYS_ERROR_CODES } from "../src/lib/businessStripeKeys.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(join(ROOT, path), "utf8");

function walk(dir) {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const rel = `${dir}/${name}`;
    if (statSync(join(ROOT, rel)).isDirectory()) return walk(rel);
    return /\.(ts|tsx)$/.test(name) ? [rel] : [];
  });
}

test("every read, cancel and refund of a recorded charge goes through stripeForLedger", () => {
  // A ledger value may be "own:acct_..." - only stripeForLedger knows to use
  // the business's own key for it. No payment code may hand a ledger value
  // straight to the platform client any more.
  const offenders = [];
  for (const file of walk("src")) {
    if (file === "src/lib/connectRouting.ts" || file === "src/lib/businessStripeKeysServer.ts") continue;
    const source = read(file);
    if (/\b(requestOptionsFor|refundRoutingFor)\(/.test(source)) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
  for (const [file, count] of [
    ["src/lib/paymentsServer.ts", 2],
    ["src/lib/bookingServer.ts", 1],
    ["src/lib/commerceServer.ts", 1],
    ["src/lib/offerVoucherServer.ts", 1],
    ["src/app/api/orders/route.ts", 2],
    ["src/app/api/payments/refund/route.ts", 1],
    ["src/app/api/checkout/session/route.ts", 1],
    ["src/app/api/checkout/confirm/route.ts", 1],
  ]) {
    assert.ok((read(file).match(/stripeForLedger\(/g) || []).length >= count, file);
  }
});

test("every NEW charge picks own keys > Connect via getVendorPaymentAccount + chargeLocationFor", () => {
  const payments = read("src/lib/paymentsServer.ts");
  const intent = payments.slice(payments.indexOf("export async function createBookingPaymentIntent"), payments.indexOf("export async function chargeNoShowFee"));
  assert.match(intent, /getVendorPaymentAccount\(input\.businessId\)/);
  assert.match(intent, /chargeLocationFor\(vendor\)/);
  assert.match(intent, /await stripe\.paymentIntents\.create\(/, "created with the chosen client");
  assert.match(intent, /publishableKey,\n\s*\};/, "the browser gets the business's publishable key");
  for (const file of ["src/app/api/checkout/route.ts", "src/app/api/checkout/session/route.ts"]) {
    const source = read(file);
    assert.match(source, /chargeLocationFor\(/, file);
    assert.ok(!/getStripe\(\)/.test(source), `${file}: no platform client for a customer charge`);
    assert.match(source, /&biz=/, `${file}: the success page can name the business for an own-keys session`);
  }
  assert.match(read("src/lib/commerceServer.ts"), /getVendorPaymentAccount\(businessId\)/);
  // Instant payouts stay Connect-only.
  assert.match(read("src/app/api/billing/instant-payout/route.ts"), /getVendorConnectAccount\(user\.uid\)/);
});

test("no-show fees: own keys only ever use a card saved in THAT business's own account", () => {
  const payments = read("src/lib/paymentsServer.ts");
  const fn = payments.slice(payments.indexOf("export async function chargeNoShowFee"), payments.indexOf("/** Stripe's PaymentIntent status"));
  assert.match(fn, /getVendorPaymentAccount\(/);
  assert.match(fn, /ownKeysCustomerFor\(own, String\(booking\.business_id\), \{ id: String\(booking\.customer_id\) \}, false\)/, "looked up, never created, at charge time");
  assert.match(fn, /const stripe = own \? own\.stripe : getStripe\(\);/);
  assert.match(fn, /!own && routing\.directAccount/, "no cloning of a platform card into an own-keys account");
  const server = read("src/lib/businessStripeKeysServer.ts");
  const lookup = server.slice(server.indexOf("export async function ownKeysCustomerFor"));
  assert.match(lookup, /\.eq\("business_id", businessId\)\s*\n\s*\.eq\("stripe_account_id", own\.accountId\)\s*\n\s*\.eq\("profile_id", profile\.id\)/);
  const migration = read("supabase/migrations/0069_business_stripe_keys.sql");
  assert.match(migration, /primary key \(business_id, stripe_account_id, profile_id\)/);
  const setup = read("src/app/api/stripe/create-setup-intent/route.ts");
  assert.match(setup, /own\.stripe\.setupIntents\.create/);
  assert.match(setup, /publishableKey: own\.publishableKey/);
});

test("stripeForLedger refuses an own-keys charge whose account no longer matches the saved keys", () => {
  const server = read("src/lib/businessStripeKeysServer.ts");
  const fn = server.slice(server.indexOf("export async function stripeForLedger"));
  assert.match(fn, /if \(!own \|\| own\.accountId !== ownKeysAccountOf\(ledger\)\) throw new OwnKeysUnavailableError\(\);/);
  assert.match(fn, /return \{ stripe: own\.stripe, requestOptions: \{\}, refundParams: \{\} \};/);
});

test("the browser loads Stripe.js with the business's own publishable key (no stripeAccount)", () => {
  const deposit = read("src/components/DepositPayment.tsx");
  assert.match(deposit, /const account = ownKey \? "" : stripeAccount \|\| "";/);
  assert.match(deposit, /loadStripe\(key, account \? \{ stripeAccount: account \} : undefined\)/);
  for (const file of ["src/components/BookingModal.tsx", "src/components/jobs/CustomerJobs.tsx"]) {
    assert.match(read(file), /publishableKey=\{/, file);
  }
  for (const file of ["src/app/api/payments/booking-intent/route.ts", "src/app/api/jobs/route.ts"]) {
    assert.match(read(file), /publishableKey: payment\.publishableKey/, file);
  }
});

test("platform subscriptions and paid extras never touch a business's own key", () => {
  for (const file of [
    "src/lib/subscriptionsServer.ts",
    "src/app/api/billing/sms-credits/route.ts",
    "src/app/api/billing/email-credits/route.ts",
    "src/app/api/boost/search/route.ts",
    "src/app/api/boost/offer/route.ts",
    "src/app/api/boost/placement/route.ts",
    "src/app/api/campaigns/route.ts",
    "src/lib/placementSlotsServer.ts",
    "src/lib/accountBillingStopServer.ts",
    "src/lib/stripeSetupServiceServer.ts",
  ]) {
    const source = read(file);
    assert.ok(!/businessStripeKeysServer|loadOwnKeys|stripeForLedger|chargeLocationFor/.test(source), file);
  }
  // The platform webhook's subscription branches still read with the platform client.
  assert.match(read("src/app/api/stripe/webhook/route.ts"), /await getStripe\(\)\.subscriptions\.retrieve\(subscriptionId\)/);
});

test("own-keys webhook: own secret, re-read from Stripe, shared handler, scoped, idempotent", () => {
  const route = read("src/app/api/stripe/business-webhook/[businessId]/route.ts");
  assert.match(route, /verifyBusinessWebhook\(businessId, payload, signature\)/);
  assert.match(route, /claimEvent\(event, claimId\)/);
  assert.match(route, /const claimId = `own:\$\{businessId\}:\$\{event\.id\}`/);
  assert.match(route, /dispatchAccountEvent\(event, \{ kind: "own_keys", ledger: own\.ledger, stripe: own\.stripe, requestOptions: \{\}, businessId \}\)/);
  assert.match(route, /params: Promise<\{ businessId: string \}>/, "Next 16 async params");
  const server = read("src/lib/businessStripeKeysServer.ts");
  const verify = server.slice(server.indexOf("export async function verifyBusinessWebhook"));
  assert.match(verify, /decryptSecret\(row\.webhook_secret_encrypted, ring, businessId, "webhook_secret"\)/);
  assert.match(verify, /Stripe\.webhooks\.constructEvent\(payload, signature, webhookSecret\)/);
  assert.match(verify, /own\.stripe\.events\.retrieve\(signed\.id\)/, "the event is re-read with the business's key");
  const shared = read("src/lib/stripeAccountEvents.ts");
  assert.match(shared, /scope && String\(session\.metadata\?\.businessId \|\| ""\) !== scope\.businessId/);
  for (const fn of ["markPaymentProcessing", "markPaymentSucceeded", "markPaymentFailed", "markPaymentCanceled", "recordChargeRefunds"]) {
    assert.match(shared, new RegExp(`${fn}\\([^)]*, scope\\)`), fn);
  }
  const payments = read("src/lib/paymentsServer.ts");
  assert.equal((payments.match(/\.match\(scopeFilter\(scope\)\)/g) || []).length, 5, "every ledger write is scoped");
  assert.match(payments, /return scope \? \{ business_id: scope\.businessId \} : \{\};/);
  // Connect deauthorisation only for Connect.
  assert.match(shared, /if \(ctx\.kind === "connect"\) await disconnectConnectAccount/);
});

test("secrets never in API responses or logs: routes answer the allow-listed status only", () => {
  const route = read("src/app/api/stripe/own-keys/route.ts");
  for (const json of route.match(/NextResponse\.json\([^;]*\)/g) || []) {
    assert.ok(!/secretKey|publishableKey|input\.|webhook_secret|secret_key/.test(json), json);
  }
  assert.ok(!/console\.(log|error|warn)\([^;]*(\binput\b|secretKey|, error\))/.test(route), "only the error name is logged");
  // The status the route returns is publicKeysStatus (an allow-list, tested in r58-own-stripe-keys).
  assert.match(read("src/lib/businessStripeKeysServer.ts"), /return publicKeysStatus\(row, siteMode, ring !== null, \{ usability: row \? ownKeysUsability\(row, ring, siteMode\) : undefined, available \}\);/);
  const server = read("src/lib/businessStripeKeysServer.ts");
  assert.ok(!/console\.(log|error|warn)\([^)]*(secret|key\b|row\b)/i.test(server.replace(/BUSINESS_KEYS_ENCRYPTION_KEY[^"]*"/g, "")), "no key material is logged");
  // The browser never gets the key back to prefill the field.
  const ui = read("src/components/OwnStripeKeys.tsx");
  assert.match(ui, /setSecretKey\(""\);/);
  assert.ok(!/setSecretKey\(data|setSecretKey\(status/.test(ui));
  assert.match(ui, /autoComplete="off"/);
  // Stripe's own text is filtered from user-facing errors (key prefixes and webhook secrets).
  assert.match(read("src/lib/publicError.ts"), /\(sk\|rk\|pk\)_\(live\|test\)_/);
});

test("owner only, App Check, rate limited, blocked until verified, audited", () => {
  const route = read("src/app/api/stripe/own-keys/route.ts");
  for (const method of ["POST", "DELETE"]) {
    const body = route.slice(route.indexOf(`export async function ${method}`));
    assert.match(body, /await requireAppCheck\(request\);\s*\n\s*const user = await requireServerRole\(request, \["business"\]\);\s*\n\s*(\/\/[^\n]*\n\s*)?await enforceDurableRateLimit\(`own-stripe-keys:\$\{user\.uid\}`/, method);
  }
  assert.match(route, /action: "business\.own_stripe_keys\.saved"/);
  assert.match(route, /action: "business\.own_stripe_keys\.removed"/);
  for (const method of ["GET", "POST", "DELETE"]) {
    assert.equal(unverifiedAccess(method, "/api/stripe/own-keys").access, "block", method);
  }
  assert.ok(UNVERIFIED_CAPABILITIES.some((row) => row.path === "/api/stripe/own-keys"));
});

test("disconnect and account deletion wipe the keys (deletion only AFTER the refunds that need them)", () => {
  const server = read("src/lib/businessStripeKeysServer.ts");
  const remove = server.slice(server.indexOf("export async function removeOwnKeys"));
  assert.match(remove, /disconnectOwnKeys\(/);
  assert.match(remove, /from\("business_stripe_customers"\)\.delete\(\)\.eq\("business_id", businessId\)/);
  const store = server.slice(server.indexOf("async remove(businessId)"));
  assert.match(store, /from\("business_stripe_keys"\)\.delete\(\)\.eq\("business_id", businessId\)/);
  assert.match(store, /own_stripe_charges_enabled: null/);

  // Round 5 (G2): own-keys refunds, then the wipe, BEFORE the login (and the
  // cascade) goes - tested end to end in r58-round5-delete-own-keys.
  const del = read("src/app/api/account/delete/route.ts");
  const settle = del.indexOf("await businessSettled(user.uid)");
  const deleteUser = del.indexOf("admin.auth.admin.deleteUser(user.uid)");
  assert.ok(settle > 0 && deleteUser > settle, "refunds and wipe before the login is deleted");
  assert.match(del, /await deleteCustomerOwnKeyCustomers\(user\.uid\)/, "a customer's cards in businesses' own accounts go too");
  const orchestration = read("src/lib/ownKeysDeletion.ts");
  assert.ok(orchestration.indexOf("deps.refundBooking(") < orchestration.indexOf("deps.wipeKeys()"));
  assert.match(read("src/lib/ownKeysDeletionServer.ts"), /wipeKeys: \(\) => removeOwnKeys\(businessId\)/);
});

test("migration 0069: server-only tables, ciphertext-only columns, idempotent and additive", () => {
  const sql = read("supabase/migrations/0069_business_stripe_keys.sql");
  for (const table of ["business_stripe_keys", "business_stripe_customers", "stripe_setup_requests"]) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${table}`), table);
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`), table);
    assert.match(sql, new RegExp(`revoke all on public\\.${table} from public`), table);
    assert.match(sql, new RegExp(`revoke all on public\\.${table} from %I`), table);
    assert.ok(!new RegExp(`create policy[^;]*${table}`, "i").test(sql), `${table}: no policies`);
  }
  assert.match(sql, /check \(secret_key_encrypted ~ '\^v1:/, "a raw key cannot be stored");
  assert.match(sql, /webhook_secret_encrypted is null or webhook_secret_encrypted ~ '\^v1:/);
  assert.match(sql, /add column if not exists own_stripe_charges_enabled boolean;/);
  assert.match(sql, /revoke insert \(own_stripe_charges_enabled\), update \(own_stripe_charges_enabled\)/);
  assert.ok(!/\bdrop table\b|\bdrop column\b|\btruncate\b/i.test(sql), "additive only");
  // Every constraint is dropped-if-exists before it is added (re-runnable).
  const added = [...sql.matchAll(/add constraint (\w+)/g)].map((m) => m[1]);
  for (const name of added) assert.match(sql, new RegExp(`drop constraint if exists ${name}`), name);
});

test("UI: every error code has EN and TR text; steps, permissions and the Stripe link are shown", () => {
  for (const code of OWN_KEYS_ERROR_CODES) {
    assert.ok(ownStripeKeysMessages.en[`ownKeys.error.${code}`], `en ${code}`);
    assert.ok(ownStripeKeysMessages.tr[`ownKeys.error.${code}`], `tr ${code}`);
  }
  const ui = read("src/components/OwnStripeKeys.tsx");
  assert.match(ui, /https:\/\/dashboard\.stripe\.com\/apikeys/);
  assert.match(ui, /permissions\.map\(/);
  assert.match(ui, /<ConfirmDialog/, "removing asks first, with the in-app dialog");
  assert.match(ui, /min-h-\[44px\]/);
  assert.match(ui, /rounded-\[4px\]/);
  assert.match(ui, /rounded-\[8px\]/);
  assert.match(ui, /#F2BE71/);
  assert.match(ui, /font-playfair/);
  const tab = read("src/components/PayoutsTab.tsx");
  assert.ok(tab.indexOf("<OwnStripeKeys />") < tab.indexOf("<SetupStatusCard"), "own keys first, Connect second");
});

test("checker: a payment adds to lifetime totals once, even when two endpoints deliver its event", () => {
  // Own keys + Connect on the same Stripe account deliver the same event to
  // both endpoints under different claim ids; the totals RPC must still run once.
  const source = read("src/lib/paymentsServer.ts");
  const fn = source.slice(source.indexOf("export async function markPaymentSucceeded"), source.indexOf("export async function markPaymentFailed"));
  const marker = fn.indexOf("payment-recorded:${payment.id}");
  const rpc = fn.indexOf('rpc("record_successful_payment"');
  assert.ok(marker > 0 && rpc > marker, "marker claimed before the totals RPC");
  assert.match(fn, /ignoreDuplicates: true/);
  assert.match(fn, /if \(rpcError\) \{\s*await admin\.from\("stripe_webhook_events"\)\.delete\(\)\.eq\("id", marker\)/, "marker dropped when the RPC fails");
});

test("checker: refunds are asked for as Charges: Write (Stripe has no separate Refunds permission)", () => {
  const source = read("src/lib/businessStripeKeys.ts");
  assert.match(source, /resource: "Charges", access: "Write"/);
  assert.ok(!/resource: "Refunds"/.test(source));
  assert.match(source, /\["Charges: Write", \(\) => stripe\.refunds\.create\(probe\)\]/);
});
