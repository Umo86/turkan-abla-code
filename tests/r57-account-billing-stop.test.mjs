// r57 (security run-2 note): a business that deletes its account stops being
// billed. Stripe cancellation against a fake client (success, failure,
// idempotency, retry), and the delete route's ordering.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  BillingStopError,
  CANCELLATION_COMMENT,
  cancelIdempotencyKey,
  hasBillingToStop,
  isStripeMissing,
  stopBusinessBilling,
} from "../src/lib/accountBillingStop.ts";
import { apiMessages } from "../src/lib/i18n/messages/api.ts";
import { customerMessages } from "../src/lib/i18n/messages/customer.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const BIZ = "11111111-1111-4111-8111-111111111111";

const missing = (what) => Object.assign(new Error(`No such ${what}`), { code: "resource_missing", statusCode: 404 });

/**
 * A fake Stripe with customers -> subscriptions. Cancelling is idempotent per
 * key the way Stripe is: the same key replays the first answer.
 */
function fakeStripe({ subs = {}, customers = {}, failCancel = new Set(), failList = new Set(), timeoutButCancelled = new Set(), pageSize = 100 } = {}) {
  const state = { subs: structuredClone(subs), calls: [], keys: new Map() };
  const stripe = {
    subscriptions: {
      async retrieve(id) {
        state.calls.push(["retrieve", id]);
        if (!state.subs[id]) throw missing("subscription");
        return { ...state.subs[id] };
      },
      async list(params) {
        state.calls.push(["list", params.customer, params.starting_after ?? null]);
        assert.equal(params.status, "all");
        if (failList.has(params.customer)) throw new Error("Stripe is down");
        if (!(params.customer in customers)) throw missing("customer");
        const ids = customers[params.customer];
        const start = params.starting_after ? ids.indexOf(params.starting_after) + 1 : 0;
        const slice = ids.slice(start, start + Math.min(params.limit, pageSize));
        return { data: slice.map((id) => ({ ...state.subs[id] })), has_more: start + slice.length < ids.length };
      },
      async cancel(id, params, options) {
        state.calls.push(["cancel", id, options.idempotencyKey]);
        assert.deepEqual(params, { invoice_now: false, prorate: false, cancellation_details: { comment: CANCELLATION_COMMENT } });
        assert.ok(options.idempotencyKey, "every cancel carries an idempotency key");
        if (state.keys.has(options.idempotencyKey)) return state.keys.get(options.idempotencyKey);
        if (failCancel.has(id)) throw new Error("card_error-ish failure");
        if (!state.subs[id]) throw missing("subscription");
        if (state.subs[id].status === "canceled") throw new Error("This subscription has already been canceled");
        state.subs[id].status = "canceled";
        if (timeoutButCancelled.has(id)) throw new Error("Request timed out");
        const answer = { ...state.subs[id] };
        state.keys.set(options.idempotencyKey, answer);
        return answer;
      },
    },
  };
  return { stripe, state };
}

const cancels = (state) => state.calls.filter((c) => c[0] === "cancel").map((c) => c[1]);

test("plan, search boost and anything else on the customer are cancelled at once", async () => {
  const { stripe, state } = fakeStripe({
    subs: {
      sub_plan: { id: "sub_plan", status: "active" },
      sub_boost: { id: "sub_boost", status: "trialing" },
      sub_legacy: { id: "sub_legacy", status: "past_due" },
      sub_unpaid: { id: "sub_unpaid", status: "unpaid" },
      sub_incomplete: { id: "sub_incomplete", status: "incomplete" },
      sub_old: { id: "sub_old", status: "canceled" },
      sub_expired: { id: "sub_expired", status: "incomplete_expired" },
    },
    customers: { cus_vendor: ["sub_plan", "sub_legacy", "sub_unpaid", "sub_incomplete", "sub_old", "sub_expired"] },
  });
  const result = await stopBusinessBilling(stripe, {
    businessId: BIZ,
    subscriptionIds: ["sub_plan", "sub_boost", null, ""],
    customerIds: ["cus_vendor", null],
  });
  assert.deepEqual(result.cancelled.sort(), ["sub_boost", "sub_incomplete", "sub_legacy", "sub_plan", "sub_unpaid"]);
  assert.deepEqual(result.alreadyEnded.sort(), ["sub_expired", "sub_old"]);
  for (const id of result.cancelled) assert.equal(state.subs[id].status, "canceled", id);
  // Ended ones are not touched; each live one is cancelled exactly once.
  assert.deepEqual(cancels(state).sort(), ["sub_boost", "sub_incomplete", "sub_legacy", "sub_plan", "sub_unpaid"]);
  for (const call of state.calls.filter((c) => c[0] === "cancel")) assert.equal(call[2], cancelIdempotencyKey(BIZ, call[1]));
  // A known id the listing already returned is not fetched again.
  assert.equal(state.calls.filter((c) => c[0] === "retrieve" && c[1] === "sub_plan").length, 0);
});

