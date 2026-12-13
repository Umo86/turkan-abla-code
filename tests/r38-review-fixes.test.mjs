// R38 independent review - regressions for the defects found in the
// no-commission / payment-methods change.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
const read = (rel) => readFileSync(join(root, rel), "utf8");

test("plan checkout: the trial end is fixed for the whole idempotency window", () => {
  // Stripe rejects a reused idempotency key whose parameters changed. With
  // trial_end taken from Date.now(), a second click inside the 10-minute
  // window sent a different trial_end under the same key and failed.
  const server = read("src/lib/subscriptionsServer.ts");
  assert.doesNotMatch(server, /trialEndUnix\(Date\.now\(\)\)/);
  assert.match(server, /trialEndUnix\(\(checkoutWindow \+ 1\) \* PLAN_CHECKOUT_WINDOW_MS\)/);
  assert.match(server, /idempotencyKey: `plan-checkout-\$\{businessId\}-\$\{plan\}-\$\{interval\}-\$\{checkoutWindow\}`/);
});

test("webhook: an owner disconnecting their Stripe account stops card payments", () => {
  // An owner-controlled (full Dashboard) account can disconnect the platform
  // at any time; without this the business kept looking chargeable and every
  // card booking failed at the PaymentIntent.
  // r58: connected-account events are handled by the code shared with the
  // own-keys webhook (src/lib/stripeAccountEvents.ts); Connect only here.
  const webhook = read("src/lib/stripeAccountEvents.ts");
  assert.match(webhook, /case "account\.application\.deauthorized":\s*\n\s*if \(ctx\.kind === "connect"\) await disconnectConnectAccount\(ctx\.ledger\)/);
  assert.match(webhook, /if \(event\.data\.object\.id === ctx\.ledger\) await syncConnectAccount/);
  assert.match(read("src/app/api/stripe/webhook/route.ts"), /dispatchAccountEvent\(event, \{ kind: "connect", ledger: account/);
  const server = read("src/lib/paymentsServer.ts");
  const fn = server.slice(server.indexOf("export async function disconnectConnectAccount"));
  assert.match(fn, /stripe_connect_charges_enabled: false/);
  assert.match(fn, /stripe_connect_account_id: null/);
  assert.match(fn, /\.eq\("stripe_connect_account_id", accountId\)/);
});

test("accepted job quotes respect a card-only business (full prepayment)", async () => {
  const { bookingPaymentOptions } = await import("../src/lib/paymentMethods.ts");
  const none = { type: "none", percent: 0, amountMinor: 0, allowCashBalance: false };
  // Card only, no deposit: the customer must pay the whole price by card.
  assert.deepEqual(
    bookingPaymentOptions({ methods: { cash: false, card: true }, deposit: none, priceMinor: 4000, currency: "gbp", cashBalanceAllowedByPlan: true }).paths,
    ["full"]
  );
  const route = read("src/app/api/jobs/route.ts");
  assert.match(route, /bookingPaymentOptions\(/);
  assert.match(route, /options\.paths\.includes\("full"\) && !options\.paths\.includes\("salon"\)/);
  assert.match(route, /kind: payPath === "full" \? "full" : "deposit"/);
  assert.match(route, /paidInFull: payPath === "full"/);
  // Cash-only (or Stripe not ready) never reaches a card step.
  assert.match(route, /methods: currencyOk \? methods : \{ cash: true, card: false \}/);
  const client = read("src/components/jobs/CustomerJobs.tsx");
  assert.match(client, /paidInFull=\{deposit\.paidInFull\}/);
});
