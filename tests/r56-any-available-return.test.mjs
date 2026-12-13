// r56 R1: a "?book=1&staffId=any" link (back from sign-in or from "confirmed
// on another device") reopens the dialog on the /<slug> page too.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findProviderFromQuery, withAnyAvailable } from "../src/lib/bookableTeam.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const cut = { id: "svc-1", name: "Haircut", price: 30, duration: 45 };
const staff = [
  { id: "a", name: "Ayse", services: [cut] },
  { id: "b", name: "Burak", services: [cut] },
];
const groups = [{ name: "Haircut", providers: withAnyAvailable(staff.map((s) => ({ staff: s, serviceDetails: cut }))) }];

test("R1: staffId=any finds the 'Any available professional' provider", () => {
  const found = findProviderFromQuery(staff, groups, "any", "svc-1");
  assert.ok(found);
  assert.equal(found.staff.id, "any");
  assert.equal(found.service.id, "svc-1");
  assert.equal(found.staff.pool.length, 2);
});

test("R1: a real staff id and an unknown id still behave as before", () => {
  assert.equal(findProviderFromQuery(staff, groups, "b", "svc-1").staff.name, "Burak");
  assert.equal(findProviderFromQuery(staff, groups, "zzz", "svc-1"), null);
  assert.equal(findProviderFromQuery(staff, groups, "any", "nope"), null);
  assert.equal(findProviderFromQuery(staff, groups, null, "svc-1"), null);
});

test("R1: both pages restore the slot through the same helper", () => {
  for (const path of ["src/app/book/[businessId]/page.tsx", "src/app/business/[id]/BusinessProfileClient.tsx"]) {
    assert.match(read(path), /findProviderFromQuery\(/, path);
  }
});
