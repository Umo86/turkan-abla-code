// r58: the paid "We set up Stripe for you" service (£9 one-off, platform
// Stripe): catalogue rules, phone capture, checkout, webhook idempotency,
// admin list, banner rules, and EN/TR copy.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  STRIPE_SETUP_SERVICE,
  STRIPE_SETUP_SERVICE_PURPOSE,
  isStripeSetupPrice,
  showStripeSetupOffer,
  stripeSetupPriceId,
} from "../src/lib/billingCatalogue.ts";
import { normalizePhone } from "../src/lib/crm/core.ts";
import { unverifiedAccess } from "../src/lib/verifyLater.ts";
import { ownStripeKeysMessages } from "../src/lib/i18n/messages/ownStripeKeys.ts";
import { adminMessages } from "../src/lib/i18n/messages/admin.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the Price id comes only from STRIPE_PRICE_STRIPE_SETUP; missing -> offer hidden", () => {
  assert.equal(STRIPE_SETUP_SERVICE.envVar, "STRIPE_PRICE_STRIPE_SETUP");
  assert.equal(STRIPE_SETUP_SERVICE.priceMinor, 900);
  assert.equal(stripeSetupPriceId({}), null);
  assert.equal(stripeSetupPriceId({ STRIPE_PRICE_STRIPE_SETUP: "" }), null);
  assert.equal(stripeSetupPriceId({ STRIPE_PRICE_STRIPE_SETUP: "prod_123" }), null, "a product id is not a price");
  assert.equal(stripeSetupPriceId({ STRIPE_PRICE_STRIPE_SETUP: " price_1AbC " }), "price_1AbC");
  // No hard-coded Price id anywhere in the code.
  for (const file of ["src/lib/billingCatalogue.ts", "src/lib/stripeSetupServiceServer.ts", "src/app/api/stripe/setup-service/route.ts"]) {
    assert.ok(!/price_1[A-Za-z0-9]{10,}/.test(read(file)), file);
  }
});

test("only an active one-time GBP 9.00 Price is used", () => {
  const good = { active: true, type: "one_time", currency: "gbp", unit_amount: 900 };
  assert.ok(isStripeSetupPrice(good));
  assert.ok(!isStripeSetupPrice({ ...good, active: false }));
  assert.ok(!isStripeSetupPrice({ ...good, type: "recurring" }));
  assert.ok(!isStripeSetupPrice({ ...good, currency: "eur" }));
  assert.ok(!isStripeSetupPrice({ ...good, unit_amount: 9000 }));
  assert.ok(!isStripeSetupPrice(null));
});

test("banner rules: hidden without a price, once keys are connected, or with an open request", () => {
  assert.equal(showStripeSetupOffer({ priceConfigured: true, ownKeysConnected: false, openRequest: false }), true);
  assert.equal(showStripeSetupOffer({ priceConfigured: false, ownKeysConnected: false, openRequest: false }), false);
  assert.equal(showStripeSetupOffer({ priceConfigured: true, ownKeysConnected: true, openRequest: false }), false);
  assert.equal(showStripeSetupOffer({ priceConfigured: true, ownKeysConnected: false, openRequest: true }), false);
  const route = read("src/app/api/stripe/own-keys/route.ts");
  assert.match(route, /requestedAt: open && !status\.connected \? open\.paidAt : null/, "'Setup requested on <date>' instead of the banner");
});

test("phone numbers are normalised to E.164 (or dropped)", () => {
  assert.equal(normalizePhone("+44 7911 123456"), "+447911123456");
  assert.equal(normalizePhone("07911 123456", "GB"), "+447911123456");
  assert.equal(normalizePhone("0044 7911 123456"), "+447911123456");
  assert.equal(normalizePhone("+49 30 1234567"), "+49301234567");
  assert.equal(normalizePhone("call me"), "");
  assert.equal(normalizePhone(""), "");
  const server = read("src/lib/stripeSetupServiceServer.ts");
  assert.match(server, /normalizePhone\(session\.customer_details\?\.phone, "GB"\) \|\| null/);
  const sql = read("supabase/migrations/0069_business_stripe_keys.sql");
  assert.match(sql, /contact_phone is null or contact_phone ~ '\^\\\+\[1-9\]\[0-9\]\{6,14\}\$'/);
});

test("checkout: PLATFORM Stripe, one-off, price checked, phone collected and prefilled, back to the Payments tab", () => {
  const server = read("src/lib/stripeSetupServiceServer.ts");
  const fn = server.slice(server.indexOf("export async function startSetupCheckout"), server.indexOf("function ownerEmail"));
  assert.match(fn, /const stripe = getStripe\(\);/, "the platform client");
  assert.ok(!/stripeAccount|loadOwnKeys|businessStripeKeys/.test(fn), "never a business key or Connect");
  // Round 5 (G9): the price is checked fresh by setupPriceUsable (also cached for the banner).
  assert.match(fn, /forgetSetupPriceCheck\(\);\s*\n\s*if \(!\(await setupPriceUsable\(\)\)\) throw new SetupServiceUnavailableError\(\);/);
  assert.match(server, /usable = isStripeSetupPrice\(await getStripe\(\)\.prices\.retrieve\(priceId\)\);/);
  assert.match(fn, /mode: "payment"/);
  assert.match(fn, /line_items: \[\{ price: priceId, quantity: 1 \}\]/);
  assert.match(fn, /phone_number_collection: \{ enabled: true \}/);
  assert.match(fn, /stripe\.customers\.update\(customer, \{ phone: savedPhone \}\)/, "Checkout prefills the saved phone");
  assert.match(fn, /success_url: `\$\{input\.origin\}\/dashboard\?tab=payouts&setup=paid`/);
  assert.match(fn, /cancel_url: `\$\{input\.origin\}\/dashboard\?tab=payouts&setup=cancelled`/);
  assert.match(fn, /purpose: STRIPE_SETUP_SERVICE_PURPOSE/);
  assert.equal(STRIPE_SETUP_SERVICE_PURPOSE, "stripe_setup_service");
});

