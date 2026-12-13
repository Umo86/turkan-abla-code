// Source-level pins for the r4/security fixes that live in SQL, config and
// server-only modules node --test cannot import. They read files, so they fail
// loudly if a later edit quietly drops a guard.

import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFile(join(root, path), "utf8");

async function walk(dir, out = []) {
  for (const entry of await readdir(join(root, dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) await walk(path, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(path);
  }
  return out;
}

test("bulk SMS credit functions are revoked from public, authenticated and anonymous (C1)", async () => {
  for (const file of ["supabase/migrations/0031_sms_campaigns.sql", "supabase/migrations/0033_sms_bulk_credit_revoke.sql"]) {
    const sql = await read(file);
    for (const fn of ["consume_sms_credits_bulk", "refund_sms_credits_bulk"]) {
      assert.match(
        sql,
        new RegExp(`revoke all on function public\\.${fn}\\(uuid, integer, uuid\\)\\s+from public, authenticated, anonymous;`),
        `${file} must revoke ${fn}`
      );
    }
  }
});

test("orders gift-card codes are not column-granted to the Data API roles (M2)", async () => {
  const sql = await read("supabase/migrations/0034_orders_gift_code_column_lockdown.sql");
  assert.match(sql, /revoke select on public\.orders from public, authenticated, anonymous;/);
  assert.match(sql, /column_name <> 'issued_gift_card_codes'/);
});

test("no browser code reads the orders table directly (the 0034 revoke would break select *) (M2)", async () => {
  const offenders = [];
  for (const file of await walk("src")) {
    if (file.startsWith("src/app/api/") || file.startsWith("src/lib/")) continue;
    const source = await read(file);
    if (/\.from\(\s*["']orders["']\s*\)/.test(source)) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
});

test("expire-pending cron is scheduled and fails closed without CRON_SECRET (M1)", async () => {
  const vercel = JSON.parse(await read("vercel.json"));
  assert.ok(vercel.crons.some((cron) => cron.path === "/api/cron/expire-pending"));
  const route = await read("src/app/api/cron/expire-pending/route.ts");
  assert.match(route, /if \(!secret\) return false/);
  assert.match(route, /safeEqual\(header, `Bearer \$\{secret\}`\)/);
});

test("an ended subscription the row does not track cannot overwrite the live one (H3)", async () => {
  const source = await read("src/lib/subscriptionsServer.ts");
  assert.match(source, /trackedSubscriptionId !== subscription\.id/);
});

test("the plan checkout route takes only a plan id and interval, never a price or amount (H3)", async () => {
  const route = await read("src/app/api/billing/plan/route.ts");
  assert.doesNotMatch(route, /body\.(priceId|price|amount)/);
  // No market gate any more: the same plans are sold in every country (5 Dec 2026).
  assert.doesNotMatch(route, /checkoutRefusal|membership_not_in_market|plans_not_in_market/);
});

test("nothing still calls the deleted /api/voucher-purchased (LOW)", async () => {
  for (const file of await walk("src")) {
    assert.doesNotMatch(await read(file), /voucher-purchased/, file);
  }
});
