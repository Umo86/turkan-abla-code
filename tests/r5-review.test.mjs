import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(path, "utf8");

test("a banned account gets 403, not a 500 server error", () => {
  const source = read("src/lib/serverAuth.ts");
  const thrown = source.match(/throw new Error\("(This account has been suspended[^"]*)"\)/);
  assert.ok(thrown, "ban message present");
  const rule = source.match(/if \((\/[^/]+\/i)\.test\(message\)\) return 403;/);
  assert.ok(rule, "serverErrorStatus maps the ban to 403");
  const pattern = eval(rule[1]);
  assert.ok(pattern.test(thrown[1]), "the 403 rule matches the actual ban message");
  // The ban message must not be caught by the earlier 401 rule either.
  assert.doesNotMatch(thrown[1], /authorization|authorized|token|session|bearer/i);
});

test("an admin account cannot be banned (it would lock the admin panel)", () => {
  const source = read("src/app/api/admin/users/route.ts");
  assert.match(source, /select\("extra, is_admin"\)/);
  assert.match(source, /patch\.isBanned === true && existing\.is_admin === true/);
});

test("card gate (deposit / card-only) on /api/bookings applies to customer accounts only", () => {
  const source = read("src/app/api/bookings/route.ts");
  assert.match(source, /requestedCustomerId === user\.uid && user\.role === "customer"\) \{\s*const bookingMarket/);
});

test("booking-intent sends non-customer accounts back to pay-at-salon instead of refusing", () => {
  const source = read("src/app/api/payments/booking-intent/route.ts");
  assert.doesNotMatch(source, /requireServerRole\(request, \["customer"\]\)/);
  assert.match(source, /user\.role !== "customer"\) \{\s*return NextResponse\.json\(\{ error: t\("payment\.noOnlinePayments"\), onlinePaymentsUnavailable: true \}/);
});

test("booking-intent releases a reserved discount code when no deposit applies", () => {
  const source = read("src/app/api/payments/booking-intent/route.ts");
  const branch = source.slice(source.indexOf("if (!payPath) {"), source.indexOf("depositRequired: false"));
  assert.ok(branch.length > 0);
  // r51 (M1): holds are given back by booking id.
  assert.match(branch, /releasePromotionHold\(promotionApplied\.promotionId, bookingId\)/);
});

test("a deposit booking is confirmed to customer and salon when the payment lands, once", () => {
  const source = read("src/lib/paymentsServer.ts");
  const fn = source.slice(source.indexOf("export async function markPaymentSucceeded"), source.indexOf("export async function markPaymentFailed"));
  assert.match(fn, /\.in\("payment_status", \["pending", "processing"\]\)/, "guarded first flip only");
  assert.match(fn, /payment\.kind === "deposit" \|\| payment\.kind === "full"/, "never for a no-show fee");
  assert.match(fn, /notifyPaidBooking\(paidRow\)/);
  assert.match(source, /sendBookingConfirmationEmail\(payload\)/);
  assert.match(source, /sendBusinessBookingNotification\(payload, "created"\)/);
});

test("a customer backing out of the payment step releases the hold without notice rules or emails", () => {
  const source = read("src/app/api/bookings/route.ts");
  const release = source.indexOf('String(booking.payment_status) === "pending"');
  const notice = source.indexOf("Honour the salon's published notice period");
  assert.ok(release > 0 && release < notice, "unpaid-hold release runs before the notice-period refusal");
  assert.match(source, /expireStalePendingBookings\(admin, \{ bookingId, limit: 1 \}\)/);
  const server = read("src/lib/bookingServer.ts");
  assert.match(server, /options\.bookingId\s*\? query\.eq\("id", options\.bookingId\)\s*: query\.lt\("created_at"/);
});

test("closing the booking modal mid-payment releases the hold; missing Stripe key gets a clear message", () => {
  const modal = read("src/components/BookingModal.tsx");
  assert.match(modal, /depositStep\s*\? \(\) => \{[\s\S]*?handleDepositCancel\(\);\s*onClose\(\);/);
  assert.match(modal, /err\.depositRequired\s*\? t\("modal\.deposit\.unavailable"\)/);
  const lib = read("src/lib/bookings.ts");
  assert.match(lib, /result\.depositRequired === true\) apiError\.depositRequired = true/);
});

test("new hold-in-progress message exists in English and Turkish", () => {
  const source = read("src/lib/i18n/messages/api.ts");
  assert.equal((source.match(/"payment\.holdInProgress":/g) ?? []).length, 2);
});

test("email campaign: mailer set-up happens before the send claim", () => {
  const source = read("src/app/api/admin/campaigns/route.ts");
  const emailPart = source.slice(source.indexOf("const audience = await campaignAudience()"));
  assert.ok(emailPart.indexOf("getResend()") < emailPart.indexOf("claimForSend(admin, id)"));
  assert.match(source, /refundFailed = true/);
});

test("admin delete refuses a booking with a payment still processing", () => {
  const source = read("src/app/api/admin/bookings/route.ts");
  assert.match(source, /\.in\("status", \["processing", "succeeded", "partially_refunded"\]\)\s*\.limit\(1\)/);
});

test("partner-lead emails only become mailto links when they are a bare address", () => {
  const source = read("src/app/gs/components/PartnerLeadsTab.tsx");
  const re = source.match(/return (\/\^[^\n]+\$\/)\.test\(value\)/);
  assert.ok(re);
  const isPlainEmail = (v) => eval(re[1]).test(v);
  assert.equal(isPlainEmail("ayse@salon.co.uk"), true);
  assert.equal(isPlainEmail("a@b.co?cc=x%40evil.com"), false);
  assert.equal(isPlainEmail("a@b.co&body=hi"), false);
  assert.equal(isPlainEmail("javascript:alert(1)@x.com"), false);
  assert.match(source, /isPlainEmail\(lead\.email\) \? <a href=\{`mailto:\$\{lead\.email\}`\}/);
});
