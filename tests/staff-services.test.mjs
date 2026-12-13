import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Regression pins for the staff-services redesign (2026-08-02).
//
// Two defects made every save corrupt the catalogue:
//
// 1. BusinessContext injects the salon's SHARED services (staff_ids = []) into
//    every member's displayed list. Their ids are not in `theirsAlone`, so the
//    sync fell through to its create branch and POSTed a duplicate owned by
//    that staff member - on every single save.
//
// 2. A newly added service got a client-side id (Date.now()). The profile
//    stored that placeholder, which never matches a catalogue row, so the NEXT
//    save created another duplicate, and the next, and the next.

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

const sync = read("../src/lib/staffCatalogueSync.ts");
const editor = read("../src/components/StaffProfileEditor.tsx");
const businessAuthDict = read("../src/lib/i18n/messages/businessAuth.ts");

test("the sync refuses to publish services the salon owns", () => {
  assert.match(sync, /sharedIds/, "expected shared services to be identified");
  assert.match(
    sync,
    /const mine = edited\.filter\(\(service\) => !sharedIds\.has\(String\(service\.id\)\)\)/,
    "shared services must be filtered out before the create/update loop"
  );
});

test("the sync returns the list with real catalogue ids", () => {
  assert.match(sync, /Promise<Staff\["services"\]>/, "sync must return the reconciled list");
  assert.match(sync, /reconciled\.push\(\{ \.\.\.service, id: match\.id \}\)/, "matched rows keep the catalogue id");
  assert.match(sync, /created\.service\?\.id/, "created rows must adopt the id the catalogue assigned");
  assert.match(sync, /return reconciled;/);
});

test("both callers persist the reconciled ids, not the placeholders", () => {
  for (const [label, source] of [
    ["staff dashboard", read("../src/app/staff/dashboard/page.tsx")],
    ["owner StaffManager", read("../src/components/StaffManager.tsx")],
  ]) {
    assert.match(source, /const reconciled = await syncStaffServicesToCatalogue\(/, `${label}: must capture the return`);
    assert.match(source, /services: reconciled/, `${label}: must save the reconciled list`);
  }
});

test("new services carry a 'new-' id so the sync can spot them", () => {
  assert.match(editor, /new-\$\{Date\.now\(\)\}/, "expected a prefixed temporary id");
  assert.ok(
    !/id: Date\.now\(\)\.toString\(\)/.test(editor),
    "the bare Date.now() id must not come back - it is indistinguishable from a real id"
  );
});

test("adding a service is validated rather than defaulting to a dummy row", () => {
  // The old flow inserted a row literally named "New Service" priced at 50,
  // which shipped to the public profile if the user never edited it.
  //
  // The two refusal messages now live in the businessAuth dictionary, so this
  // checks BOTH halves - the editor still calls the right keys, and those keys
  // still carry the sentences. Asserting only that t(...) is called would let
  // the message itself be deleted or reworded to nothing.
  //
  // The duration sentence was "How long does it take? Minimum 5 minutes." until
  // the 2026-08-05 tone pass dropped the rhetorical question; the pin follows
  // the new wording rather than loosening to a substring, so a future edit that
  // empties or guts the message still fails here.
  assert.ok(!/name: "New Service"/.test(editor), 'the "New Service" placeholder row must not come back');
  assert.match(editor, /setDraftError\(t\("editor\.error\.name"\)\)/, "a nameless service must be refused");
  assert.match(editor, /setDraftError\(t\("editor\.error\.duration"\)\)/, "a too-short duration must be refused");
  assert.match(businessAuthDict, /"editor\.error\.name": "Give the service a name\./);
  assert.match(
    businessAuthDict,
    /"editor\.error\.duration": "Enter a duration of at least 5 minutes\./,
    "the too-short-duration refusal must still name the 5 minute floor"
  );
});

test("the form is usable on a phone", () => {
  // Numeric keypads rather than the full keyboard, and 44px tap targets.
  assert.match(editor, /inputMode="decimal"/, "price should open a numeric keypad");
  assert.match(editor, /inputMode="numeric"/, "duration should open a numeric keypad");
  assert.match(editor, /min-h-11/, "controls need a 44px minimum tap target");
  assert.match(editor, /grid-cols-1 gap-3 sm:grid-cols/, "fields must stack on small screens");
});

test("deposit fields are gone from the staff editor", () => {
  // They were never persisted: both /api/staff and /api/staff/self whitelist
  // id/name/price/duration and drop the rest, and no booking path charges a
  // deposit. Collecting them was misleading.
  for (const field of ["depositType", "depositAmount", "depositTerms"]) {
    assert.ok(!editor.includes(field), `${field} still present in the staff editor`);
  }
});
