// r28 fix 4: a held job (email not confirmed / "Check your details" not
// answered) must not say "Open until {date}" anywhere on its page.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

test("the expiry line is printed only for an open job that is not held", () => {
  const source = readFileSync(`${ROOT}src/components/jobs/CustomerJobs.tsx`, "utf8");
  const uses = [...source.matchAll(/t\("jobs\.expiresOn"/g)];
  assert.equal(uses.length, 1, "one place prints the expiry");
  const before = source.slice(Math.max(0, uses[0].index - 300), uses[0].index);
  assert.match(before, /\{open && !job\.held && expiry && !Number\.isNaN\(expiry\.getTime\(\)\) && \(/);
});