test("idempotency keys are stable per business and subscription", () => {
  assert.equal(cancelIdempotencyKey(BIZ, "sub_1"), cancelIdempotencyKey(BIZ, "sub_1"));
  assert.notEqual(cancelIdempotencyKey(BIZ, "sub_1"), cancelIdempotencyKey(BIZ, "sub_2"));
  assert.notEqual(cancelIdempotencyKey(BIZ, "sub_1"), cancelIdempotencyKey("other", "sub_1"));
  assert.match(cancelIdempotencyKey(BIZ, "sub_1"), /^account-delete:/);
  // A new deletion request gets new keys (Stripe replays a stored failure for 24h).
  assert.notEqual(cancelIdempotencyKey(BIZ, "sub_1", "a1"), cancelIdempotencyKey(BIZ, "sub_1", "a2"));
  assert.match(read("src/lib/accountBillingStopServer.ts"), /attempt: randomUUID\(\)/);
});

test("listing pages through every subscription of a customer", async () => {
  const ids = Array.from({ length: 7 }, (_, i) => `sub_${i}`);
  const { stripe, state } = fakeStripe({
    subs: Object.fromEntries(ids.map((id) => [id, { id, status: "active" }])),
    customers: { cus_v: ids },
    pageSize: 3,
  });
  const result = await stopBusinessBilling(stripe, { businessId: BIZ, subscriptionIds: [], customerIds: ["cus_v"] });
  assert.equal(result.cancelled.length, 7);
  assert.deepEqual(state.calls.filter((c) => c[0] === "list").map((c) => c[2]), [null, "sub_2", "sub_5"]);
});

test("nothing recorded: no Stripe call at all", async () => {
  assert.equal(hasBillingToStop({ businessId: BIZ, subscriptionIds: [null, ""], customerIds: [undefined, "  "] }), false);
  assert.equal(hasBillingToStop({ businessId: BIZ, subscriptionIds: ["sub_1"], customerIds: [] }), true);
  assert.equal(hasBillingToStop({ businessId: BIZ, subscriptionIds: [], customerIds: ["cus_1"] }), true);
  const { stripe, state } = fakeStripe();
  const result = await stopBusinessBilling(stripe, { businessId: BIZ, subscriptionIds: [], customerIds: [] });
  assert.deepEqual(result, { cancelled: [], alreadyEnded: [] });
  assert.equal(state.calls.length, 0);
});

test("a customer or subscription Stripe no longer has counts as stopped", async () => {
  const { stripe } = fakeStripe({ subs: {}, customers: {} });
  const result = await stopBusinessBilling(stripe, { businessId: BIZ, subscriptionIds: ["sub_gone"], customerIds: ["cus_gone"] });
  assert.deepEqual(result, { cancelled: [], alreadyEnded: ["sub_gone"] });
  assert.equal(isStripeMissing(missing("x")), true);
  assert.equal(isStripeMissing(new Error("timeout")), false);
});

test("a failed cancel throws BillingStopError after trying every subscription", async () => {
  const { stripe, state } = fakeStripe({
    subs: { sub_plan: { id: "sub_plan", status: "active" }, sub_boost: { id: "sub_boost", status: "active" } },
    customers: { cus_v: ["sub_plan", "sub_boost"] },
    failCancel: new Set(["sub_plan"]),
  });
  await assert.rejects(
    stopBusinessBilling(stripe, { businessId: BIZ, subscriptionIds: ["sub_plan", "sub_boost"], customerIds: ["cus_v"] }),
    (error) => {
      assert.ok(error instanceof BillingStopError);
      assert.deepEqual(error.failures.map((f) => f.id), ["sub_plan"]);
      assert.deepEqual(error.partial.cancelled, ["sub_boost"]);
      return true;
    }
  );
  assert.equal(state.subs.sub_boost.status, "canceled", "the others are still stopped");
  assert.equal(state.subs.sub_plan.status, "active");
});

test("a listing failure (not 'missing') also stops the deletion", async () => {
  const { stripe } = fakeStripe({ subs: {}, customers: { cus_v: [] }, failList: new Set(["cus_v"]) });
  await assert.rejects(stopBusinessBilling(stripe, { businessId: BIZ, subscriptionIds: [], customerIds: ["cus_v"] }), BillingStopError);
});

