import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  NO_DEPOSIT,
  sanitizeDepositConfig,
  depositMinorFor,
  balanceMinor,
  isDepositChargeable,
  bookingMoneyPlan,
} from "../src/lib/deposits.ts";
import { ledgerFor } from "../src/lib/onlineCharge.ts";

// ---------------------------------------------------------------------------
// Per-service deposits. The rules that move money:
//   - a deposit is clamped to [0, price] - never more than the service costs
//   - the deposit goes to the business in full - no commission (ledgerFor)
//   - a deposit below the £5 online floor can't be charged -> pay in salon
//   - cash balance needs BOTH the service flag AND a plan that permits it
// ---------------------------------------------------------------------------

test("sanitize collapses anything malformed to no-deposit", () => {
  assert.deepEqual(sanitizeDepositConfig(null), NO_DEPOSIT);
  assert.deepEqual(sanitizeDepositConfig("nonsense"), NO_DEPOSIT);
  assert.deepEqual(sanitizeDepositConfig({ type: "weird" }), NO_DEPOSIT);
  // A percent config is clamped to 1-100 and rounded.
  assert.deepEqual(sanitizeDepositConfig({ type: "percent", percent: 250 }), { type: "percent", percent: 100, amountMinor: 0, allowCashBalance: false });
  assert.deepEqual(sanitizeDepositConfig({ type: "percent", percent: 0 }), { type: "percent", percent: 1, amountMinor: 0, allowCashBalance: false });
  // A fixed config keeps only amountMinor.
  assert.deepEqual(sanitizeDepositConfig({ type: "fixed", amountMinor: 1500, allowCashBalance: true }), { type: "fixed", percent: 0, amountMinor: 1500, allowCashBalance: true });
  // allowCashBalance survives even a none-type (a business may keep the toggle).
  assert.equal(sanitizeDepositConfig({ type: "none", allowCashBalance: true }).allowCashBalance, true);
});

test("percent deposit rounds to the nearest penny and never exceeds the price", () => {
  assert.equal(depositMinorFor({ type: "percent", percent: 20, amountMinor: 0, allowCashBalance: false }, 4500), 900);
  // 15% of £33.33 = 499.95p -> 500p
  assert.equal(depositMinorFor({ type: "percent", percent: 15, amountMinor: 0, allowCashBalance: false }, 3333), 500);
  // 100% is the whole price, never more.
  assert.equal(depositMinorFor({ type: "percent", percent: 100, amountMinor: 0, allowCashBalance: false }, 5000), 5000);
});

test("fixed deposit is clamped to the price and never negative", () => {
  assert.equal(depositMinorFor({ type: "fixed", percent: 0, amountMinor: 1000, allowCashBalance: false }, 4500), 1000);
  // A fixed amount above the price can't leave a negative balance.
  assert.equal(depositMinorFor({ type: "fixed", percent: 0, amountMinor: 9000, allowCashBalance: false }, 4500), 4500);
  assert.equal(depositMinorFor(NO_DEPOSIT, 4500), 0);
  assert.equal(depositMinorFor({ type: "fixed", percent: 0, amountMinor: 1000, allowCashBalance: false }, 0), 0);
});

test("balance is price minus deposit, never negative", () => {
  assert.equal(balanceMinor(4500, 900), 3600);
  assert.equal(balanceMinor(4500, 4500), 0);
  assert.equal(balanceMinor(4500, 9000), 0);
});

test("a deposit below the £5 online floor is not chargeable", () => {
  assert.equal(isDepositChargeable(900), true);
  assert.equal(isDepositChargeable(500), true); // exactly the floor
  assert.equal(isDepositChargeable(499), false);
  assert.equal(isDepositChargeable(0), false);
});

test("the deposit goes to the business in full - no commission on any plan", () => {
  // £45 service, 20% deposit = £9: the business receives all £9.
  const price = 4500;
  const deposit = depositMinorFor({ type: "percent", percent: 20, amountMinor: 0, allowCashBalance: false }, price);
  for (const plan of ["free", "small", "big"]) {
    const ledger = ledgerFor(deposit, "new", "marketplace", plan);
    assert.equal(ledger.grossMinor, 900);
    assert.equal(ledger.commissionMinor, 0);
    assert.equal(ledger.vendorNetMinor, 900);
  }
  // The balance is paid at the salon - it never touches Stripe.
  assert.equal(balanceMinor(price, deposit), 3600);
});

