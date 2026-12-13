import test from "node:test";
import assert from "node:assert/strict";

import { describeBusinessSetup, getMissingBusinessSetup } from "../src/lib/businessSetup.ts";

const FRESH = { staffCount: 0, serviceCount: 0 };

test("a fresh business sees all six steps in onboarding order", () => {
  const steps = getMissingBusinessSetup(FRESH);
  assert.deepEqual(
    steps.map((step) => step.id),
    ["profile", "hours", "staff", "services", "discounts", "giftcards"]
  );
  // Services and opening hours block bookings (/api/bookings refuses a slot
  // outside the hours); everything else must be presented as optional.
  assert.deepEqual(steps.filter((step) => step.required).map((step) => step.id), ["hours", "services"]);
});

test("steps disappear as their goal is met", () => {
  const steps = getMissingBusinessSetup({
    staffCount: 2,
    serviceCount: 3,
    profileComplete: true,
    hoursOpen: true,
    discountCount: 1,
    giftCardCount: 1,
  });
  assert.equal(steps.length, 0);
});

test("solo operator counts as the staff step being done, not dismissed", () => {
  const described = describeBusinessSetup({ ...FRESH, soloOperator: true });
  const staff = described.find((step) => step.id === "staff");
  assert.equal(staff.done, true);
  assert.equal(staff.dismissed, false);
});

test("only discounts and giftcards honour dismissal", () => {
  const dismissedAll = getMissingBusinessSetup({
    ...FRESH,
    dismissedSteps: ["profile", "hours", "staff", "services", "discounts", "giftcards"],
  });
  // The three core steps must survive an (impossible via the UI, but possible
  // via a raw request) attempt to dismiss everything.
  assert.deepEqual(dismissedAll.map((step) => step.id), ["profile", "hours", "staff", "services"]);
});

test("a dismissed step that later gets done reads as done, not dismissed", () => {
  const described = describeBusinessSetup({ ...FRESH, discountCount: 2, dismissedSteps: ["discounts"] });
  const discounts = described.find((step) => step.id === "discounts");
  assert.equal(discounts.done, true);
  assert.equal(discounts.dismissed, false);
});
