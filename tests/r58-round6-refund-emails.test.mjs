// Round 6, H3: when a cancelled booking's money must be refunded by the
// business itself (its own Stripe keys are gone), the customer's email never
// says "no further action is needed" - it says the business will refund them
// and to contact the business if they do not hear back. The owner's "Refund
// needed" email says the customer was told only when that is true. EN/TR.
// The real email functions; fake database and Resend.
import "./helpers/register-server-hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { emailMessages } from "../src/lib/i18n/messages/emails.ts";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const BIZ = "88888888-8888-4888-8888-888888888888";

function world(locale) {
  const sent = [];
  const fake = (globalThis.__fake = { queries: [], resend: { emails: { async send(msg) { sent.push(msg); return { id: "em_1" }; } } } });
  fake.db = (table, q) => {
    if (table === "profiles") return { data: { extra: { locale }, email: "owner@example.invalid" }, error: null };
    if (table === "businesses") return { data: { settings: { locale }, extra: {}, matching_profile: {}, owner_id: BIZ }, error: null };
    return { data: q.single ? null : [], error: null };
  };
  return sent;
}

const booking = {
  businessId: BIZ,
  bookingId: "bk1",
  customerId: "c1",
  customerEmail: "cust@example.invalid",
  customerName: "Ayse",
  businessName: "Menekse Nail Bar",
  serviceName: "Gel nails",
  staffName: "",
  dateStr: "2026-12-20",
  time: "12:00",
  cancellationReason: "Cancelled by business",
};

test("H3: refund owed by the business -> the customer email says the business will refund (EN/TR), never 'no further action'", async () => {
  const { sendBookingCancellationEmail } = await import("../src/lib/bookingEmails.ts");
  for (const [locale, will, noAction] of [["en", /Menekse Nail Bar will refund it to you\. If you do not hear back/, /no further action/], ["tr", /tutarını Menekse Nail Bar size iade edecek\. .*iletişime geçmezse/, /yapmanız gereken başka bir şey yok/]]) {
    const sent = world(locale);
    const result = await sendBookingCancellationEmail({ ...booking, refund: { status: "owed", amountMinor: 1000, currency: "gbp" } });
    assert.equal(result.sent, true);
    const intro = sent[0].react.props.intro;
    assert.match(intro, will);
    assert.match(intro, /£10/);
    assert.doesNotMatch(intro, noAction);
  }
});

test("H3: refunded by the site -> 'has been refunded to your card'; nothing paid -> the standard text", async () => {
  const { sendBookingCancellationEmail } = await import("../src/lib/bookingEmails.ts");
  let sent = world("en");
  await sendBookingCancellationEmail({ ...booking, refund: { status: "refunded", amountMinor: 1000, currency: "gbp" } });
  assert.match(sent[0].react.props.intro, /£10 you paid online has been refunded to your card/);
  sent = world("tr");
  await sendBookingCancellationEmail({ ...booking, refund: { status: "refunded", amountMinor: 1000, currency: "gbp" } });
  assert.match(sent[0].react.props.intro, /kartınıza iade edildi/);
  sent = world("en");
  await sendBookingCancellationEmail({ ...booking });
  assert.equal(sent[0].react.props.intro, emailMessages.en["cancellation.intro"]);
});

test("H3: cancellationRefundNote - owed wins over refunded; nothing -> null", async () => {
  const { cancellationRefundNote } = await import("../src/lib/bookingEmails.ts");
  assert.deepEqual(cancellationRefundNote({ issued: [], manual: [{ amountMinor: 1000, currency: "gbp" }] }), { status: "owed", amountMinor: 1000, currency: "gbp" });
  assert.deepEqual(cancellationRefundNote({ issued: [{ amountMinor: 500 }, { amountMinor: 250 }], manual: [], currency: "gbp" }), { status: "refunded", amountMinor: 750, currency: "gbp" });
  assert.equal(cancellationRefundNote({ issued: [], manual: [] }), null);
});

