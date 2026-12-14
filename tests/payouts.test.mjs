import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Imports the REAL module (Node strips the types), same rule as
// no-commission.test.mjs: the owner reads these numbers as what they are paid.
const {
  payoutsTabVisible,
  connectStateOf,
  currentSetupStep,
  payoutsBlockedByRequirements,
  canOpenExpressDashboard,
  requirementCategories,
  paymentSplit,
  paymentDisplayStatus,
  toMinor,
  firstNameOf,
  LISTED_PAYMENT_STATUSES,
} = await import("../src/lib/payouts.ts");
const { ledgerFor } = await import("../src/lib/onlineCharge.ts");

const read = (path) => readFileSync(path, "utf8");

// ---------------------------------------------------------------------------
// express-dashboard-link: owner only, never an account id from input
// ---------------------------------------------------------------------------

const LINK_ROUTE = "src/app/api/stripe/express-dashboard-link/route.ts";

test("express-dashboard-link is POST only and authenticates every call", () => {
  const source = read(LINK_ROUTE);
  const handlers = source.match(/export async function (GET|POST|PATCH|DELETE|PUT)\b/g) ?? [];
  assert.deepEqual(handlers, ["export async function POST"]);
  assert.match(source, /await requireServerUser\(req\)/);
});

test("express-dashboard-link requires the business owner role and refuses banned accounts", () => {
  const source = read(LINK_ROUTE);
  assert.match(source, /user\.role !== "business"/);
  assert.match(source, /isBanned === true/);
  // requireServerUser itself refuses banned accounts too (the front door).
  assert.match(read("src/lib/serverAuth.ts"), /resolved\.isBanned === true/);
});

