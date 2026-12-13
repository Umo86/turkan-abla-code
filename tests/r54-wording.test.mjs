// r54 wording fixes: E2 (role is a placeholder), E4 (Kurdish in TR).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { businessAuthMessages } from "../src/lib/i18n/messages/businessAuth.ts";
import { peopleMessages } from "../src/lib/i18n/messages/people.ts";
import { LANGUAGE_OPTIONS } from "../src/lib/setupSections.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("E2: a new team member's role starts empty; the example is only a placeholder", () => {
  const src = read("src/components/StaffManager.tsx");
  assert.doesNotMatch(src, /roleDefault/);
  assert.match(src, /useState\(\{ name: "", email: "", role: "" \}\)/);
  assert.match(src, /placeholder=\{t\("staff\.field\.rolePlaceholder"\)\}/);
  assert.equal(peopleMessages.en["staff.field.roleDefault"], undefined);
  assert.ok(peopleMessages.tr["staff.field.rolePlaceholder"]);
});

test("E4: every wizard language has an EN and TR label", () => {
  for (const name of LANGUAGE_OPTIONS) {
    assert.ok(businessAuthMessages.en[`language.${name}`], `en ${name}`);
    assert.ok(businessAuthMessages.tr[`language.${name}`], `tr ${name}`);
  }
  assert.equal(businessAuthMessages.tr["language.Kurdish"], "Kürtçe");
});

test("E19: a non-picture logo says what is wrong with the file", () => {
  const src = read("src/components/BusinessProfileEditor.tsx");
  const handler = src.slice(src.indexOf("const handleLogoUpload"), src.indexOf("const addSocial"));
  assert.doesNotMatch(handler, /saveFailed/);
  assert.match(handler, /bizProfile\.error\.logoNotImage/);
  assert.match(handler, /image\\\/\(png\|jpe\?g\|webp\)/);
  assert.match(peopleMessages.en["bizProfile.error.logoNotImage"], /PNG, JPEG or WebP/);
  assert.match(peopleMessages.tr["bizProfile.error.logoNotImage"], /PNG, JPEG veya WebP/);
});
