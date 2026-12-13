// r28 fix 8: required fields cannot be saved empty - the server refuses a
// blank value with the usual `fields` shape, and the forms stop first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { FIELD_ERRORS, blankRequiredFields, isBlankRequiredText } from "../src/lib/businessFields.ts";
import { apiMessages } from "../src/lib/i18n/messages/api.ts";
import { catalogueMessages } from "../src/lib/i18n/messages/catalogue.ts";
import { businessAuthMessages } from "../src/lib/i18n/messages/businessAuth.ts";
import { peopleMessages } from "../src/lib/i18n/messages/people.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(`${ROOT}${path}`, "utf8");

test("the rule: sent and blank (or only spaces, or not text) is refused; not sent is left alone", () => {
  assert.deepEqual(blankRequiredFields({ name: "" }, ["name"]), { name: FIELD_ERRORS.required });
  assert.deepEqual(blankRequiredFields({ name: "   \t " }, ["name"]), { name: "required" });
  assert.deepEqual(blankRequiredFields({ name: null }, ["name"]), { name: "required" });
  assert.deepEqual(blankRequiredFields({ name: 42 }, ["name"]), { name: "required" });
  assert.deepEqual(blankRequiredFields({ name: "<>" }, ["name"]), { name: "required" }, "nothing left after cleaning");
  assert.deepEqual(blankRequiredFields({ name: "Elif" }, ["name"]), {});
  assert.deepEqual(blankRequiredFields({ bio: "" }, ["name"]), {}, "PATCH without the key keeps what is stored");
  assert.deepEqual(blankRequiredFields({ name: "", sku: "" }, ["name", "sku"]), { name: "required", sku: "required" });
});

const REFUSAL = /return NextResponse\.json\(\{ error: t\("common\.requiredFields"\), code: "invalid_fields", fields: missing \}, \{ status: 400 \}\)/;

function before(source, marker, check) {
  const at = source.indexOf(check);
  const write = source.indexOf(marker, at);
  assert.ok(at > 0, `${check} present`);
  assert.ok(write > at, `${check} runs before ${marker}`);
}

test("PATCH /api/staff refuses a blank name before writing", () => {
  const route = read("src/app/api/staff/route.ts");
  const patch = route.slice(route.indexOf("export async function PATCH"));
  assert.match(patch, /blankRequiredFields\(body, \["name"\]\)/);
  assert.match(patch, REFUSAL);
  before(patch, '.from("profiles")\n      .update', 'blankRequiredFields(body, ["name"])');
});

test("PATCH /api/account/business-profile refuses a blank business name", () => {
  const route = read("src/app/api/account/business-profile/route.ts");
  assert.match(route, /blankRequiredFields\(body, \["businessName"\]\)/);
  assert.match(route, /code: "invalid_fields", fields: missing/);
  before(route, "columns.business_name =", 'blankRequiredFields(body, ["businessName"])');
});

test("/api/services: POST needs a name and category, PATCH a non-blank name", () => {
  const route = read("src/app/api/services/route.ts");
  const post = route.slice(route.indexOf("export async function POST"), route.indexOf("export async function PATCH"));
  assert.match(post, /blankRequiredFields\(\{ name: body\.name \?\? "", category: body\.category \?\? "" \}, \["name", "category"\]\)/);
  assert.match(post, REFUSAL);
  const patch = route.slice(route.indexOf("export async function PATCH"));
  assert.match(patch, /blankRequiredFields\(body, \["name"\]\)/);
  before(patch, ".update(merged)", 'blankRequiredFields(body, ["name"])');
});

test("/api/products: name and SKU on create, and when sent on edit", () => {
  const route = read("src/app/api/products/route.ts");
  const post = route.slice(route.indexOf("export async function POST"), route.indexOf("export async function PATCH"));
  assert.match(post, /blankRequiredFields\(\{ name: body\.name \?\? "", sku: body\.sku \?\? "" \}, \["name", "sku"\]\)/);
  const patch = route.slice(route.indexOf("export async function PATCH"), route.indexOf("export async function DELETE"));
  assert.match(patch, /blankRequiredFields\(body, \["name", "sku"\]\)/);
  before(patch, '.update(row)', 'blankRequiredFields(body, ["name", "sku"])');
});

