// r54 booking dialog: E6 (real notice period), E7 (email confirmed on
// another device), E13 (discount code preview).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { noticeLineKey } from "../src/lib/bookingRules.ts";
import { bookingMessages } from "../src/lib/i18n/messages/booking.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("E6: the dialog states the salon's own notice period", () => {
  assert.deepEqual(noticeLineKey(1, "24h"), { key: "profile.cancellationPreset.24h" });
  assert.deepEqual(noticeLineKey(2, ""), { key: "profile.cancellationPreset.48h" });
  assert.deepEqual(noticeLineKey(5, ""), { key: "profile.cancellationNoticeDays", vars: { count: 5 } });
  assert.deepEqual(noticeLineKey(0, "free"), { key: "profile.cancellationPreset.free" });
  assert.equal(noticeLineKey(0, "custom"), null);
  const modal = read("src/components/BookingModal.tsx");
  assert.match(modal, /data-booking-notice/);
  assert.match(modal, /depositApplies \? ` \$\{t\("modal\.policyConsentDeposit"\)\}` : ""/);
  for (const page of ["src/app/book/[businessId]/page.tsx", "src/app/embed/book/[businessId]/page.tsx", "src/app/business/[id]/BusinessProfileClient.tsx"]) {
    assert.match(read(page), /noticeDays=\{/, page);
  }
});

test("E6: the general consent line no longer talks about cards or deposits", () => {
  for (const locale of ["en", "tr"]) {
    assert.doesNotMatch(bookingMessages[locale]["modal.policyConsent"], /card|deposit|kart|kapora/i);
    assert.match(bookingMessages[locale]["modal.policyConsentDeposit"], /deposit|kapora/i);
  }
});

test("E7: confirmed on another device - a clear message, then back to the chosen slot", async () => {
  const { finishSetupUrl } = await import("../src/lib/onboarding.ts");
  const slot = "/business/abc?book=1&staffId=s1&serviceId=x&date=2026-12-10&time=10%3A00";
  assert.equal(finishSetupUrl(slot), `/customer?finish=1&redirect=${encodeURIComponent(slot)}`);
  assert.equal(finishSetupUrl("https://evil.example/x"), "/customer?finish=1");
  assert.equal(finishSetupUrl("//evil.example"), "/customer?finish=1");
  assert.equal(finishSetupUrl(undefined), "/customer?finish=1");
  const gate = read("src/components/verify/useConfirmEmailGate.tsx");
  assert.match(gate, /result\.outcome === "wiped"\) \{[\s\S]*?setWiped\(true\);/);
  assert.doesNotMatch(gate, /window\.location\.href = "\/customer\?finish=1"/);
  assert.match(gate, /t\("gate\.wiped\.body"\)/);
  assert.match(read("src/components/BookingModal.tsx"), /useConfirmEmailGate\(\{ wipedReturnTo: bookingReturnHref \}\)/);
  const { verifyMessages } = await import("../src/lib/i18n/messages/verify.ts");
  for (const key of ["gate.wiped.confirmed", "gate.wiped.body", "gate.wiped.return", "gate.wiped.continue"]) {
    assert.ok(verifyMessages.en[key] && verifyMessages.tr[key], key);
  }
});

test("E13: a typed code is checked before Confirm and the new price is shown", async () => {
  const { evaluatePromotionForBooking, promotionRefusalKey } = await import("../src/lib/promotionsServer.ts");
  const { apiMessages } = await import("../src/lib/i18n/messages/api.ts");
  const promo = { id: "p", code: "GOLD15", type: "percentage", value: 15, status: "active", expiresAt: null, maximumUses: null, usedCount: 0, reservedCount: 0, eligibleServiceIds: ["svc-a"], excludedStaffIds: ["s9"], minimumSpendMinor: 0, perCustomerLimit: null, eligibleProductIds: [] };
  const okVerdict = evaluatePromotionForBooking(promo, { serviceId: "svc-a", staffId: "s1", priceMinor: 2500 });
  assert.equal(okVerdict.ok, true);
  assert.equal(okVerdict.discountMinor, 375);
  const wrong = evaluatePromotionForBooking(promo, { serviceId: "svc-b", staffId: "s1", priceMinor: 2500 });
  assert.equal(wrong.code, "service");
  assert.equal(evaluatePromotionForBooking(promo, { serviceId: "svc-a", staffId: "s9", priceMinor: 2500 }).code, "staff");
  for (const code of ["unavailable", "service", "staff", "minimum", "scope"]) {
    const key = promotionRefusalKey(code);
    assert.ok(apiMessages.en[key] && apiMessages.tr[key], key);
  }
  const route = read("src/app/api/promotions/preview/route.ts");
  assert.match(route, /requireServerUser\(request\)/);
  assert.match(route, /enforceDurableRateLimit\(/);
  assert.doesNotMatch(route, /reservePromotion|redeemPromotion/, "preview never holds or uses the code");
  assert.match(route, /price_minor/, "price from the database");
  const modal = read("src/components/BookingModal.tsx");
  assert.match(modal, /fetch\("\/api\/promotions\/preview"/);
  assert.match(modal, /t\("modal\.promoApplied"/);
  assert.match(modal, /data-promo-price/);
  // The booking routes say the refusal in the reader's language too.
  for (const file of ["src/app/api/bookings/route.ts", "src/app/api/payments/booking-intent/route.ts"]) {
    assert.match(read(file), /t\(promotionRefusalKey\(verdict\.code\)\)/, file);
  }
});
