// Round 7: emails.
// - J2: a send counts only when Resend accepted it - the SDK reports a 422 or a
//   dropped connection in its result's `error` instead of throwing - so the
//   owner's "Refund needed" says "the customer has been told" only when the
//   customer's email really went.
// The real email functions; fake database and Resend.
import "./helpers/register-server-hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";

const BIZ = "77777777-7777-4777-8777-777777777777";

/**
 * failTo: address -> "422" (Resend answers with an error result) or "drop"
 * (the request fails: the SDK resolves { error } too; "throw" for a thrown error).
 */
function world({ locale = "en", failTo = {}, business = {}, owner = {} } = {}) {
  const sent = [];
  const attempts = [];
  const fake = (globalThis.__fake = {
    queries: [],
    resend: {
      emails: {
        async send(msg) {
          attempts.push(msg.to[0]);
          const mode = failTo[msg.to[0]];
          if (mode === "422") return { data: null, error: { name: "validation_error", statusCode: 422, message: "Invalid `to` field." } };
          if (mode === "drop") return { data: null, error: { name: "application_error", statusCode: null, message: "Unable to fetch data. The request could not be resolved." } };
          if (mode === "throw") throw new TypeError("fetch failed");
          sent.push(msg);
          return { data: { id: "em_1" }, error: null };
        },
      },
    },
  });
  fake.db = (table, q) => {
    if (table === "profiles") return { data: { extra: { locale }, email: "owner@example.invalid", ...owner }, error: null };
    if (table === "businesses") return { data: { settings: { locale }, extra: {}, matching_profile: {}, owner_id: BIZ, ...business }, error: null };
    return { data: q.single ? null : [], error: null };
  };
  return { sent, attempts };
}

const booking = {
  businessId: BIZ,
  bookingId: "bk1",
  customerId: "c1",
  customerEmail: "cust@example.invalid",
  customerName: "Ayse",
  businessName: "Begonya Beauty",
  serviceName: "Brows",
  staffName: "",
  dateStr: "2026-12-20",
  time: "12:00",
  cancellationReason: "Cancelled by business",
};

test("J2: the customer cancellation email reports failure on a 422, a dropped connection or a thrown error", async () => {
  const { sendBookingCancellationEmail } = await import("../src/lib/bookingEmails.ts");
  for (const mode of ["422", "drop", "throw"]) {
    const { attempts } = world({ failTo: { "cust@example.invalid": mode } });
    const result = await sendBookingCancellationEmail({ ...booking, refund: { status: "owed", amountMinor: 1000, currency: "gbp" } });
    assert.equal(attempts.length, 1, `${mode}: the send was tried`);
    assert.equal(result.sent, false, `${mode}: not delivered`);
  }
  const { sent } = world();
  assert.equal((await sendBookingCancellationEmail(booking)).sent, true);
  assert.equal(sent.length, 1);
});

test("J2: the owner's 'Refund needed' says 'not told' when the customer's email failed (as the bookings route decides it)", async () => {
  const { sendBookingCancellationEmail, sendManualRefundNeededEmail } = await import("../src/lib/bookingEmails.ts");
  for (const [mode, told] of [["422", false], ["drop", false], [null, true]]) {
    const { sent } = world({ failTo: mode ? { "cust@example.invalid": mode } : {} });
    const refundNote = { status: "owed", amountMinor: 1000, currency: "gbp" };
    // src/app/api/bookings/route.ts: customerToldOfRefund = sent.sent === true && refundNote?.status === "owed"
    const result = await sendBookingCancellationEmail({ ...booking, refund: refundNote });
    const customerToldOfRefund = result.sent === true && refundNote.status === "owed";
    assert.equal(customerToldOfRefund, told);
    await sendManualRefundNeededEmail({ ...booking, amountMinor: 1000, currency: "gbp", customerTold: false || customerToldOfRefund });
    const ownerMail = sent.find((m) => m.to[0] === "owner@example.invalid");
    if (told) assert.match(ownerMail.text, /The customer has been told you will refund them\./);
    else assert.match(ownerMail.text, /We could not tell the customer about this refund, so please contact them/);
  }
});

