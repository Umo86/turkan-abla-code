// Round 5 checker fixes on r58:
// - G4: "Mark as refunded" (owner only, audited) clears a "Refund owed" note;
//   refunds made BEFORE the cancellation do not shrink what is owed.
// - G2: deletion refunds are written to the ledger at once (the webhook
//   endpoint is deleted straight after), and the deletion screen warns about
//   unused sold deals / gift cards.
// - G9: a duplicate £9 payment redelivered after the idempotency window is
//   not a webhook failure.
import "./helpers/register-server-hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MANUAL_REFUND_KEY, manualRefundDueMinor, withManualRefundDue, withManualRefundResolved } from "../src/lib/manualRefund.ts";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const OWNER = "55555555-5555-4555-8555-555555555555";
const PAY = "44444444-4444-4444-8444-444444444444";

test("G4: refunds made before the record do not count against what is owed", () => {
  const meta = withManualRefundDue({}, { amountMinor: 700, currency: "gbp", at: "x", cancelledBy: "customer", refundedMinorAtRecord: 300 });
  assert.equal(manualRefundDueMinor(meta, 300), 700, "the earlier £3 refund is not subtracted again");
  assert.equal(manualRefundDueMinor(meta, 500), 500, "a £2 Dashboard refund since then is");
  assert.equal(manualRefundDueMinor(meta, 1000), 0);
});

test("G4: marking as refunded keeps the record but owes nothing; nothing owed -> null", () => {
  const meta = withManualRefundDue({ note: "kept" }, { amountMinor: 1000, currency: "gbp", at: "x", cancelledBy: "customer" });
  const resolved = withManualRefundResolved(meta, OWNER, 0, "2026-12-06T12:00:00.000Z");
  assert.equal(resolved.note, "kept");
  assert.equal(resolved[MANUAL_REFUND_KEY].amountMinor, 1000, "the record stays");
  assert.equal(resolved[MANUAL_REFUND_KEY].resolvedBy, OWNER);
  assert.equal(manualRefundDueMinor(resolved), 0);
  assert.equal(withManualRefundResolved(resolved, OWNER), null, "already marked");
  assert.equal(withManualRefundResolved({}, OWNER), null, "never owed");
});

function world({ user, row }) {
  const fake = (globalThis.__fake = { queries: [], user, rpc: () => ({ data: true, error: null }) });
  fake.db = (table, q) => {
    if (table === "booking_payments" && q.op === "select") {
      const owner = q.filters.find((f) => f[0] === "eq" && f[1] === "business_id")?.[2];
      return { data: row && row.business_id === owner ? row : null, error: null };
    }
    return { data: null, error: null };
  };
  return fake;
}

