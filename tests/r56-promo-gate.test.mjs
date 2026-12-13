// r56 R3: "Apply" on a discount code opens the confirm-email gate first for
// an unconfirmed account (the code box appears, the code is sent), then runs
// the preview.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../src/components/BookingModal.tsx", import.meta.url), "utf8");

test("R3: applyPromo calls emailGate.ensureVerified() before the preview request", () => {
  const start = src.indexOf("const applyPromo = async () => {");
  assert.ok(start > 0);
  const block = src.slice(start, src.indexOf("\n  };\n", start));
  const gate = block.indexOf("await emailGate.ensureVerified()");
  const preview = block.indexOf('"/api/promotions/preview"');
  assert.ok(gate > 0, "gate is called");
  assert.ok(preview > gate, "preview only after the gate");
  assert.ok(src.indexOf("const emailGate = useConfirmEmailGate(") < start, "gate is declared before applyPromo");
});