test("J2: business, refund-needed and order emails also report a failed send", async () => {
  const { sendBusinessBookingNotification, sendManualRefundNeededEmail, sendOrderCancelledRefundEmail } = await import("../src/lib/bookingEmails.ts");
  world({ failTo: { "owner@example.invalid": "422" } });
  assert.equal((await sendBusinessBookingNotification(booking, "cancelled")).sent, false);
  assert.equal((await sendManualRefundNeededEmail({ ...booking, amountMinor: 1000, currency: "gbp", customerTold: true })).sent, false);
  assert.equal((await sendOrderCancelledRefundEmail({ businessId: BIZ, orderId: "o1", customerId: "c1", businessName: "B", amountMinor: 500, currency: "gbp" })).sent, false);
  world();
  assert.equal((await sendBusinessBookingNotification(booking, "cancelled")).sent, true);
});

test("J4: business closed -> TR reason in Turkish, button to /discover in the reader's language, no 'contact the business', no business contact lines", async () => {
  const { sendBookingCancellationEmail, BUSINESS_CLOSED_REASON } = await import("../src/lib/bookingEmails.ts");
  const published = { extra: { publishEmail: true, businessEmail: "salon@example.invalid", publishPhone: true, phone: "+447700900000" }, business_phone: "+447700900000" };
  for (const [locale, reason, auto, owedOutro, contact] of [
    ["en", /^Reason: The business has closed its account$/, /goes back to your card automatically/, /Begonya Beauty will refund what you paid online to your card/, /contact/i],
    ["tr", /^Gerekçe: İşletme hesabını kapattı$/, /kendiliğinden kartınıza geri döner/, /Begonya Beauty kartınıza iade edecek/, /iletişime geç|ulaşın/],
  ]) {
    let { sent } = world({ locale, business: published });
    await sendBookingCancellationEmail({ ...booking, cancellationReason: BUSINESS_CLOSED_REASON, refund: { status: "refunded", amountMinor: 1000, currency: "gbp" }, businessClosed: true });
    let props = sent[0].react.props;
    assert.match(props.note, reason);
    assert.equal(props.ctaUrl, `https://turkanabla.com/discover?lang=${locale}`);
    assert.doesNotMatch(props.ctaUrl, /\/business\//);
    assert.match(props.outro, auto);
    assert.doesNotMatch(props.outro, contact);
    assert.doesNotMatch(props.intro, contact);
    assert.equal(props.businessEmail, undefined);
    assert.equal(props.businessPhone, undefined);

    ({ sent } = world({ locale, business: published }));
    await sendBookingCancellationEmail({ ...booking, cancellationReason: BUSINESS_CLOSED_REASON, refund: { status: "owed", amountMinor: 1000, currency: "gbp" }, businessClosed: true });
    props = sent[0].react.props;
    assert.match(props.outro, owedOutro);
    assert.doesNotMatch(props.intro, contact, "owed: the business will refund - never 'contact them'");
    assert.doesNotMatch(props.outro, contact);
  }
  // The old stored/sent spellings map to the same label.
  for (const old of ["The business has closed its account.", "The business closed its account"]) {
    const { sent } = world({ locale: "tr" });
    await sendBookingCancellationEmail({ ...booking, cancellationReason: old, businessClosed: true });
    assert.equal(sent[0].react.props.note, "Gerekçe: İşletme hesabını kapattı");
  }
});

test("J4 control: an ordinary cancellation still links to the business and keeps its contact lines", async () => {
  const { sendBookingCancellationEmail } = await import("../src/lib/bookingEmails.ts");
  const { sent } = world({ business: { extra: { publishEmail: true, businessEmail: "salon@example.invalid" } } });
  await sendBookingCancellationEmail(booking);
  const props = sent[0].react.props;
  assert.equal(props.ctaUrl, `https://turkanabla.com/business/${BIZ}`);
  assert.equal(props.businessEmail, "salon@example.invalid");
  assert.match(props.outro, /please contact Begonya Beauty directly/);
});

test("J3: businessEmailLocale - business setting, then the owner's own choice, then the country (TR -> Turkish); only en/tr count", async () => {
  const { businessEmailLocale, settingsWithLocale } = await import("../src/lib/businessLocale.ts");
  assert.equal(businessEmailLocale({ settingsLocale: "tr", ownerLocale: "en", country: "GB" }), "tr");
  assert.equal(businessEmailLocale({ settingsLocale: undefined, ownerLocale: "tr", country: "GB" }), "tr");
  assert.equal(businessEmailLocale({ settingsLocale: "de", ownerLocale: "<script>", country: "tr" }), "tr", "garbage ignored; Türkiye -> Turkish");
  assert.equal(businessEmailLocale({ country: "GB" }), "en");
  assert.equal(businessEmailLocale({}), "en");
  assert.deepEqual(settingsWithLocale({ a: 1, locale: "en" }, "tr"), { a: 1, locale: "tr" });
  assert.deepEqual(settingsWithLocale(null, "en"), { locale: "en" });
  assert.equal(settingsWithLocale({ a: 1 }, "de"), null, "never written for anything but en/tr");
  assert.equal(settingsWithLocale({ a: 1 }, { toString: () => "tr" }), null);
});

test("J3: the owner's 'Refund needed' and diary emails follow the owner's Turkish choice with no settings.locale (the round-7 Sardunya case)", async () => {
  const { sendManualRefundNeededEmail, sendBusinessBookingNotification } = await import("../src/lib/bookingEmails.ts");
  // No business setting (as all 41 businesses on the branch); owner chose Turkish on the site.
  let { sent } = world({ locale: "en", business: { settings: {} }, owner: { extra: { locale: "tr" } } });
  await sendManualRefundNeededEmail({ ...booking, amountMinor: 1000, currency: "gbp", customerTold: true });
  assert.match(sent[0].subject, /^İade gerekiyor: £10/);
  await sendBusinessBookingNotification(booking, "cancelled");
  assert.equal(sent[1].react.props.locale, "tr");
  // No choice anywhere, business in Türkiye -> Turkish; in the UK -> English.
  ({ sent } = world({ business: { settings: {}, matching_profile: { country: "TR" } }, owner: { extra: {} } }));
  await sendManualRefundNeededEmail({ ...booking, amountMinor: 1000, currency: "gbp", customerTold: true });
  assert.match(sent[0].subject, /^İade gerekiyor/);
  ({ sent } = world({ business: { settings: { locale: "fr" }, matching_profile: { country: "GB" } }, owner: { extra: { locale: "xx" } } }));
  await sendManualRefundNeededEmail({ ...booking, amountMinor: 1000, currency: "gbp", customerTold: true });
  assert.match(sent[0].subject, /^Refund needed/);
});

test("J3: switching language while signed in as the OWNER stores it on the business too (real /api/account/locale); others and garbage never write it", async () => {
  const { POST } = await import("../src/app/api/account/locale/route.ts");
  const call = async (role, locale) => {
    const writes = [];
    const fake = (globalThis.__fake = { queries: [], user: { uid: BIZ, email: "o@example.invalid", role } });
    fake.db = (table, q) => {
      if (q.op === "update") { writes.push({ table, values: q.values }); return { data: [], error: null }; }
      if (table === "profiles") return { data: { extra: { other: 1 }, role }, error: null };
      if (table === "businesses") return { data: { settings: { keep: true } }, error: null };
      return { data: null, error: null };
    };
    const res = await POST(new Request("http://localhost/api/account/locale", { method: "POST", headers: { authorization: "Bearer x" }, body: JSON.stringify({ locale }) }));
    return { status: res.status, writes };
  };
  let r = await call("business", "tr");
  assert.equal(r.status, 200);
  assert.deepEqual(r.writes, [
    { table: "profiles", values: { extra: { other: 1, locale: "tr" } } },
    { table: "businesses", values: { settings: { keep: true, locale: "tr" } } },
  ]);
  r = await call("customer", "tr");
  assert.deepEqual(r.writes.map((w) => w.table), ["profiles"], "a customer has no business row to write");
  r = await call("staff", "en");
  assert.deepEqual(r.writes.map((w) => w.table), ["profiles"], "staff never set their employer's language");
  r = await call("business", "de");
  assert.equal(r.status, 400);
  assert.deepEqual(r.writes, [], "never written with anything but en/tr");
});

test("J3: sign-up stores the owner's language on the new business row", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../src/lib/businessOnboardingServer.ts", import.meta.url), "utf8");
  const insert = src.slice(src.indexOf("if (plan.insert) {"), src.indexOf('await admin.from("businesses").insert(row)'));
  assert.match(insert, /settingsWithLocale\(row\.settings, isLocale\(baseExtra\.locale\) \? baseExtra\.locale : locale\)/);
  assert.match(insert, /if \(settings\) row\.settings = settings;/);
});