test("retry after a failure: only what is still live is cancelled; same keys reused", async () => {
  const failCancel = new Set(["sub_plan"]);
  const { stripe, state } = fakeStripe({
    subs: { sub_plan: { id: "sub_plan", status: "active" }, sub_boost: { id: "sub_boost", status: "active" } },
    customers: { cus_v: ["sub_plan", "sub_boost"] },
    failCancel,
  });
  const sources = { businessId: BIZ, subscriptionIds: ["sub_plan", "sub_boost"], customerIds: ["cus_v"] };
  await assert.rejects(stopBusinessBilling(stripe, sources), BillingStopError);
  failCancel.clear(); // Stripe recovered; the owner presses delete again.
  state.calls.length = 0;
  const second = await stopBusinessBilling(stripe, sources);
  assert.deepEqual(second.cancelled, ["sub_plan"]);
  assert.deepEqual(second.alreadyEnded, ["sub_boost"]);
  assert.deepEqual(cancels(state), ["sub_plan"], "the already-cancelled boost is not cancelled twice");
  // Running a third time changes nothing and calls cancel for nothing.
  state.calls.length = 0;
  const third = await stopBusinessBilling(stripe, sources);
  assert.deepEqual(third.cancelled, []);
  assert.deepEqual(cancels(state), []);
});

test("a cancel that timed out but landed is confirmed by a re-read, not reported as a failure", async () => {
  const { stripe, state } = fakeStripe({
    subs: { sub_plan: { id: "sub_plan", status: "active" } },
    customers: { cus_v: ["sub_plan"] },
    timeoutButCancelled: new Set(["sub_plan"]),
  });
  const result = await stopBusinessBilling(stripe, { businessId: BIZ, subscriptionIds: ["sub_plan"], customerIds: ["cus_v"] });
  assert.deepEqual(result.cancelled, ["sub_plan"]);
  assert.deepEqual(state.calls.at(-1), ["retrieve", "sub_plan"]);
});

test("the same idempotency key replays the first answer (a double request cancels once)", async () => {
  const { stripe, state } = fakeStripe({ subs: { sub_plan: { id: "sub_plan", status: "active" } }, customers: {} });
  const key = cancelIdempotencyKey(BIZ, "sub_plan");
  const params = { invoice_now: false, prorate: false, cancellation_details: { comment: CANCELLATION_COMMENT } };
  const first = await stripe.subscriptions.cancel("sub_plan", params, { idempotencyKey: key });
  const again = await stripe.subscriptions.cancel("sub_plan", params, { idempotencyKey: key });
  assert.deepEqual(again, first);
  assert.equal(state.subs.sub_plan.status, "canceled");
});

// ---- the delete route --------------------------------------------------------

test("delete route: a business's billing stops BEFORE anything is deleted, and a failure stops the deletion", () => {
  const route = read("src/app/api/account/delete/route.ts");
  const post = route.slice(route.indexOf("export async function POST"));
  const stop = post.indexOf("await businessBillingStopped(");
  assert.ok(stop > 0, "called");
  assert.match(post, /if \(isBusiness && !\(await businessBillingStopped\(admin, user\.uid, /, "businesses only");
  assert.match(route, /async function businessBillingStopped\([\s\S]*?await stopBusinessBillingForDeletion\(admin, businessId, profileCustomerId\);\s*return true;\s*\} catch \(error\) \{[\s\S]*?return false;/);
  for (const later of ["deleteStripeCustomer(", "admin.auth.admin.deleteUser(", "deleteOfferImages(", "releaseBusinessTeam(", 'business_name: "Deleted business"']) {
    assert.ok(post.indexOf(later) > stop, `${later} comes after the billing stop`);
  }
  const failure = post.slice(stop, post.indexOf("deleteStripeCustomer("));
  assert.match(failure, /return NextResponse\.json\(\{ error: t\("account\.billingStopFailed"\), code: "billing_stop_failed" \}, \{ status: 502 \}\)/);
  // Customers and staff keep the old path (no billing stop for them).
  assert.match(post, /const isBusiness = \(profileRow\?\.role \|\| user\.role\) === "business";/);
  const server = read("src/lib/accountBillingStopServer.ts");
  assert.match(server, /from\("vendor_subscriptions"\)\.select\("stripe_customer_id, stripe_subscription_id"\)/);
  assert.match(server, /searchBoost/);
  assert.match(server, /status: "canceled"/);
  assert.match(server, /CONNECT account/i);
  assert.doesNotMatch(server, /accounts\.del|accounts\.reject/, "the Connect account is never deleted");
});

test("the messages exist in English and Turkish, and the deletion screen tells a business owner", () => {
  assert.equal(apiMessages.en["account.billingStopFailed"], "We couldn’t stop all of your subscriptions, so your account has not been deleted. Please try again or contact us.");
  assert.ok(apiMessages.tr["account.billingStopFailed"]);
  assert.match(customerMessages.en["profile.danger.businessBilling"], /cancelled at once/);
  assert.ok(customerMessages.tr["profile.danger.businessBilling"]);
  const page = read("src/components/ProfilePage.tsx");
  assert.match(page, /\{role === "business" && \([\s\S]{0,200}t\("profile\.danger\.businessBilling"\)/);
});
