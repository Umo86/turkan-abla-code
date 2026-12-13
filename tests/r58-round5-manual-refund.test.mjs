// Round 5, G4: a customer cancels a booking paid with the business's own
// Stripe keys after the owner removed or replaced them. The cancel stands,
// the refund the site cannot make is recorded for the owner, the owner is
// emailed, and the customer is told the business will refund - never a
// silent "success". Plus: the checkout confirm with keys gone is a 409 with
// customer wording, not a 500.
import "./helpers/register-server-hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { encryptSecret } from "../src/lib/businessStripeKeys.ts";
import { MANUAL_REFUND_KEY, manualRefundDueMinor, withManualRefundDue } from "../src/lib/manualRefund.ts";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const BIZ = "66666666-6666-4666-8666-666666666666";
const KEY = randomBytes(32);
process.env.BUSINESS_KEYS_ENCRYPTION_KEY = KEY.toString("base64");
delete process.env.VERCEL_ENV;
delete process.env.STRIPE_SECRET_KEY;

function keysFor(account) {
  return {
    business_id: BIZ,
    secret_key_encrypted: encryptSecret(`rk_test_${"C".repeat(24)}`, KEY, BIZ, "secret_key"),
    publishable_key: `pk_test_${"C".repeat(24)}`,
    stripe_account_id: account,
    charges_enabled: true,
    mode: "test",
    key_kind: "restricted",
    secret_key_last4: "CCCC",
    webhook_secret_encrypted: null,
    webhook_endpoint_id: null,
    last_checked_at: new Date().toISOString(),
  };
}

function db({ keys, ledger }) {
  const fake = (globalThis.__fake = { queries: [], user: null, rpc: () => ({ data: true, error: null }) });
  const platformRefunds = [];
  fake.stripe = { refunds: { async create(params, options) { platformRefunds.push({ params, options }); return { id: "re_platform", amount: params.amount }; } } };
  fake.platformRefunds = platformRefunds;
  fake.db = (table, q) => {
    if (table === "business_stripe_keys") return { data: q.single ? keys : keys ? [keys] : [], error: null };
    if (table === "booking_payments" && q.op === "select") {
      return { data: [{ id: "pay_1", business_id: BIZ, kind: "deposit", status: "succeeded", currency: "gbp", gross_minor: 1000, refunded_minor: 0, stripe_payment_intent_id: "pi_1", stripe_direct_account: ledger, metadata: { note: "kept" } }], error: null };
    }
    return { data: q.single ? null : [], error: null };
  };
  return fake;
}

const input = { bookingId: "b1", cancelledBy: "customer", startMs: Date.now() + 7 * 864e5, policyCutoffMs: 0 };

test("G4 pure: the owed refund is recorded once and shown until refunded", () => {
  const meta = withManualRefundDue({ note: "kept" }, { amountMinor: 1000, currency: "gbp", at: "2026-12-06T10:00:00.000Z", cancelledBy: "customer" });
  assert.equal(meta.note, "kept");
  assert.equal(meta[MANUAL_REFUND_KEY].amountMinor, 1000);
  assert.equal(manualRefundDueMinor(meta), 1000);
  assert.equal(manualRefundDueMinor(meta, 400), 600);
  assert.equal(manualRefundDueMinor(meta, 1000), 0);
  assert.equal(manualRefundDueMinor({}), 0);
  assert.equal(manualRefundDueMinor(withManualRefundDue(meta, { amountMinor: 1000, currency: "gbp", at: "x", cancelledBy: "customer" })), 1000, "never doubled");
});

