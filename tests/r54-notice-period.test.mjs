// r54 E8: one notice period; the owner's explicit choice wins; the hidden
// default 2 is never written by an unrelated profile save.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cancellationNoticeDays, LEGACY_HIDDEN_NOTICE_DAYS } from "../src/lib/bookingRules.ts";
import { validateInsurance } from "../src/lib/setupSections.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("existing rows: the hidden 2 next to a preset is ignored", () => {
  assert.equal(LEGACY_HIDDEN_NOTICE_DAYS, 2);
  // The tester's row: preset 24h, hidden default "2" from a profile save.
  assert.equal(cancellationNoticeDays({ rescheduleDaysAllowed: "2", policies: { cancellationPreset: "24h" } }), 1);
  assert.equal(cancellationNoticeDays({ rescheduleDaysAllowed: 2, policies: { cancellationPreset: "free" } }), 0);
  assert.equal(cancellationNoticeDays({ rescheduleDaysAllowed: 2, policies: { cancellationPreset: "custom", cancellation: "Call us at least a day before." } }), 0);
  // A number the owner really typed (not the default) still counts.
  assert.equal(cancellationNoticeDays({ rescheduleDaysAllowed: 3, policies: { cancellationPreset: "24h" } }), 3);
  // No preset: the number, as before.
  assert.equal(cancellationNoticeDays({ rescheduleDaysAllowed: 2 }), 2);
  assert.equal(cancellationNoticeDays({ rescheduleDaysAllowed: null, policies: { cancellationPreset: "48h" } }), 2);
  assert.equal(cancellationNoticeDays({}), 0);
});

test("new rows: the screen the owner used last wins", () => {
  assert.equal(cancellationNoticeDays({ noticeDaysSource: "profile", rescheduleDaysAllowed: 0, policies: { cancellationPreset: "48h" } }), 0);
  assert.equal(cancellationNoticeDays({ noticeDaysSource: "profile", rescheduleDaysAllowed: 2, policies: { cancellationPreset: "24h" } }), 2);
  assert.equal(cancellationNoticeDays({ noticeDaysSource: "setup", rescheduleDaysAllowed: 5, policies: { cancellationPreset: "24h" } }), 1);
  assert.equal(cancellationNoticeDays({ noticeDaysSource: "setup", rescheduleDaysAllowed: 5, policies: { cancellationPreset: "free" } }), 0);
  assert.equal(cancellationNoticeDays({ noticeDaysSource: "profile", rescheduleDaysAllowed: 99 }), 30);
});

test("the set-up preset marks itself as the latest choice", () => {
  const result = validateInsurance({ insuranceConfirmed: true, cancellationPreset: "24h" }, { rescheduleDaysAllowed: 2 }, "2026-12-06", 1);
  assert.equal(result.ok, true);
  assert.equal(result.extra.noticeDaysSource, "setup");
  assert.equal(cancellationNoticeDays({ rescheduleDaysAllowed: 2, ...result.extra }), 1);
});

test("the profile editor has no hidden default and sends the notice only when changed", () => {
  const ctx = read("src/context/BusinessContext.tsx");
  assert.doesNotMatch(ctx, /setRescheduleDaysAllowed\(2\)/);
  assert.doesNotMatch(ctx, /useState\(2\)/);
  const editor = read("src/components/BusinessProfileEditor.tsx");
  assert.match(editor, /\.\.\.\(noticeTouched \? \{ rescheduleDaysAllowed \} : \{\}\)/);
  assert.match(editor, /setRescheduleDaysAllowed\(cancellationNoticeDays\(bizExtra\)\)/);
  const route = read("src/app/api/account/business-profile/route.ts");
  assert.match(route, /extraPatch\.noticeDaysSource = "profile";/);
  // Enforcement and the public page read the same function.
  assert.match(read("src/app/api/bookings/route.ts"), /cancellationNoticeDays\(businessExtra\)/);
  assert.match(read("src/app/api/businesses/route.ts"), /noticeDays: cancellationNoticeDays\(extra\)/);
});

test("re-saving the same set-up preset does not undo a later profile choice (checker r56)", () => {
  // Owner chose 5 days in the profile editor after set-up (24h).
  const previous = { noticeDaysSource: "profile", rescheduleDaysAllowed: 5, policies: { cancellationPreset: "24h" } };
  const same = validateInsurance({ insuranceConfirmed: true, insuranceExpiresOn: "2027-12-01", cancellationPreset: "24h" }, previous, "2026-12-06", 1);
  assert.equal(same.ok, true);
  assert.equal("noticeDaysSource" in same.extra, false);
  assert.equal(cancellationNoticeDays({ ...previous, ...same.extra }), 5);
  // A different preset is a new choice: it wins.
  const changed = validateInsurance({ insuranceConfirmed: true, cancellationPreset: "48h" }, previous, "2026-12-06", 1);
  assert.equal(changed.extra.noticeDaysSource, "setup");
  assert.equal(cancellationNoticeDays({ ...previous, ...changed.extra }), 2);
});