const post = (body) => new Request("http://localhost/api/payouts/manual-refund", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const owedRow = (businessId) => ({ id: PAY, business_id: businessId, currency: "gbp", refunded_minor: 0, metadata: withManualRefundDue({}, { amountMinor: 1000, currency: "gbp", at: "x", cancelledBy: "customer" }) });

test("G4 route: the owner marks their own owed refund; it is written and audited, nothing sent to Stripe", async () => {
  const fake = world({ user: { uid: OWNER, email: "o@example.invalid", role: "business" }, row: owedRow(OWNER) });
  const { POST } = await import("../src/app/api/payouts/manual-refund/route.ts");
  const res = await POST(post({ paymentId: PAY, action: "mark_refunded" }));
  assert.equal(res.status, 200);
  const update = fake.queries.find((q) => q.table === "booking_payments" && q.op === "update");
  assert.ok(update, "written");
  assert.ok(update.filters.some((f) => f[0] === "eq" && f[1] === "business_id" && f[2] === OWNER), "scoped to the caller's business");
  assert.ok(update.values.metadata[MANUAL_REFUND_KEY].resolvedAt);
  const audit = fake.queries.find((q) => q.table === "admin_audit_log" && q.op === "insert");
  assert.equal(audit?.values.action, "business.manual_refund.marked_refunded");
  assert.deepEqual(audit.values.detail, { amountMinor: 1000, currency: "gbp" });
});

test("G4 route: staff, customers, another business's payment and bad input are refused", async () => {
  const { POST } = await import("../src/app/api/payouts/manual-refund/route.ts");
  for (const role of ["staff", "customer"]) {
    const fake = world({ user: { uid: OWNER, role }, row: owedRow(OWNER) });
    assert.equal((await POST(post({ paymentId: PAY, action: "mark_refunded" }))).status, 403, role);
    assert.ok(!fake.queries.some((q) => q.op === "update"));
  }
  let fake = world({ user: { uid: OWNER, role: "business" }, row: owedRow("99999999-9999-4999-8999-999999999999") });
  assert.equal((await POST(post({ paymentId: PAY, action: "mark_refunded" }))).status, 404, "another business's payment");
  assert.ok(!fake.queries.some((q) => q.op === "update"));
  fake = world({ user: { uid: OWNER, role: "business" }, row: owedRow(OWNER) });
  assert.equal((await POST(post({ paymentId: "x", action: "mark_refunded" }))).status, 400);
  assert.equal((await POST(post({ paymentId: PAY, action: "delete" }))).status, 400);
  world({ user: null, row: null });
  assert.notEqual((await POST(post({ paymentId: PAY, action: "mark_refunded" }))).status, 200, "signed out");
});

test("G4 UI: Mark as refunded behind an in-app confirm, EN/TR", async () => {
  const { payoutsMessages: m } = await import("../src/lib/i18n/messages/payouts.ts");
  for (const key of ["payoutsTab.list.markRefunded", "payoutsTab.list.markRefundedConfirm", "payoutsTab.list.markRefundedFailed"]) assert.ok(m.en[key] && m.tr[key], key);
  assert.equal(m.en["payoutsTab.list.markRefunded"], "Mark as refunded");
  const tab = read("src/components/PayoutsTab.tsx");
  assert.match(tab, /body: JSON\.stringify\(\{ paymentId: row\.id, action: "mark_refunded" \}\)/);
  assert.match(tab, /<ConfirmDialog/);
  assert.match(read("src/components/PayoutsPieces.tsx"), /<MarkRefundedButton t=\{t\} row=\{row\}/);
});

test("G2: refunds made before deletion are written to the ledger at once (the endpoint goes next)", () => {
  const server = read("src/lib/ownKeysDeletionServer.ts");
  assert.match(server, /await recordRefundsNow\(businessId, result\.issued\.filter\(\(refund\) => isOwnKeysLedger\(refund\.ledger\)\)\.map\(\(refund\) => refund\.refundId\)\);/);
  assert.match(server, /own\.stripe\.charges\.retrieve\(chargeId, \{ expand: \["refunds"\] \}\)/);
  assert.match(server, /await recordChargeRefunds\(charge, \{ businessId \}\);/);
});

test("G2: the deletion screen warns about unused sold deal vouchers and gift cards (EN/TR)", async () => {
  const fake = world({ user: { uid: OWNER, role: "business" }, row: null });
  fake.db = (table) => (table === "vouchers" ? { count: 2, data: null, error: null } : table === "gift_cards" ? { data: [{ id: "g1", order_id: "o_done" }], error: null } : { data: [], error: null });
  const { GET } = await import("../src/app/api/account/delete/route.ts");
  const res = await GET(new Request("http://localhost/api/account/delete"));
  assert.deepEqual(await res.json(), { unusedVouchers: 2, giftCardsWithBalance: 1 });
  const voucherQuery = fake.queries.find((q) => q.table === "vouchers");
  assert.ok(voucherQuery.filters.some((f) => f[1] === "business_id" && f[2] === OWNER), "only the caller's own");
  const { customerMessages: m } = await import("../src/lib/i18n/messages/customer.ts");
  assert.match(m.en["profile.danger.businessUnusedSales"], /does not refund/);
  assert.match(m.tr["profile.danger.businessUnusedSales"], /iade etmez/);
  assert.match(read("src/components/ProfilePage.tsx"), /profile\.danger\.businessUnusedSales/);
});

test("G9: a duplicate £9 payment already refunded (redelivery after 24 h) does not fail the webhook", () => {
  const src = read("src/lib/stripeSetupServiceServer.ts");
  assert.match(src, /if \(\(error as \{ code\?: unknown \}\)\?\.code !== "charge_already_refunded"\) throw error;/);
});