for (const [name, keys] of [
  ["keys removed", null],
  ["keys replaced with another account", keysFor("acct_ownNEWNEWNEW")],
]) {
  test(`G4 ${name}: no refund is attempted anywhere, the amount is recorded as owed by the business`, async () => {
    const fake = db({ keys, ledger: "own:acct_ownOLDOLDOLD" });
    const { refundCancelledBookingPayments } = await import("../src/lib/paymentsServer.ts");
    const result = await refundCancelledBookingPayments(input);
    assert.deepEqual(result.issued, []);
    assert.deepEqual(result.manual, [{ paymentId: "pay_1", amountMinor: 1000, currency: "gbp" }]);
    assert.equal(fake.platformRefunds.length, 0, "never refunded from the platform account");
    const write = fake.queries.find((q) => q.table === "booking_payments" && q.op === "update");
    assert.ok(write, "recorded on the payment row");
    assert.equal(write.values.metadata.note, "kept");
    assert.equal(write.values.metadata[MANUAL_REFUND_KEY].amountMinor, 1000);
    assert.equal(write.values.metadata[MANUAL_REFUND_KEY].cancelledBy, "customer");
  });
}

test("G4 control: a Connect payment is still refunded by the site", async () => {
  const fake = db({ keys: null, ledger: "acct_connect123456" });
  const { refundCancelledBookingPayments } = await import("../src/lib/paymentsServer.ts");
  const result = await refundCancelledBookingPayments(input);
  assert.equal(result.issued.length, 1);
  assert.deepEqual(result.manual, []);
  assert.equal(fake.platformRefunds.length, 1);
});

test("G4 the cancel answer tells both sides; the owner is emailed and sees it in the Payments tab", () => {
  const route = read("src/app/api/bookings/route.ts");
  assert.match(route, /refundsOwedByBusiness = refunds\.manual;/);
  assert.match(route, /await sendManualRefundNeededEmail\(\{ \.\.\.emailPayload\(booking\), amountMinor: owed\.amountMinor, currency: owed\.currency, customerTold: byCustomer \|\| customerToldOfRefund \}\);/);
  assert.match(route, /refundPending: true,\s*\n\s*notice: byCustomer \? t\("bookings\.cancelledRefundByBusiness"\) : t\("bookings\.cancelledRefundYours"\),/);
  const api = read("src/lib/i18n/messages/api.ts");
  assert.match(api, /"bookings\.cancelledRefundByBusiness": "Your booking is cancelled\. The business will refund you; contact them if you don't hear back\."/);
  assert.match(api, /"bookings\.cancelledRefundByBusiness": "Randevunuz iptal edildi\./);
  assert.match(read("src/components/MyBookings.tsx"), /setActionNotice\(outcome\.refundPending \? outcome\.notice : ""\);/);
  assert.match(read("src/components/BookingCalendar.tsx"), /setRefundNotice\(outcome\.refundPending \? outcome\.notice : ""\);/);
  assert.match(read("src/app/api/payouts/payments/route.ts"), /manualRefundDueMinor: manualRefundDueMinor\(row\.metadata, row\.refunded_minor\)/);
  assert.match(read("src/components/PayoutsPieces.tsx"), /payoutsTab\.list\.manualRefundDue/);
  const emails = read("src/lib/bookingEmails.ts");
  const fn = emails.slice(emails.indexOf("export async function sendManualRefundNeededEmail"));
  assert.match(fn, /loadBusinessNotifyEmail\(input\.businessId\)/, "to the business");
  assert.match(fn, /Refund due: \$\{amount\}/);
  assert.match(fn, /İade tutarı: \$\{amount\}/);
});

test("G4 checkout confirm: keys gone or the wrong business -> 409 with customer wording (not 500)", () => {
  const route = read("src/app/api/checkout/confirm/route.ts");
  assert.match(route, /if \(locationError instanceof OwnKeysUnavailableError\) \{\s*\n\s*return NextResponse\.json\(\{ error: t\("checkout\.confirmUnavailable"\), code: "own_keys_unavailable" \}, \{ status: 409 \}\);/);
  const api = read("src/lib/i18n/messages/api.ts");
  for (const m of api.matchAll(/"checkout\.confirmUnavailable": "([^"]+)"/g)) assert.doesNotMatch(m[1], /Stripe Dashboard|Stripe Panel/i, "no owner-directed text");
});
