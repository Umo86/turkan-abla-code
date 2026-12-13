// Migration 0066 (audit fixes): static checks always; the behaviour script
// (tests/sql/0066-scenarios.sql) runs only when MIGRATION_TEST_DATABASE_URL
// points at a THROWAWAY database that already has 0066 applied. It runs in a
// transaction that is rolled back.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const sql = readFileSync(join(ROOT, "supabase/migrations/0066_audit_fixes.sql"), "utf8");
const code = sql.replace(/--[^\n]*/g, "");

const FUNCTIONS = [
  "cancel_paid_order", "promotion_customer_uses", "reserve_promotion_for_customer", "release_promotion_hold",
  "reserve_checkout", "create_booking_capped", "offers_used_this_month", "create_offer_within_quota",
  "renew_offer_within_quota", "reserve_staff_seat", "purchase_offer_voucher", "redeem_voucher",
];

test("idempotent and additive: no drops of data, no bare creates", () => {
  assert.ok(!/\bdrop\s+table\b/i.test(code), "no drop table");
  assert.ok(!/\btruncate\b/i.test(code), "no truncate");
  assert.ok(!/\balter\s+table\s+\S+\s+drop\s+column\b/i.test(code), "no dropped columns");
  for (const m of code.matchAll(/\bcreate\s+(?!or\s+replace|table\s+if\s+not\s+exists|index\s+if\s+not\s+exists|policy)(\w+)/gi)) {
    assert.fail(`non-idempotent create: ${m[0]}`);
  }
  for (const m of code.matchAll(/create policy "([^"]+)" on (\S+)/g)) {
    assert.match(code, new RegExp(`drop policy if exists "${m[1]}" on ${m[2].replace(".", "\\.")}`), m[1]);
  }
  // The only row deletes are inside functions, on data the function owns.
  const deletes = [...code.matchAll(/\bdelete from ([\w.]+)/gi)].map((m) => m[1]);
  assert.deepEqual([...new Set(deletes)].sort(), ["public.promotion_holds", "public.promotion_redemptions"]);
});

test("every new function is defined, and none is executable by browser roles except redeem_voucher", () => {
  for (const fn of FUNCTIONS) assert.match(code, new RegExp(`create or replace function public\\.${fn}\\(`), fn);
  for (const fn of FUNCTIONS) assert.ok(code.includes(`'public.${fn}(`), `${fn} listed in the privileges block`);
  assert.match(code, /grant execute on function public\.redeem_voucher\(text, uuid\) to authenticated/);
  assert.ok(!/grant execute on function public\.(?!redeem_voucher)/.test(code));
  // Roles differ by database (anon on Supabase, anonymous on Neon).
  assert.match(code, /if exists \(select 1 from pg_roles where rolname = r\)/);
});

test("the rules the fixes depend on", () => {
  // M4 / L7
  const cancel = code.slice(code.indexOf("function public.cancel_paid_order"), code.indexOf("function public.promotion_customer_uses"));
  assert.match(cancel, /for update;/);
  assert.match(cancel, /raise exception 'order_already_cancelled'/);
  for (const part of ["stock = stock +", "balance_minor = balance_minor + v_minor", "points = points + v_points", "used_count = greatest(used_count - 1, 0)", "greatest(points - v_earn, reserved_points, 0)", "set status = 'suspended'"]) {
    assert.ok(cancel.includes(part), part);
  }
  // M1
  const reserve = code.slice(code.indexOf("function public.reserve_promotion_for_customer"), code.indexOf("function public.release_promotion_hold"));
  assert.match(reserve, /from public\.promotions where id = p_promotion for update/);
  assert.ok(reserve.indexOf("promotion_customer_uses") < reserve.indexOf("reserved_count = reserved_count + 1"));
  assert.match(code, /v_promo_result := public\.reserve_promotion_for_customer\(/, "reserve_checkout uses it");
  // L1 / L2
  for (const fn of ["create_booking_capped", "create_offer_within_quota", "renew_offer_within_quota", "reserve_staff_seat"]) {
    const body = code.slice(code.indexOf(`function public.${fn}`));
    assert.match(body.slice(0, 1500), /pg_advisory_xact_lock\(hashtextextended\(/, fn);
  }
  // M5
  assert.match(code, /if not found or v_offer\.status <> 'active' then\s*raise exception 'This offer no longer exists\.'/);
  // L6
  assert.equal((code.match(/and \(select public\.token_fresh\(\)\)/g) || []).length, 4, "insert, update (using + check), delete");
  assert.match(code, /not \(select public\.token_fresh\(\)\)/, "redeem_voucher refuses a stale token");
  assert.match(code, /s\.staff_profile_id = v_uid and s\.status = 'active'/, "L9: active staff may redeem");
});

test("every rpc the app calls for these fixes exists in 0066", () => {
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(name)) files.push(path);
    }
  };
  walk(join(ROOT, "src"));
  const called = new Set();
  for (const file of files) {
    for (const m of readFileSync(file, "utf8").matchAll(/rpc\(\s*["']([a-z_]+)["']/g)) called.add(m[1]);
  }
  for (const fn of ["cancel_paid_order", "reserve_promotion_for_customer", "release_promotion_hold", "create_booking_capped", "create_offer_within_quota", "renew_offer_within_quota", "reserve_staff_seat"]) {
    assert.ok(called.has(fn), `${fn} is called by the app`);
  }
});

test("behaviour on a throwaway database (optional)", { skip: !process.env.MIGRATION_TEST_DATABASE_URL }, async () => {
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: process.env.MIGRATION_TEST_DATABASE_URL });
  await client.connect();
  try {
    await client.query("begin");
    await client.query(readFileSync(join(ROOT, "tests/sql/0066-scenarios.sql"), "utf8"));
  } finally {
    await client.query("rollback").catch(() => undefined);
    await client.end();
  }
});