test("POST /api/account/profile refuses a blank name (customer, staff and owner)", () => {
  const route = read("src/app/api/account/profile/route.ts");
  assert.match(route, /blankRequiredFields\(body, \["displayName"\]\)/);
  assert.match(route, REFUSAL);
});

test("the forms stop first and show the message under the field (EN and TR)", () => {
  const staff = read("src/components/StaffProfileEditor.tsx");
  assert.match(staff, /if \(isBlankRequiredText\(String\(formData\.name \?\? ""\), true\)\) \{[\s\S]*?setNameError\(t\("editor\.error\.fullName"\)\);[\s\S]*?return;/);
  assert.match(staff, /<p id="staff-editor-full-name-error" role="alert"/);
  const biz = read("src/components/BusinessProfileEditor.tsx");
  assert.match(biz, /if \(isBlankRequiredText\(businessName, true\)\) \{\s*setBusinessNameError\(t\("bizProfile\.error\.businessName"\)\);/);
  assert.match(biz, /if \(keys\.includes\("businessName"\)\)/);
  const svc = read("src/components/ServiceCatalogue.tsx");
  assert.match(svc, /if \(isBlankRequiredText\(draft\.name, true\)\) errors\.name = t\("service\.error\.name"\);/);
  assert.match(svc, /if \(!draft\.category\.trim\(\)\) errors\.category = t\("service\.error\.category"\);/);
  assert.match(read("src/components/ProfilePage.tsx"), /setNameError\(t\("profile\.msg\.nameRequired"\)\);/);
  for (const [messages, keys] of [
    [apiMessages, ["common.requiredFields"]],
    [catalogueMessages, ["service.error.name", "service.error.category"]],
    [businessAuthMessages, ["editor.error.fullName"]],
    [peopleMessages, ["bizProfile.error.businessName"]],
  ]) {
    for (const key of keys) {
      assert.ok(messages.en[key] && messages.tr[key], key);
      assert.notEqual(messages.en[key], messages.tr[key], key);
    }
  }
});

// Final check r28: blank for the reader is blank. Zero-width characters,
// no-break and other Unicode spaces, and (for a name) punctuation or emoji
// alone were stored as a name.
test("invisible-only text is blank; a name needs a letter or a digit", () => {
  for (const value of ["\u200B", "\u200B\u200C\u200D", "\u2060\u00A0", "\uFEFF", "\u3000 \u2003", "\u200E\u200F", "\u3164", "\u00AD"]) {
    assert.deepEqual(blankRequiredFields({ name: value }, ["name"]), { name: "required" }, JSON.stringify(value));
    assert.equal(isBlankRequiredText(value), true, JSON.stringify(value));
  }
  for (const value of ["...", "-", "😀", "💅✨", "!!!"]) {
    assert.deepEqual(blankRequiredFields({ name: value }, ["name"]), { name: "required" }, value);
    assert.deepEqual(blankRequiredFields({ businessName: value }, ["businessName"]), { businessName: "required" }, value);
    assert.deepEqual(blankRequiredFields({ displayName: value }, ["displayName"]), { displayName: "required" }, value);
  }
  // A SKU is a code, not a name: punctuation is allowed, blank is not.
  assert.deepEqual(blankRequiredFields({ sku: "-" }, ["sku"]), {});
  assert.deepEqual(blankRequiredFields({ sku: "\u200B" }, ["sku"]), { sku: "required" });
  for (const value of ["Çağla", "İpek Işık", "Salon 7", "7", "Zoë's 💅", "\u200BElif"]) {
    assert.deepEqual(blankRequiredFields({ name: value }, ["name"]), {}, value);
  }
});

test("PATCH /api/staff/self refuses a blank name too, before writing", () => {
  const route = read("src/app/api/staff/self/route.ts");
  assert.match(route, /blankRequiredFields\(body, \["name"\]\)/);
  assert.match(route, REFUSAL);
  before(route, "patch.displayName =", 'blankRequiredFields(body, ["name"])');
});

test("the forms use the same blank rule as the routes", () => {
  assert.match(read("src/components/StoreManager.tsx"), /if \(isBlankRequiredText\(draft\.name, true\)\) \{ setProductError/);
  assert.match(read("src/components/ProfilePage.tsx"), /if \(isBlankRequiredText\(cleanName, true\)\) \{/);
  assert.match(read("src/components/StaffProfileEditor.tsx"), /\.some\(\(service\) => isBlankRequiredText\(String\(service\.name \?\? ""\), true\)\)/);
});
