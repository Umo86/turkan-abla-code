import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { LATE_SWEEP_MS, lateSweepNeeded } from "../src/lib/verifyLater.ts";

// r24 independent checker: defects found in the auth hardening and their fixes.
// The SQL below was also run on the TEST branch inside rolled-back
// transactions against synthetic users (see the checker's report).

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(join(ROOT, path), "utf8");
const server = read("src/lib/verifyLaterServer.ts");

function fnBody(source, name) {
  const start = source.search(new RegExp(`(?:async )?function ${name}\\b`));
  assert.ok(start >= 0, `${name} not found`);
  const open = source.indexOf("{", source.indexOf(")", start));
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`unterminated ${name}`);
}

// ---------------------------------------------------------------------------
// C1: a password sign-in racing the binding statement survived it.
// ---------------------------------------------------------------------------
test("late sweep: only after a claimed binding that kept nothing because a password could have opened a session", () => {
  assert.equal(lateSweepNeeded({ claimed: true, kept: false, safe: false }), true);
  assert.equal(lateSweepNeeded({ claimed: true, kept: false, safe: true }), false, "no password: no sign-in can race");
  assert.equal(lateSweepNeeded({ claimed: true, kept: true, safe: true }), false);
  assert.equal(lateSweepNeeded({ claimed: false, kept: false, safe: false }), false, "only the request that claimed it");
  assert.ok(LATE_SWEEP_MS >= 2000 && LATE_SWEEP_MS <= 10000, "long enough for an in-flight sign-in, short for one request");
});

test("late sweep: the binding SQL reports `safe`, both binding paths sweep, and the sweep ends every session and raises the floor", () => {
  const sql = fnBody(server, "bindingSql");
  assert.match(sql, /\(select ok from safe\) as safe/);
  assert.match(fnBody(server, "bindResult"), /safe: rows\[0\]\?\.safe === true/);
  for (const name of ["endPreVerificationSessions", "bindProvingSession"]) {
    const body = fnBody(server, name);
    const bound = body.indexOf("bindResult(rows)");
    const swept = body.indexOf("await lateSweep(admin,");
    assert.ok(bound > 0 && swept > bound && swept < body.indexOf("return result"), `${name} sweeps before it answers`);
  }
  const sweep = fnBody(server, "lateSweep");
  assert.match(sweep, /if \(!lateSweepNeeded\(result\)\) return;/);
  assert.match(sweep, /setTimeout\(resolve, LATE_SWEEP_MS\)/);
  assert.ok(sweep.indexOf("setTimeout") < sweep.indexOf("delete from neon_auth.session"), "waits first, then deletes");
  // every session of the account - no "keep" exception: nothing was kept
  assert.match(sweep, /delete from neon_auth\.session where "userId" = \$1::uuid returning 1/);
  assert.doesNotMatch(sweep, /keep|<>|not exists/);
  // tokens minted before the sweep are refused (never lowered)
  assert.match(sweep, /set sessions_not_before = greatest\(coalesce\(sessions_not_before, to_timestamp\(\$2\)\), to_timestamp\(\$2\)\)/);
  assert.match(sweep, /sessionFloorSeconds\(Date\.now\(\)\)/);
});

// ---------------------------------------------------------------------------
// C2: the squatter could use up the victim's before-code allowance.
// ---------------------------------------------------------------------------
test("before-code is limited per IP only, so a squatter cannot turn her call into a no-op", () => {
  const route = read("src/app/api/account/before-code/route.ts");
  assert.match(route, /before-code-ip:\$\{clientIp\(request\)\}/);
  assert.doesNotMatch(route, /before-code-email|`before-code-[a-z]+:\$\{email\}/);
  assert.ok(route.indexOf("enforceDurableRateLimit") < route.indexOf("clearPasswordBeforeProof("));
});

// ---------------------------------------------------------------------------
// C3: the squatter could keep the binding from ever running by spending the
// per-account bootstrap / staff-invite allowance from his own connection.
// ---------------------------------------------------------------------------
test("bootstrap and staff-invite limits are per account AND connection, and run before the binding", () => {
  for (const [path, key] of [
    ["src/app/api/account/bootstrap/route.ts", "account-bootstrap"],
    ["src/app/api/account/accept-staff-invite/route.ts", "accept-staff"],
  ]) {
    const route = read(path);
    assert.match(route, new RegExp(`\`${key}:\\$\\{user\\.uid\\}:\\$\\{clientIp\\(request\\)\\}\``), `${path}: keyed by uid and IP`);
    assert.doesNotMatch(route, new RegExp(`\`${key}:\\$\\{user\\.uid\\}\``), `${path}: no uid-only key left`);
    assert.ok(route.indexOf(`${key}:`) < route.indexOf("bindFirstProfile(admin, user)"));
  }
});

// ---------------------------------------------------------------------------
// UX: after "sign in again" the code that was just used stayed in the field
// (browser run, 31-session-ended-code-*.png before the fix).
// ---------------------------------------------------------------------------
test("session_ended in the business wizard starts a new, empty code field", () => {
  const wizard = read("src/components/business-onboarding/BusinessStartWizard.tsx");
  const restart = wizard.slice(wizard.indexOf("const restartWithNewCode"), wizard.indexOf("const afterAccountCreated"));
  assert.match(restart, /setCodeRound\(\(round\) => round \+ 1\)/);
  assert.match(wizard, /<StepCode key=\{codeRound\} /);
});
