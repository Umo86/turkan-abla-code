import test from "node:test";
import assert from "node:assert/strict";

const {
  resolveBookingActor,
  isCustomerCreated,
  noShowSnapshotFor,
  noShowFeeFromSnapshot,
  businessMovedTooLate,
  countsTowardPlanLimit,
  cancellationRefundMinor,
  BUSINESS_MOVE_NO_SHOW_WINDOW_MS,
} = await import("../src/lib/bookingRules.ts");

const booking = { business_id: "biz", staff_id: "staff-1", customer_id: "cust" };

test("owner is only a business account whose uid is the business", () => {
  assert.equal(resolveBookingActor({ uid: "biz", role: "business" }, booking), "owner");
  assert.equal(resolveBookingActor({ uid: "biz", role: "customer" }, booking), null);
});

test("staff must belong to the business AND be the assigned staff member", () => {
  assert.equal(resolveBookingActor({ uid: "staff-1", role: "staff", businessId: "biz" }, booking), "staff");
  // removed from the business
  assert.equal(resolveBookingActor({ uid: "staff-1", role: "staff", businessId: "other" }, booking), null);
  assert.equal(resolveBookingActor({ uid: "staff-1", role: "staff" }, booking), null);
  // a colleague, not the assignee
  assert.equal(resolveBookingActor({ uid: "staff-2", role: "staff", businessId: "biz" }, booking), null);
  // a customer whose uid was planted as the staff id never gets staff rights
  assert.equal(
    resolveBookingActor({ uid: "cust", role: "customer" }, { ...booking, staff_id: "cust" }),
    "customer"
  );
});

test("customer is the booking's own customer only", () => {
  assert.equal(resolveBookingActor({ uid: "cust", role: "customer" }, booking), "customer");
  assert.equal(resolveBookingActor({ uid: "x", role: "customer" }, booking), null);
  assert.equal(resolveBookingActor({ uid: "x", role: "customer" }, { ...booking, customer_id: null }), null);
});

test("isCustomerCreated", () => {
  assert.equal(isCustomerCreated({ created_by: "c", customer_id: "c" }), true);
  assert.equal(isCustomerCreated({ created_by: "biz", customer_id: "c" }), false);
  assert.equal(isCustomerCreated({ created_by: "biz", customer_id: null }), false);
});

test("no-show snapshot freezes the fee at booking time", () => {
  const snap = noShowSnapshotFor({ type: "percent", percent: 20 }, 5000, "GBP", 1);
  assert.equal(snap.feeMinor, 1000);
  assert.equal(snap.currency, "gbp");
  assert.deepEqual(noShowFeeFromSnapshot({ noShowSnapshot: snap }), { feeMinor: 1000, currency: "gbp" });
});

test("no snapshot or a malformed one means no fee", () => {
  assert.equal(noShowFeeFromSnapshot({}).feeMinor, 0);
  assert.equal(noShowFeeFromSnapshot(null).feeMinor, 0);
  assert.equal(noShowFeeFromSnapshot({ noShowSnapshot: { feeMinor: "x", priceMinor: 100 } }).feeMinor, 0);
  // never above the snapshot price even if the stored fee was tampered with
  assert.equal(noShowFeeFromSnapshot({ noShowSnapshot: { feeMinor: 9999, priceMinor: 100 } }).feeMinor, 100);
  assert.equal(noShowSnapshotFor(null, 5000, "gbp").feeMinor, 0);
});

test("business move inside 24h of start blocks the no-show fee", () => {
  const start = 10 * BUSINESS_MOVE_NO_SHOW_WINDOW_MS;
  assert.equal(businessMovedTooLate({}, start), false);
  assert.equal(businessMovedTooLate({ businessMovedAt: start - BUSINESS_MOVE_NO_SHOW_WINDOW_MS - 1 }, start), false);
  assert.equal(businessMovedTooLate({ businessMovedAt: start - 60_000 }, start), true);
});

test("only confirmed or paid bookings count toward the plan limit", () => {
  assert.equal(countsTowardPlanLimit({ status: "booked", payment_status: "not_required" }), true);
  assert.equal(countsTowardPlanLimit({ status: "booked", payment_status: "paid" }), true);
  assert.equal(countsTowardPlanLimit({ status: "booked", payment_status: "pending" }), false);
  assert.equal(countsTowardPlanLimit({ status: "cancelled", payment_status: "paid" }), false);
  assert.equal(countsTowardPlanLimit({ status: "booked", payment_status: "failed" }), false);
});

test("cancellation refunds follow who cancelled and the policy", () => {
  const base = { refundableMinor: 1000, startMs: 100 * 3600_000, nowMs: 0 };
  assert.equal(cancellationRefundMinor({ ...base, cancelledBy: "business", policyCutoffMs: 999 * 3600_000 }), 1000);
  assert.equal(cancellationRefundMinor({ ...base, cancelledBy: "customer", policyCutoffMs: 0 }), 1000);
  assert.equal(cancellationRefundMinor({ ...base, cancelledBy: "customer", policyCutoffMs: 48 * 3600_000 }), 1000);
  assert.equal(cancellationRefundMinor({ ...base, cancelledBy: "customer", policyCutoffMs: 200 * 3600_000 }), 0);
  assert.equal(cancellationRefundMinor({ ...base, refundableMinor: 0, cancelledBy: "business", policyCutoffMs: 0 }), 0);
});