test("H3: the owner email says the customer was told only when they were (EN/TR)", async () => {
  const { sendManualRefundNeededEmail } = await import("../src/lib/bookingEmails.ts");
  const input = { ...booking, amountMinor: 1000, currency: "gbp" };
  for (const [locale, told, notTold] of [
    ["en", /The customer has been told you will refund them\./, /We could not tell the customer about this refund/],
    ["tr", /Müşteriye, iadeyi sizin yapacağınız söylendi\./, /Müşteriye bu iadeyi bildiremedik/],
  ]) {
    let sent = world(locale);
    await sendManualRefundNeededEmail({ ...input, customerTold: true });
    assert.match(sent[0].text, told);
    assert.doesNotMatch(sent[0].text, notTold);
    sent = world(locale);
    await sendManualRefundNeededEmail({ ...input, customerTold: false });
    assert.match(sent[0].text, notTold);
    assert.doesNotMatch(sent[0].text, told);
    assert.match(sent[0].text, locale === "en" ? /Mark as refunded/ : /İade edildi olarak işaretle/);
  }
});

test("H3: the bookings route sends the customer email with the refund note first, then tells the owner what the customer knows", () => {
  const route = read("src/app/api/bookings/route.ts");
  assert.match(route, /refundNote = cancellationRefundNote\(\{ \.\.\.refunds, currency: String\(booking\.currency \|\| "gbp"\) \}\);/);
  assert.match(route, /sendBookingCancellationEmail\(\{ \.\.\.emailPayload\(booking\), cancellationReason, refund: refundNote \}\)/);
  assert.match(route, /customerToldOfRefund = sent\.sent === true && refundNote\?\.status === "owed";/);
  const customerMail = route.indexOf("refund: refundNote })");
  const ownerMail = route.indexOf("await sendManualRefundNeededEmail(");
  assert.ok(customerMail > 0 && ownerMail > customerMail, "the owner email comes after the customer email");
  assert.match(route, /customerTold: byCustomer \|\| customerToldOfRefund/);
});

test("checker: owner email is neutral about who cancelled (TR no longer says the customer did); customer-deleted variant (EN/TR)", async () => {
  const { sendManualRefundNeededEmail } = await import("../src/lib/bookingEmails.ts");
  const input = { ...booking, amountMinor: 1000, currency: "gbp", customerTold: false };
  let sent = world("tr");
  await sendManualRefundNeededEmail(input);
  assert.match(sent[0].text, /Bir randevu iptal edildi ve müşteriye £10/);
  assert.doesNotMatch(sent[0].text, /Bir müşteri randevusunu iptal etti/);
  for (const [locale, deleted, notTold] of [
    ["en", /The customer deleted their Turkan Abla account .*money goes back to their card\./, /please contact them/],
    ["tr", /Müşteri Turkan Abla hesabını sildiği için .*kartına geri döner\./, /iletişime geçip/],
  ]) {
    sent = world(locale);
    await sendManualRefundNeededEmail({ ...input, customerEmail: null, customerDeletedAccount: true });
    assert.match(sent[0].text, deleted);
    assert.doesNotMatch(sent[0].text, notTold);
    assert.doesNotMatch(sent[0].text, /cust@example\.invalid/);
  }
});

test("checker: a customer deleting their account -> the owner gets 'Refund needed' for refunds that fall back to the business", () => {
  // r58 round 7 (J1): moved to src/lib/accountDeletionServer.ts (run before the
  // login goes); behaviour covered by tests/r58-round7-customer-deletion.test.mjs.
  const customerPart = read("src/lib/accountDeletionServer.ts");
  assert.match(customerPart, /const refunds = await refundCancelledBookingPayments\(\{[\s\S]*?cancelledBy: "customer"/);
  assert.match(customerPart, /for \(const item of owed\) \{[\s\S]*?await sendManualRefundNeededEmail\(\{[\s\S]*?customerEmail: null,[\s\S]*?customerTold: false, customerDeletedAccount: true/);
});
