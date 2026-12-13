import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { ageRefusalRemoval, bindingDecision } from "../src/lib/verifyLater.ts";

// An age refusal at the first profile removes the refused applicant's account.
// A request carrying a token from BEFORE the inbox was proved (whoever
// pre-registered her address) must not be able to use it to delete her
// verified, profile-less account. The SQL was also run on the TEST branch via
// PREPARE inside a rolled-back transaction against synthetic users.

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(join(ROOT, path), "utf8");
const server = read("src/lib/verifyLaterServer.ts");
const route = read("src/app/api/account/bootstrap/route.ts");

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

const CUTOFF = 1_800_000_000_000;
const proof = (createdAtMs, kind = "id") => ({ claim: kind === "id" ? { kind, id: "s1" } : { kind }, live: createdAtMs !== null, createdAtMs });

test("unverified accounts: removed exactly as before", () => {
  for (const decision of ["defer", "bind", "end_all"]) {
    assert.equal(ageRefusalRemoval({ emailVerified: false, decision, sessionId: null, cutoffMs: null }), "remove");
  }
});

test("verified accounts: only a session made at/after the proof can lead to removal, and the server confirms it", () => {
  const at = (createdAtMs, kind) => ageRefusalRemoval({
    emailVerified: true,
    decision: bindingDecision(proof(createdAtMs, kind), CUTOFF),
    sessionId: kind === "id" ? "s1" : null,
    cutoffMs: CUTOFF,
  });
  assert.equal(at(CUTOFF - 60_000, "id"), "keep", "pre-proof session (the squatter's)");
  assert.equal(at(null, "id"), "keep", "named session not live / not this user's");
  assert.equal(at(CUTOFF, "absent"), "keep", "no session named");
  assert.equal(at(CUTOFF, "none"), "keep", "session header says none");
  assert.equal(at(CUTOFF + 1000, "id"), "confirm_session", "post-proof session: checked in SQL before any delete");
  assert.equal(ageRefusalRemoval({ emailVerified: true, decision: "bind", sessionId: "s1", cutoffMs: null }), "keep", "unknown verification moment");
  assert.equal(ageRefusalRemoval({ emailVerified: true, decision: "bind", sessionId: null, cutoffMs: CUTOFF }), "keep");
});

test("the SQL confirmation is the binding's own keep + safe test, read-only", () => {
  const start = server.indexOf("export const POST_PROOF_SESSION_SQL");
  const sql = server.slice(start, server.indexOf("`;", start));
  const binding = fnBody(server, "bindingSql");
  for (const fragment of [
    `s."userId" = $1::uuid and $2::text is not null and s.id::text = $2::text`,
    `s."createdAt" >= $3::timestamptz and s."expiresAt" > now()`,
    `a."userId" = $1::uuid and a."providerId" = 'credential'`,
    `(a.password is not null or a."updatedAt" >= $3::timestamptz)`,
  ]) assert.ok(sql.includes(fragment), `confirmation has: ${fragment}`);
  // same conditions as the binding (whose session parameter is $4)
  assert.ok(binding.includes(`s.id::text = $4::text`) && binding.includes(`s."createdAt" >= $3::timestamptz and s."expiresAt" > now()`));
  assert.ok(binding.includes(`(a.password is not null or a."updatedAt" >= $3::timestamptz)`));
  assert.doesNotMatch(sql, /\b(insert|update|delete)\b/i, "read-only");
  const may = fnBody(server, "ageRefusalMayRemove");
  assert.match(may, /emailVerified: Boolean\(user\.email_confirmed_at\)/);
  assert.match(may, /decision: bindingDecision\(user\.session, cutoffMs\)/);
  assert.match(may, /if \(step !== "confirm_session"\) return step === "remove";/);
  assert.match(may, /return rows\[0\]\?\.ok === true;/);
  assert.match(may, /catch \{\s*return false;/, "any doubt keeps the account");
});

test("bootstrap: the refusal is built first and returned unchanged; deleteUser only when allowed; still before any write", () => {
  const refusalAt = route.indexOf('if (ageResult === "under_age")');
  const block = route.slice(refusalAt, route.indexOf("ageConfirmedNow = true;", refusalAt));
  assert.ok(block.indexOf("const refused = NextResponse.json(") < block.indexOf("forgetRefusedApplicant("));
  assert.match(block, /if \(!existingRow\) await forgetRefusedApplicant\(admin, user\.uid, request, refused, await ageRefusalMayRemove\(admin, user\)\);\s*return refused;/);
  const forget = fnBody(route, "forgetRefusedApplicant");
  const guard = forget.indexOf("if (!removeAccount) return;");
  assert.ok(guard > 0 && guard < forget.indexOf("deleteUser(uid)"), "deleteUser is behind the guard");
  assert.ok(forget.indexOf("findJobDraft") < guard, "the browser's own draft is still cleared either way (same answer)");
  // no profile / verification / binding write before the age gate
  for (const write of ["bindFirstProfile(", "registerUnverifiedCustomer(", 'from("profiles").upsert(', "syncMarketingConsentToBrevo("]) {
    assert.ok(route.indexOf(write) > refusalAt, `${write} comes after the age gate`);
  }
});
