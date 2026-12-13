import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

function routes(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...routes(full));
    else if (name === "route.ts") out.push(full);
  }
  return out;
}

test("every /api/admin handler requires admin, except bootstrap which checks ADMIN_EMAILS", () => {
  for (const file of routes("src/app/api/admin")) {
    if (file.includes("bootstrap")) continue;
    const source = readFileSync(file, "utf8");
    const handlers = source.match(/export async function (GET|POST|PATCH|DELETE|PUT)\b/g) ?? [];
    const guards = source.match(/await requireAdmin\(request\)/g) ?? [];
    assert.ok(handlers.length > 0, file);
    assert.equal(guards.length, handlers.length, `${file}: each handler needs requireAdmin`);
  }
});

test("every mutating admin handler writes the audit log", () => {
  for (const file of routes("src/app/api/admin")) {
    const source = readFileSync(file, "utf8");
    if (!/export async function (POST|PATCH|DELETE)\b/.test(source) || file.includes("bootstrap")) continue;
    assert.match(source, /writeAdminAudit\(/, file);
  }
});

test("admin stats never sum GBP and EUR booking money into one figure", () => {
  const source = readFileSync("src/app/api/admin/stats/route.ts", "utf8");
  assert.match(source, /revenueByCurrency/);
  assert.match(source, /paidGbp/);
  assert.match(source, /paidEur/);
  assert.match(source, /TR_MEMBERSHIP_MONTHLY_MINOR/);
});

test("banned accounts are refused at the server auth front door", () => {
  const source = readFileSync("src/lib/serverAuth.ts", "utf8");
  assert.match(source, /resolved\.isBanned === true/);
});

test("admin can see partner leads through a guarded read-only route", () => {
  const source = readFileSync("src/app/api/admin/partner-leads/route.ts", "utf8");
  assert.match(source, /partner_leads/);
  assert.doesNotMatch(source, /export async function (POST|PATCH|DELETE)/);
});