test("express-dashboard-link reads the account id from the caller's own row, never from input", () => {
  const source = read(LINK_ROUTE);
  assert.doesNotMatch(source, /req\.json\(|request\.json\(|\.formData\(|searchParams|new URL\(req/);
  assert.match(source, /\.eq\("id", user\.uid\)/);
  assert.match(source, /createLoginLink\(accountId\)/);
  assert.match(source, /const accountId = \(business\.stripe_connect_account_id/);
  assert.match(source, /enforceDurableRateLimit\(`express-dashboard:\$\{user\.uid\}`/);
  // Turkey takes no online payments: no Stripe dashboard to open.
  assert.match(source, /takesOnlinePayments\(/);
});

// ---------------------------------------------------------------------------
// payments list: scoped to the caller's business
// ---------------------------------------------------------------------------

const LIST_ROUTE = "src/app/api/payouts/payments/route.ts";

test("payments list is GET only, owner only and scoped to the caller's business", () => {
  const source = read(LIST_ROUTE);
  const handlers = source.match(/export async function (GET|POST|PATCH|DELETE|PUT)\b/g) ?? [];
  assert.deepEqual(handlers, ["export async function GET"]);
  assert.match(source, /await requireServerUser\(req\)/);
  assert.match(source, /user\.role !== "business"/);
  assert.match(source, /\.from\("booking_payments"\)[\s\S]*?\.eq\("business_id", user\.uid\)/);
  assert.match(source, /\.from\("bookings"\)[\s\S]*?\.eq\("business_id", user\.uid\)/);
  assert.match(source, /\.limit\(LIMIT\)/);
  assert.match(source, /const LIMIT = 20;/);
  // No caller-chosen business, booking or account.
  assert.doesNotMatch(source, /searchParams|req\.json\(|businessId\s*=\s*.*(query|body|params)/);
});

test("payments list never returns Stripe ids, emails or full customer names", () => {
  const source = read(LIST_ROUTE);
  const select = source.match(/\.from\("booking_payments"\)\s*\.select\("([^"]+)"\)/)?.[1] ?? "";
  assert.ok(select.length > 0);
  assert.doesNotMatch(select, /stripe_|customer_id|last_error/);
  assert.doesNotMatch(source, /customer_email/);
  assert.match(source, /firstNameOf\(booking\.customer_name\)/);
});

test("connect-status returns what Stripe still needs, as keys only", () => {
  const source = read("src/app/api/stripe/connect-status/route.ts");
  assert.match(source, /requirementsDue/);
  assert.match(source, /disabledReason/);
});

test("Stripe sends the owner back to the Payouts tab", () => {
  const source = read("src/app/api/stripe/create-connect-account/route.ts");
  assert.match(source, /\/dashboard\?tab=payouts&connect=return/);
  assert.match(source, /\/dashboard\?tab=payouts&connect=refresh/);
  assert.doesNotMatch(source, /tab=settings&connect/);
});

// ---------------------------------------------------------------------------
// Commission / "you receive" maths
// ---------------------------------------------------------------------------

test("a paid payment since 5 Dec 2026: no commission, you receive the whole amount", () => {
  for (const plan of ["free", "small", "big"]) {
    for (const gross of [500, 999, 1001, 2550, 4999, 12345]) {
      const ledger = ledgerFor(gross, "new", "marketplace", plan);
      const view = paymentSplit({
        status: "succeeded",
        gross_minor: String(ledger.grossMinor),
        commission_minor: String(ledger.commissionMinor),
        refunded_minor: "0",
        refunded_commission_minor: "0",
      });
      assert.equal(view.status, "paid");
      assert.equal(view.grossMinor, gross);
      assert.equal(view.commissionMinor, ledger.commissionMinor);
      assert.equal(view.youReceiveMinor, ledger.vendorNetMinor, `${plan} ${gross}`);
      assert.equal(view.commissionMinor + view.youReceiveMinor, gross);
      assert.equal(view.youReceiveMinor, gross);
    }
  }
});

test("own-link bookings carry 0% and the owner receives everything", () => {
  const ledger = ledgerFor(4500, "new", "widget", "free");
  const view = paymentSplit({ status: "succeeded", gross_minor: 4500, commission_minor: ledger.commissionMinor });
  assert.equal(view.commissionMinor, 0);
  assert.equal(view.youReceiveMinor, 4500);
});

test("a historical (pre-5-Dec-2026) payment: a partial refund returns its share of commission; totals still reconcile", () => {
  // An old £50 row on Free (15%): commission 750. Refund £20 -> 300 commission reversed.
  const view = paymentSplit({
    status: "partially_refunded",
    gross_minor: "5000",
    commission_minor: "750",
    refunded_minor: "2000",
    refunded_commission_minor: "300",
  });
  assert.equal(view.status, "partially_refunded");
  assert.equal(view.refundedMinor, 2000);
  assert.equal(view.commissionMinor, 450);
  assert.equal(view.youReceiveMinor, 2550);
  assert.equal(view.refundedMinor + view.commissionMinor + view.youReceiveMinor, 5000);
});

test("a full refund leaves nothing for either side", () => {
  const view = paymentSplit({
    status: "refunded",
    gross_minor: 3333,
    commission_minor: 500,
    refunded_minor: 3333,
    refunded_commission_minor: 500,
  });
  assert.equal(view.status, "refunded");
  assert.equal(view.commissionMinor, 0);
  assert.equal(view.youReceiveMinor, 0);
});

test("failed and pending payments moved no money", () => {
  for (const status of ["failed", "canceled", "processing"]) {
    const view = paymentSplit({ status, gross_minor: 2000, commission_minor: 300 });
    assert.equal(view.commissionMinor, 0, status);
    assert.equal(view.youReceiveMinor, 0, status);
    assert.equal(view.grossMinor, 2000, status);
  }
  assert.equal(paymentDisplayStatus("failed"), "failed");
  assert.equal(paymentDisplayStatus("processing"), "pending");
  assert.equal(paymentDisplayStatus("succeeded"), "paid");
});

test("bad ledger values never produce negative or fractional money", () => {
  assert.equal(toMinor("12.5"), 0);
  assert.equal(toMinor(-3), 0);
  assert.equal(toMinor("abc"), 0);
  assert.equal(toMinor("9007199254740993"), 0);
  const view = paymentSplit({ status: "succeeded", gross_minor: 1000, commission_minor: 5000, refunded_minor: 9000 });
  assert.ok(view.youReceiveMinor >= 0);
  assert.ok(Number.isInteger(view.commissionMinor) && Number.isInteger(view.youReceiveMinor));
});

test("abandoned checkouts are not listed", () => {
  assert.ok(!LISTED_PAYMENT_STATUSES.includes("requires_payment_method"));
  assert.ok(!LISTED_PAYMENT_STATUSES.includes("requires_action"));
  assert.ok(LISTED_PAYMENT_STATUSES.includes("succeeded"));
});

test("the Payouts tab shows no plan rate - there is none", () => {
  const pieces = read("src/components/PayoutsPieces.tsx");
  assert.doesNotMatch(pieces, /planRateView|PlanRateView|step2\.(flat|split|none)/);
  // The commission column only appears for an old row that carried one.
  assert.match(pieces, /const showCommission = payments\.some\(\(row\) => row\.commissionMinor > 0\)/);
});

test("first name only", () => {
  assert.equal(firstNameOf("  Ayşe Yılmaz "), "Ayşe");
  assert.equal(firstNameOf(null), "");
});

// ---------------------------------------------------------------------------
// Setup state
// ---------------------------------------------------------------------------

test("connect state and setup step follow Stripe's flags", () => {
  assert.equal(connectStateOf({ accountId: null }), "not_started");
  assert.equal(connectStateOf({ accountId: "acct_1", detailsSubmitted: false }), "details_pending");
  assert.equal(connectStateOf({ accountId: "acct_1", detailsSubmitted: true, requirementsDue: [] }), "verifying");
  assert.equal(
    connectStateOf({ accountId: "acct_1", detailsSubmitted: true, requirementsDue: ["external_account"] }),
    "restricted"
  );
  assert.equal(
    connectStateOf({ accountId: "acct_1", detailsSubmitted: true, disabledReason: "requirements.pending_verification" }),
    "verifying"
  );
  assert.equal(connectStateOf({ accountId: "acct_1", detailsSubmitted: true, chargesEnabled: true }), "charges_enabled");
  assert.equal(
    connectStateOf({ accountId: "acct_1", detailsSubmitted: true, chargesEnabled: true, payoutsEnabled: true }),
    "payouts_enabled"
  );
  assert.equal(currentSetupStep("not_started"), 1);
  assert.equal(currentSetupStep("restricted"), 2);
  assert.equal(currentSetupStep("charges_enabled"), 3);
  assert.equal(currentSetupStep("payouts_enabled"), 4);
  assert.equal(canOpenExpressDashboard({ accountId: "acct_1", detailsSubmitted: false }), false);
  assert.equal(canOpenExpressDashboard({ accountId: "acct_1", detailsSubmitted: true }), true);
});

test("Stripe's own review is 'verifying'; payouts held by due items still ask the owner to act", () => {
  assert.equal(connectStateOf({ accountId: "acct_1", detailsSubmitted: true, disabledReason: "under_review" }), "verifying");
  assert.equal(connectStateOf({ accountId: "acct_1", detailsSubmitted: true, disabledReason: "rejected.other" }), "restricted");
  assert.equal(payoutsBlockedByRequirements("charges_enabled", ["external_account"]), true);
  assert.equal(payoutsBlockedByRequirements("charges_enabled", []), false);
  assert.equal(payoutsBlockedByRequirements("payouts_enabled", ["external_account"]), false);
  const pieces = read("src/components/PayoutsPieces.tsx");
  assert.match(pieces, /payoutsBlocked/);
  assert.match(pieces, /payoutsTab\.state\.charges_enabled\.dueBody/);
});

test("Stripe error text is never echoed by the dashboard-link or status routes", () => {
  for (const path of [LINK_ROUTE, "src/app/api/stripe/connect-status/route.ts"]) {
    assert.match(read(path), /catch \(stripeError: unknown\)/, path);
  }
});

test("the Payouts tab strips ?connect= so a refresh link cannot re-open Stripe on every visit", () => {
  const source = read("src/components/PayoutsTab.tsx");
  assert.match(source, /searchParams\.delete\("connect"\)/);
  assert.match(source, /history\.replaceState/);
});

test("requirement keys group into ID, bank and business details", () => {
  assert.deepEqual(
    requirementCategories([
      "external_account",
      "individual.verification.document",
      "business_profile.url",
      "tos_acceptance.date",
      "individual.dob.day",
    ]),
    ["identity", "bank", "business"]
  );
  assert.deepEqual(requirementCategories(["something_new"]), ["other"]);
  assert.deepEqual(requirementCategories(null), []);
});

// ---------------------------------------------------------------------------
// Who sees the Payouts tab
// ---------------------------------------------------------------------------

test("only UK/EU owners see the Payouts tab; staff and Turkey never do", () => {
  assert.equal(payoutsTabVisible({ role: "business", country: "GB" }), true);
  assert.equal(payoutsTabVisible({ role: "business", country: "DE" }), true);
  assert.equal(payoutsTabVisible({ role: "business", country: "TR" }), false);
  assert.equal(payoutsTabVisible({ role: "business", country: null }), false, "hidden until the country is known");
  assert.equal(payoutsTabVisible({ role: "staff", country: "GB" }), false);
  assert.equal(payoutsTabVisible({ role: "customer", country: "GB" }), false);
  assert.equal(payoutsTabVisible({ role: null, country: "GB" }), false);
});

test("the dashboard gates the Payouts tab on payoutsTabVisible, in the sidebar and the phone bar", () => {
  const source = read("src/app/dashboard/page.tsx");
  assert.match(source, /payoutsTabVisible\(\{ role: profile\?\.role/);
  // r29: one menu model (src/lib/dashboardNav.ts) feeds the sidebar AND the
  // phone bar; the page hands it showPayouts once.
  assert.match(source, /visibleBusinessNav\(\{[^}]*showPayouts,/);
  assert.match(read("src/lib/dashboardNav.ts"), /case "payouts":\s*return ctx\.showPayouts \? "open" : "hidden";/);
  // Settings no longer holds a second full Connect panel.
  assert.doesNotMatch(source, /<StripeConnectPanel/);
  assert.doesNotMatch(read("src/components/payments/PaymentSettingsPanel.tsx"), /<StripeConnectPanel/);
});

test("the staff dashboard has no Payouts tab", () => {
  const source = read("src/app/staff/dashboard/page.tsx");
  assert.doesNotMatch(source, /PayoutsTab|express-dashboard-link|api\/payouts/);
});

test("the Payouts tab tells a business outside the Stripe countries there are no online payments", () => {
  const source = read("src/components/PayoutsTab.tsx");
  assert.match(source, /if \(!online\) return <CountryPaymentsNotice/);
  assert.doesNotMatch(source, /TurkeyPayoutsNotice|isLegacyBusinessCountry/);
  // The notice carries the "help me set this up" links (WhatsApp / email).
  assert.match(read("src/components/PayoutsPieces.tsx"), /export function CountryPaymentsNotice[\s\S]{0,800}<PaymentsHelp cardAvailable=\{false\} \/>/);
});

test("help page has an owner Getting paid section that says there is no commission", () => {
  const source = read("src/app/help/page.tsx");
  assert.match(source, /help\.gettingPaid\.commission"/);
  const copy = read("src/lib/i18n/messages/marketing.ts");
  const entry = copy.match(/"help\.gettingPaid\.commission":[\s\S]*?",\r?\n/)?.[0] ?? "";
  assert.match(entry, /no commission/i);
  assert.doesNotMatch(entry, /\d+%|\{\w*Rate\}/);
});
