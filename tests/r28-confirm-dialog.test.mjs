// Final check r28: the shared ConfirmDialog (which replaced window.confirm)
// is a real modal - role, name, initial focus, Escape, Tab kept inside, focus
// returned - and its labels never wrap at 320px. Behaviour is checked in the
// browser run; this pins the pieces so none can be dropped silently.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const source = readFileSync(`${ROOT}src/components/ConfirmDialog.tsx`, "utf8");

test("dialog semantics: role, modal, labelled by its title and described by its message", () => {
  assert.match(source, /role="dialog"/);
  assert.match(source, /aria-modal="true"/);
  assert.match(source, /aria-labelledby=\{titleId\}/);
  assert.match(source, /aria-describedby=\{messageId\}/);
  assert.match(source, /<h3 id=\{titleId\}/);
  assert.match(source, /<p id=\{messageId\}/);
});

test("keyboard: focus starts on Go back, Escape cancels unless busy, Tab is kept inside, focus goes back", () => {
  const effect = source.slice(source.indexOf("useEffect(() => {\n    if (!open) return;"), source.indexOf("if (!open) return null;"));
  assert.ok(effect.length > 0, "the open effect runs before the early return");
  assert.match(effect, /cancelRef\.current\?\.focus\(\);/);
  assert.match(effect, /event\.key === "Escape"[\s\S]*?if \(latest\.current\.busy\) return;[\s\S]*?latest\.current\.onCancel\(\);/);
  assert.match(effect, /event\.key !== "Tab"/);
  assert.match(effect, /last\.focus\(\);[\s\S]*first\.focus\(\);/);
  assert.match(effect, /removeEventListener\("keydown", onKey\)[\s\S]*opener\.focus\(\)/);
  assert.match(source, /<button\s+ref=\{cancelRef\}/);
});

test("320px: the buttons stack instead of wrapping their labels, and stay 44px tall", () => {
  assert.match(source, /className="flex flex-wrap gap-3 px-6 pb-6"/);
  assert.equal((source.match(/min-h-\[44px\] flex-1 basis-auto whitespace-nowrap/g) || []).length, 2);
  assert.equal((source.match(/type="button"/g) || []).length, 2);
});
