// r56 R6: business-panel buttons are at least 44px tall on a phone
// (Discount Codes "Deactivate" was 20px, same pattern as r54 E16).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const TALL = /min-h-(\[4[4-9]px\]|11|12|14)|\bh-1[1-4]\b|\bpy-3\b|\bp-[3-6]\b|\bpy-4\b/;

test("R6: every button in the manager components is 44px or taller", () => {
  for (const file of ["DiscountsManager", "OffersManager", "StaffManager", "ClientsManager", "StoreManager", "TimeOffManager"]) {
    const src = read(`src/components/${file}.tsx`);
    // From each <button to its </button>, however long its onClick is (the
    // Offers "Edit" button's className sat 20 lines down and was missed).
    let at = 0;
    while ((at = src.indexOf("<button", at)) !== -1) {
      const end = src.indexOf("</button>", at);
      const tag = src.slice(at, end === -1 ? at + 3000 : end);
      const line = src.slice(0, at).split("\n").length;
      const match = tag.match(/className=(?:"([^"]*)"|\{`([^`]*)`\})/);
      assert.ok(match, `${file}.tsx:${line} button without a className`);
      const cls = match[1] ?? match[2];
      assert.match(cls, TALL, `${file}.tsx:${line} ${cls}`);
      at += 7;
    }
  }
});

test("R6: Discount Codes Deactivate is a 44px target", () => {
  const src = read("src/components/DiscountsManager.tsx");
  const at = src.indexOf('{t("discount.deactivate")}');
  assert.match(src.slice(at - 300, at), /min-h-11/);
});