test("bookingMoneyPlan: no deposit, or below-floor, or no card => pay in salon", () => {
  // No deposit configured.
  assert.deepEqual(
    bookingMoneyPlan(NO_DEPOSIT, 4500, { canCharge: true, cashBalanceAllowedByPlan: true }),
    { mode: "none", priceMinor: 4500, depositMinor: 0, balanceDueMinor: 4500, balanceMethod: "none" }
  );
  // Deposit configured but the business can't take card payments.
  assert.equal(
    bookingMoneyPlan({ type: "percent", percent: 20, amountMinor: 0, allowCashBalance: true }, 4500, { canCharge: false, cashBalanceAllowedByPlan: true }).mode,
    "none"
  );
  // Deposit below the £5 floor (10% of £30 = £3).
  assert.equal(
    bookingMoneyPlan({ type: "percent", percent: 10, amountMinor: 0, allowCashBalance: true }, 3000, { canCharge: true, cashBalanceAllowedByPlan: true }).mode,
    "none"
  );
});

test("bookingMoneyPlan: cash balance needs BOTH the service flag and the plan", () => {
  const cfg = { type: "percent", percent: 20, amountMinor: 0, allowCashBalance: true };
  // Flag on + plan allows -> cash.
  assert.equal(bookingMoneyPlan(cfg, 4500, { canCharge: true, cashBalanceAllowedByPlan: true }).balanceMethod, "cash");
  // Flag on but plan does NOT allow -> on_day (settle at salon, method unspecified).
  assert.equal(bookingMoneyPlan(cfg, 4500, { canCharge: true, cashBalanceAllowedByPlan: false }).balanceMethod, "on_day");
  // Flag off -> on_day even on a paid plan.
  const noCash = { ...cfg, allowCashBalance: false };
  assert.equal(bookingMoneyPlan(noCash, 4500, { canCharge: true, cashBalanceAllowedByPlan: true }).balanceMethod, "on_day");
  // A 100% deposit leaves no balance, so there is no method at all.
  const full = { type: "percent", percent: 100, amountMinor: 0, allowCashBalance: true };
  const plan = bookingMoneyPlan(full, 4500, { canCharge: true, cashBalanceAllowedByPlan: true });
  assert.equal(plan.balanceDueMinor, 0);
  assert.equal(plan.balanceMethod, "none");
});

test("bookingMoneyPlan deposit split: deposit + balance always reconstructs the price", () => {
  for (const price of [4500, 3333, 999999, 5000, 12345]) {
    for (const cfg of [
      { type: "percent", percent: 20, amountMinor: 0, allowCashBalance: true },
      { type: "percent", percent: 33, amountMinor: 0, allowCashBalance: false },
      { type: "fixed", percent: 0, amountMinor: 1500, allowCashBalance: true },
    ]) {
      const plan = bookingMoneyPlan(cfg, price, { canCharge: true, cashBalanceAllowedByPlan: true });
      if (plan.mode === "deposit") {
        assert.equal(plan.depositMinor + plan.balanceDueMinor, price, `deposit+balance must equal price for ${price} / ${JSON.stringify(cfg)}`);
      }
    }
  }
});

// ---------------------------------------------------------------------------
// Charge wiring - source pins (the money path can't run in node --test).
// ---------------------------------------------------------------------------

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

test("booking-intent charges the DEPOSIT (or the full price where offered), records the split in extra, and 409s when none applies", () => {
  const src = strip(read("../src/app/api/payments/booking-intent/route.ts"));
  assert.match(src, /bookingPaymentOptions\(/, "must compute the payment options from the trusted config and payment methods");
  assert.match(src, /grossMinor: money\.depositMinor/, "must charge the deposit (or the whole price for a full prepayment)");
  assert.match(src, /kind: payPath === "full" \? "full" : "deposit"/, "the ledger row must be marked deposit or full");
  assert.match(src, /depositRequired: false/, "no chargeable deposit -> tell the client to pay in salon");
  assert.match(src, /deposit: \{[\s\S]*balanceMethod: money\.balanceMethod/, "the booking records deposit/balance for surfacing");
  // The deposit config is read from the TRUSTED services row, never the client body.
  assert.match(src, /service\.extra[\s\S]*?\.deposit/, "deposit config comes from the service, not the request");
});

test("a deposit charge never overwrites the booking's full price", () => {
  const src = strip(read("../src/lib/paymentsServer.ts"));
  assert.match(src, /kind\?: "full" \| "deposit"/, "the payment input distinguishes a deposit");
  assert.match(src, /input\.kind === "deposit" \? \{\} : \{ price_minor: split\.grossMinor \}/, "a deposit must not shrink price_minor to the deposit amount");
  assert.match(src, /kind: input\.kind \?\? "full"/, "the ledger row carries the kind");
});
