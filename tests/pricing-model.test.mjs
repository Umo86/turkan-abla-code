import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const pricing = await import("../src/lib/pricingModel.ts");
const {
  effectiveLimits,
  firstPlanWithStore,
  plansWithStore,
  pricingModelFor,
  pricingModelForCountry,
  shopVisibleToCustomers,
  storeAccess,
  upgradeTargetFor,
} = pricing;
const { PLANS, PLAN_IDS, canUseStore } = await import("../src/lib/plans.ts");
const { EU_MARKET_COUNTRY_CODES, BUSINESS_COUNTRY_CODES } = await import("../src/lib/markets.ts");
const { planPatchFromSubscription } = await import("../src/lib/planBilling.ts");
const { marketingMessages } = await import("../src/lib/i18n/messages/marketing.ts");
const { dashboardMessages } = await import("../src/lib/i18n/messages/dashboard.ts");

const read = (path) => readFileSync(path, "utf8");

// Owner decision (5 Dec 2026), pinned: ONE pricing model everywhere. Bronze
// (free), Silver and Gold at the same GBP prices in the UK, Europe and Turkey,
// and no commission on any booking. The country only decides the currency of
// the business's own prices and whether card payments exist (not in Turkey).

// ---------------------------------------------------------------------------
// The shared helper
// ---------------------------------------------------------------------------

test("every supported country gets the same plans; only currency and card availability differ", () => {
  const reference = pricingModelForCountry("GB");
  for (const code of BUSINESS_COUNTRY_CODES) {
    const model = pricingModelForCountry(code);
    assert.deepEqual(model.planIds, PLAN_IDS, code);
    assert.equal(model.billingCurrency, "GBP", code);
    assert.equal("kind" in model, false, `${code}: no second pricing model`);
    assert.equal("commission" in model, false, `${code}: no commission flag`);
    assert.equal("membershipMonthlyMinor" in model, false, `${code}: no membership price`);
    assert.deepEqual(Object.keys(model).sort(), Object.keys(reference).sort(), code);
  }
  assert.equal(pricingModelForCountry("GB").bookingCurrency, "GBP");
  assert.equal(pricingModelForCountry("DE").bookingCurrency, "EUR");
  assert.equal(pricingModelForCountry("TR").bookingCurrency, "TRY");
  assert.equal(pricingModelForCountry("GB").onlinePayments, true);
  assert.equal(pricingModelForCountry("DE").onlinePayments, true);
  assert.equal(pricingModelForCountry("TR").onlinePayments, false, "no Stripe accounts for Turkish businesses");
  assert.equal(pricingModelForCountry("TR").feesInDifferentCurrency, true, "GBP plan fee, lira prices");
});

test("plan prices are identical for every market (there is one price list)", () => {
  assert.equal(PLANS.free.monthlyMinor, 0);
  assert.equal(PLANS.small.monthlyMinor, 2000);
  assert.equal(PLANS.small.annualMinor, 20000);
  assert.equal(PLANS.big.monthlyMinor, 3500);
  assert.equal(PLANS.big.annualMinor, 30000);
  for (const plan of Object.values(PLANS)) {
    assert.equal("commission" in plan, false, `${plan.id} carries no commission rate`);
    assert.equal("prices" in plan, false, `${plan.id} has one GBP price, not one per market`);
  }
});

test("limits and upgrade prompts are the plan's, in every country", () => {
  for (const country of ["GB", "DE", "CH", "TR"]) {
    for (const plan of PLAN_IDS) {
      assert.deepEqual(effectiveLimits(plan), { bookingsPerMonth: PLANS[plan].bookingsPerMonth, staff: PLANS[plan].staffLimit }, `${country} ${plan}`);
    }
  }
  assert.equal(upgradeTargetFor("free"), "small");
  assert.equal(upgradeTargetFor("small"), "big");
  assert.equal(upgradeTargetFor("big"), null);
});