test("purchase route: owner only, App Check, rate limit, verify-later block, refusals", () => {
  const route = read("src/app/api/stripe/setup-service/route.ts");
  assert.match(route, /await requireAppCheck\(request\);\s*\n\s*const user = await requireServerRole\(request, \["business"\]\);\s*\n\s*await enforceDurableRateLimit\(`stripe-setup-service:\$\{user\.uid\}`/);
  assert.match(route, /hasOwnKeysRow\(user\.uid\)[\s\S]{0,120}already_connected/);
  assert.match(route, /openSetupRequest\(user\.uid\)[\s\S]{0,120}already_requested/);
  assert.match(route, /SetupServiceUnavailableError[\s\S]{0,120}status: 503/);
  assert.equal(unverifiedAccess("POST", "/api/stripe/setup-service").access, "block");
  // Any plan may buy it: no plan check.
  assert.ok(!/resolveBusinessPlan|canUse|plan/i.test(route.replace(/\/\*\*[\s\S]*?\*\//, "")));
});

test("webhook: recorded once per session, owner and team emailed only by the first delivery", () => {
  const webhook = read("src/app/api/stripe/webhook/route.ts");
  assert.match(webhook, /if \(purpose === STRIPE_SETUP_SERVICE_PURPOSE\) \{\s*\n\s*if \(session\.payment_status !== "paid"\) return;\s*\n\s*await recordSetupPayment\(session\);/);
  const server = read("src/lib/stripeSetupServiceServer.ts");
  const fn = server.slice(server.indexOf("export async function recordSetupPayment"), server.indexOf("export interface AdminSetupRequest"));
  assert.match(fn, /onConflict: "stripe_session_id", ignoreDuplicates: true/);
  assert.match(fn, /if \(!inserted\) return false;/);
  assert.ok(fn.indexOf("if (!inserted) return false;") < fn.indexOf("emails.send"), "emails only after a first insert");
  assert.match(fn, /contact_phone: contactPhone/);
  assert.match(fn, /`Phone: \$\{contactPhone \|\| "-"\}`/, "the team email carries the phone");
  assert.match(fn, /ownerEmail\(locale, businessName, contactPhone\)/);
  assert.match(fn, /amount_total \?\? 0\) < STRIPE_SETUP_SERVICE\.priceMinor/);
  const sql = read("supabase/migrations/0069_business_stripe_keys.sql");
  assert.match(sql, /stripe_session_id text not null unique/);
  assert.match(sql, /check \(status in \('open', 'done'\)\)/);
});

test("owner confirmation email names the phone we will call", () => {
  const server = read("src/lib/stripeSetupServiceServer.ts");
  assert.match(server, /We'll call you on \$\{phone\} or email you within 1 working day/);
  assert.match(server, /1 iş günü içinde sizi \$\{phone\} numarasından arayacağız/);
});

test("admin /gs: list with business, email, tap-to-call phone, paid date, status and mark done (audited)", () => {
  const route = read("src/app/api/admin/stripe-setup/route.ts");
  assert.match(route, /await requireAdmin\(request\)/);
  assert.match(route, /markSetupRequest\(id, status, adminUser\.uid\)/);
  assert.match(route, /writeAdminAudit\(/);
  const tab = read("src/app/gs/components/StripeSetupTab.tsx");
  assert.match(tab, /href=\{`tel:\$\{row\.contactPhone\}`\}/);
  assert.match(tab, /isE164\(row\.contactPhone\)/, "only a clean E.164 number becomes a tel: link");
  assert.match(tab, /row\.businessName/);
  assert.match(tab, /row\.paidAt/);
  assert.match(tab, /stripeSetup\.markDone/);
  assert.match(read("src/app/gs/page.tsx"), /activeTab === "stripeSetup" && <StripeSetupTab/);
  for (const key of ["nav.stripeSetup", "stripeSetup.title", "stripeSetup.col.phone", "stripeSetup.markDone"]) {
    assert.ok(adminMessages.en[key] && adminMessages.tr[key], key);
  }
});

test("banner copy: EN/TR, says we will call, button 'Get help for £9'", () => {
  const { en, tr } = ownStripeKeysMessages;
  assert.equal(en["setupService.cta"], "Get help for £9");
  assert.match(en["setupService.body"], /£9 \(one-off\)/);
  assert.match(en["setupService.body"], /call you/);
  assert.match(tr["setupService.body"], /arar/);
  assert.match(en["setupService.paid"], /within 1 working day/);
  assert.match(en["setupService.requested"], /\{date\}/);
  assert.match(tr["setupService.requested"], /\{date\}/);
  const ui = read("src/components/OwnStripeKeys.tsx");
  assert.match(ui, /fetch\("\/api\/stripe\/setup-service", \{ method: "POST"/);
  // Above the key form, and again when the keys are refused.
  assert.ok(ui.indexOf("<SetupServiceBanner") < ui.indexOf("<form"));
  assert.match(ui, /\{formError && !status\.connected && \(\s*\n\s*<SetupServiceBanner/);
});