test("a missing or unsupported country is the UK model, flagged as unsupported", () => {
  // Every real country is supported since 5 Dec 2026; "XX" is not a country.
  assert.equal(pricingModelForCountry("US").countrySupported, true);
  assert.equal(pricingModelForCountry("US").bookingCurrency, "GBP");
  assert.equal(pricingModelForCountry("US").onlinePayments, false);
  for (const missing of [undefined, null, "", "XX"]) {
    const model = pricingModelForCountry(missing);
    assert.equal(model.market, "GB", String(missing));
    assert.equal(model.countrySupported, false, String(missing));
  }
  assert.equal(pricingModelFor(undefined).countrySupported, false);
  assert.equal(pricingModelFor({}).countrySupported, false);
  for (const code of EU_MARKET_COUNTRY_CODES) {
    assert.equal(pricingModelForCountry(` ${code.toLowerCase()} `).market, "EU", code);
  }
  for (const code of ["TR", "tr", " Tr "]) assert.equal(pricingModelForCountry(code).market, "TR", code);
});

test("the Turkey membership and the per-market pricing switch are gone", () => {
  const lib = read("src/lib/pricingModel.ts");
  assert.doesNotMatch(lib, /membership"|MembershipPricingModel|checkoutRefusal|PricingTabId|initialPricingTab/);
  const page = read("src/app/pricing/page.tsx");
  assert.doesNotMatch(page, /MarketTabs|MarketScope|trMembershipCard|market=tr/);
  for (const locale of ["en", "tr"]) {
    const m = marketingMessages[locale];
    for (const key of Object.keys(m)) {
      assert.ok(!key.startsWith("pricing.tr.") && !key.startsWith("market."), `${locale} ${key} should be gone`);
    }
  }
});

test("every online charge path re-reads the business's CURRENT market and payment methods", () => {
  const payments = read("src/lib/paymentsServer.ts");
  assert.match(payments, /if \(!vendor\.onlinePayments\) throw/);
  assert.match(payments, /if \(!vendor\.cardEnabled\) throw/);
  assert.match(payments, /if \(!takesOnlinePayments\(noShowCountry\)\) return null/);
  assert.match(payments, /if \(!effectivePaymentMethodsForRow\(business\)\.card\) return null/);
  assert.match(read("src/app/api/payments/booking-intent/route.ts"), /effectivePaymentMethodsForRow\(business\)/);
  assert.match(read("src/app/api/bookings/route.ts"), /effectivePaymentMethodsForRow\(business\)/);
  assert.match(read("src/app/api/checkout/route.ts"), /!vendor\.onlinePayments \|\| !vendor\.cardEnabled/);
  assert.match(read("src/lib/commerceServer.ts"), /vendor\.onlinePayments && vendor\.cardEnabled/);
  assert.match(read("src/app/api/jobs/route.ts"), /const methods = effectivePaymentMethodsForRow\(business\);/);
  assert.match(read("src/app/api/stripe/create-connect-account/route.ts"), /!takesOnlinePayments\(matchingProfile\.country\)/);
});

// ---------------------------------------------------------------------------
// The online shop: Silver and Gold have it, Bronze does not (PLANS[plan].store)
// ---------------------------------------------------------------------------

test("shop: read from the plan's store flag - Bronze refused, Silver and Gold allowed", () => {
  assert.equal(PLANS.free.store, false);
  assert.equal(PLANS.small.store, true);
  assert.equal(PLANS.big.store, true);
  assert.deepEqual(plansWithStore(), PLAN_IDS.filter((id) => PLANS[id].store));
  assert.deepEqual(plansWithStore(), ["small", "big"]);
  assert.equal(firstPlanWithStore(), "small");
  for (const country of ["GB", "DE", "CH", "NO"]) {
    const model = pricingModelFor(country);
    assert.equal(storeAccess(model, "free"), "upgrade", `${country} Bronze is locked with an upgrade prompt`);
    assert.equal(storeAccess(model, "small"), "open", `${country} Silver`);
    assert.equal(storeAccess(model, "big"), "open", `${country} Gold`);
    assert.equal(storeAccess(model, "gold"), "upgrade", "an unknown plan id is Bronze, never a paid plan");
    assert.equal(storeAccess(model, null), "upgrade");
  }
  for (const plan of PLAN_IDS) {
    assert.equal(shopVisibleToCustomers(plan), PLANS[plan].store, plan);
    assert.equal(shopVisibleToCustomers(plan), canUseStore(plan), plan);
  }
  assert.equal(shopVisibleToCustomers(undefined), false);
});

test("shop on downgrade: products are hidden, not deleted, and return on upgrade", () => {
  const env = { STRIPE_PRICE_SMALL_MONTHLY: "price_sm", STRIPE_PRICE_BIG_MONTHLY: "price_bm" };
  const live = planPatchFromSubscription({ subscriptionId: "sub_1", status: "active", priceIds: ["price_sm"] }, env, null);
  assert.equal(live.plan_id, "small");
  assert.equal(shopVisibleToCustomers(live.plan_id), true);
  assert.equal(storeAccess(pricingModelFor("GB"), live.plan_id), "open");
  // The Silver subscription ends: the row goes back to Bronze...
  const ended = planPatchFromSubscription(
    { subscriptionId: "sub_1", status: "canceled", priceIds: ["price_sm"] },
    env,
    { stripe_subscription_id: "sub_1", plan_id: "small", plan_expires_at: null }
  );
  assert.equal(ended.plan_id, "free");
  // ...so the shop disappears for customers and locks for the owner...
  assert.equal(shopVisibleToCustomers(ended.plan_id), false);
  assert.equal(storeAccess(pricingModelFor("GB"), ended.plan_id), "upgrade");
  // ...and upgrading again brings it straight back (the rows were never touched).
  const again = planPatchFromSubscription({ subscriptionId: "sub_2", status: "active", priceIds: ["price_bm"] }, env, ended);
  assert.equal(shopVisibleToCustomers(again.plan_id), true);
  // Nothing in the product routes deletes a row: "delete" only deactivates.
  const route = read("src/app/api/products/route.ts");
  assert.doesNotMatch(route, /\.delete\(\)/);
  assert.match(route, /update\(\{ active: false \}\)/);
});

test("shop: the server refuses Bronze on create, edit and publish, and hides its products from customers", () => {
  const route = read("src/app/api/products/route.ts");
  const post = route.slice(route.indexOf("export async function POST"), route.indexOf("export async function PATCH"));
  const patch = route.slice(route.indexOf("export async function PATCH"), route.indexOf("export async function DELETE"));
  const get = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
  assert.match(post, /if \(!canUseStore\(await resolveBusinessPlan\(user\.uid\)\)\) \{\s*return NextResponse\.json\(\{ error: t\(STORE_REFUSAL_KEY\), planLimitReached: true \}, \{ status: 403 \}\)/);
  assert.ok(post.indexOf("canUseStore(") < post.indexOf('.insert(row)'), "refused before the insert");
  // Editing (and so re-publishing with active:true) is refused; only switching a product OFF is allowed.
  assert.match(patch, /if \(body\.active !== false && !canUseStore\(await resolveBusinessPlan\(user\.uid\)\)\)/);
  assert.ok(patch.indexOf("canUseStore(") < patch.indexOf(".update(row)"), "refused before the update");
  // A customer (or anyone who is not the owner) gets no products from a Bronze business.
  assert.match(get, /if \(!owner && !canUseStore\(await resolveBusinessPlan\(businessId\)\)\) return NextResponse\.json\(\{ products: \[\] \}\)/);
  // The public profile and the shop checkout apply the same flag.
  assert.match(read("src/app/api/businesses/route.ts"), /const visibleProducts = canUseStore\(plan\) \? products : \[\];/);
  assert.match(read("src/lib/commerceServer.ts"), /if \(!canUseStore\(plan\)\) throw new Error\("This shop is not currently available for checkout\."\)/);
  // No route compares plan ids to decide the shop.
  for (const file of ["src/app/api/products/route.ts", "src/app/api/businesses/route.ts", "src/lib/commerceServer.ts"]) {
    assert.doesNotMatch(read(file), /plan === "(small|big|free)"/, file);
  }
  // The refusal is the same everywhere: the shop comes with the paid plans.
  assert.match(route, /const STORE_REFUSAL_KEY = "products\.paidPlanRequired" as const;/);
});

test("shop: the dashboard renders the product editor only when the plan includes the shop", () => {
  const page = read("src/app/dashboard/page.tsx");
  assert.match(page, /const shop = pricing === null \|\| !planLoaded \? null : storeAccess\(pricing, plan\);/);
  assert.match(page, /activeTab === "products" && shop === "open" && <StoreManager \/>/);
  assert.match(page, /<ShopLockedCard access=\{shop\} plan=\{plan\}/);
  assert.equal((page.match(/<StoreManager \/>/g) || []).length, 1, "one place renders the editor");
  assert.doesNotMatch(page, /plan === "(small|big|free)"/);
  const card = read("src/components/ShopLockedCard.tsx");
  assert.match(card, /plansWithStore\(\)/);
  assert.match(card, /firstPlanWithStore\(\)/);
  assert.doesNotMatch(card, /StoreManager|\/api\/products/, "the locked card has no way to create or edit a product");
  // Turkey: the shop is paid for online, and card payments do not exist there.
  assert.equal(storeAccess(pricingModelFor("TR"), "free"), "unavailable");
  assert.equal(storeAccess(pricingModelFor("TR"), "big"), "unavailable");
  for (const locale of ["en", "tr"]) {
    assert.match(dashboardMessages[locale]["shopLocked.title"], /\{plans\}/);
    assert.ok(dashboardMessages[locale]["shopLocked.kept"].other.includes("{count}"));
  }
});

test("shop copy: included on Silver and Gold, not on Bronze, in both languages", () => {
  for (const locale of ["en", "tr"]) {
    const m = marketingMessages[locale];
    assert.match(m["pricing.faq.shop.a"], /\{smallPlan\}/);
    assert.match(m["pricing.faq.shop.a"], /\{bigPlan\}/);
    assert.match(m["pricing.faq.shop.a"], /\{freePlan\}/);
    assert.match(m["giftCards.cta.sub"], /\{smallPlan\}.*\{bigPlan\}/);
    // The Bronze card never lists the shop; the Silver card does.
    for (const key of Object.keys(m).filter((k) => k.startsWith("pricing.card.free.h"))) {
      assert.doesNotMatch(String(m[key]), /shop|mağaza/i, `${locale} ${key}`);
    }
    assert.match(m["pricing.card.small.h4"], /shop|mağaza/i);
  }
  // The comparison table's shop row is computed from the flag, not typed.
  const copy = read("src/lib/pricingCopy.ts");
  assert.match(copy, /free: PLANS\.free\.store \? included : none,\s*small: PLANS\.small\.store \? included : none,\s*big: PLANS\.big\.store \? included : none,/);
});

test("shop: Bronze gets no 'Sell gift cards' setup nudge; Silver/Gold and an unknown plan keep it; Turkey never", async () => {
  const { describeBusinessSetup } = await import("../src/lib/businessSetup.ts");
  const ids = (input) => describeBusinessSetup({ staffCount: 0, serviceCount: 0, ...input }).map((step) => step.id);
  assert.ok(!ids({ storeIncluded: false }).includes("giftcards"));
  assert.ok(ids({ storeIncluded: true }).includes("giftcards"));
  assert.ok(ids({}).includes("giftcards"));
  assert.ok(!ids({ storeIncluded: true, onlinePayments: false }).includes("giftcards"));
  // The dashboard card is the set-up checklist now (business sign-up v2):
  // the same rule, with the plan's shop read on the server.
  const { describeChecklist } = await import("../src/lib/setupChecklist.ts");
  const base = { matching: { country: "GB" }, extra: {}, hours: [], services: [], staffCount: 0 };
  const has = (input) => describeChecklist({ ...base, ...input }).some((item) => item.id === "giftcards");
  assert.equal(has({ storeIncluded: false }), false, "Bronze: no gift-card item");
  assert.equal(has({ storeIncluded: true }), true, "Silver/Gold: offered");
  assert.equal(has({ storeIncluded: true, matching: { country: "TR" } }), false, "Turkey: never");
  assert.match(read("src/lib/businessSetupServer.ts"), /storeIncluded: canUseStore\(plan\)/);
});

test("gift cards are shop products: the only purchase path (commerce checkout) refuses a plan without the shop", () => {
  const commerce = read("src/lib/commerceServer.ts");
  assert.match(commerce, /if \(!canUseStore\(plan\)\) throw new Error\("This shop is not currently available for checkout\."\)/);
  assert.match(read("src/app/api/businesses/route.ts"), /const visibleProducts = canUseStore\(plan\) \? products : \[\]/);
});
