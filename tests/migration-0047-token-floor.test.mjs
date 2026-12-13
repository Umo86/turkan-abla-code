import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// 0044/0046 floor nine reads by ALTERing SELECT policies that exist on TEST but
// that no migration file creates (the files create FOR ALL policies). 0047
// brings either shape to the floored one. A tenth, businesses (r24 merge):
// 0001 creates BOTH a SELECT and a FOR ALL owner policy, and the FOR ALL one
// granted reads without the floor; 0047 splits it the same way. Also proved on
// the TEST branch in one rolled-back transaction (both shapes, run twice,
// pg_policies unchanged).

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const DIR = join(ROOT, "supabase/migrations");
const FILE = join(DIR, "0047_token_floor_for_all_policies.sql");
const read = (name) => readFileSync(join(DIR, name), "utf8");

const NINE = [
  ["products", "products owner all", "products owner read", "products owner"],
  ["promotions", "promotions owner all", "promotions owner read", "promotions owner"],
  ["services", "services owner all", "services owner read", "services owner"],
  ["shipping_settings", "shipping owner all", "shipping owner read", "shipping owner"],
  ["staff_invites", "staff_invites business all", "staff_invites business read", "staff_invites business"],
  ["staff_time_off", "staff_time_off business all", "staff_time_off business read", "staff_time_off business"],
  ["vouchers", "vouchers business all", "vouchers business read", "vouchers business"],
  ["waitlist", "waitlist business all", "waitlist business read", "waitlist business"],
  ["reviews", "reviews author write", "reviews author read", "reviews author"],
];

test("0047 exists and covers the nine FOR ALL-only tables, by the names the files and 0044/0046 use", () => {
  assert.ok(existsSync(FILE), "0047 present");
  const sql = readFileSync(FILE, "utf8");
  const earlier = readdirSync(DIR).filter((f) => /^00(0\d|1\d|2\d|3\d|4[0-2])_.*\.sql$/.test(f)).map(read).join("\n");
  const floors = read("0044_auth_hardening.sql") + read("0046_business_token_floor.sql");
  for (const [tbl, all, readPol, base] of NINE) {
    assert.ok(sql.includes(`('${tbl}',`) && sql.includes(`'${all}'`) && sql.includes(`'${readPol}'`) && sql.includes(`'${base}')`), `${tbl} row`);
    // the FOR ALL policy really is what the files create ...
    assert.match(earlier, new RegExp(`create policy "${all}" on public\\.${tbl}\\s+for all to authenticated`), `${all} created FOR ALL by the files`);
    // ... and the read policy is what 0044/0046 try to floor, but no file creates it
    assert.ok(floors.includes(`'${readPol}'`), `${readPol} named in 0044/0046`);
    assert.doesNotMatch(earlier, new RegExp(`create policy "${readPol}"`), `${readPol} not created by an earlier file`);
  }
});

test("0047 also splits businesses' FOR ALL owner policy, which cannot change writes or public reads", () => {
  const sql = readFileSync(FILE, "utf8");
  const files = readdirSync(DIR).filter((f) => /^00\d\d_.*\.sql$/.test(f)).sort();
  const earlier = files.filter((f) => f < "0047").map(read).join("\n");
  assert.ok(sql.includes("('businesses',        'businesses owner write',      'businesses owner read',        'businesses owner')"), "businesses row in the 0047 loop");
  // 0001: the FOR ALL policy and the separate owner read, same owner_id rule
  const initial = read("0001_initial_schema.sql");
  assert.match(initial, /create policy "businesses owner write"\s+on public\.businesses\s+for all to authenticated\s+using \(\(select auth\.uid\(\)\) = owner_id\)\s+with check \(\(select auth\.uid\(\)\) = owner_id\)/);
  assert.match(initial, /create policy "businesses owner read"\s+on public\.businesses\s+for select to authenticated using \(\(select auth\.uid\(\)\) = owner_id\)/);
  // the read already gets the floor from 0046 (0047 then only adds the write split)
  assert.match(read("0046_business_token_floor.sql"), /\('businesses',\s+'businesses owner read',\s+'\(select auth\.uid\(\)\) = owner_id'\)/);
  // nobody else re-creates or drops these names before 0047
  for (const name of ["businesses owner write", "businesses owner insert", "businesses owner update", "businesses owner delete"]) {
    const count = (earlier.match(new RegExp(`policy (if exists )?"${name}"`, "g")) || []).length;
    assert.equal(count, name === "businesses owner write" ? 1 : 0, `${name} only where expected before 0047`);
  }
  // public reads do not use the base-table policies: 0008 dropped the public
  // policy, revoked anon SELECT and serves listings through businesses_public
  const lockdown = read("0008_restrict_business_public_read.sql");
  assert.match(lockdown, /drop policy if exists "businesses public read published" on public\.businesses;/);
  assert.match(lockdown, /revoke select on public\.businesses from anon;/);
  assert.match(lockdown, /create view public\.businesses_public as/);
  const after0008 = files.filter((f) => f >= "0009" && f < "0047").map(read).join("\n");
  assert.doesNotMatch(after0008, /create policy "businesses public read published"/, "public policy not re-created after 0008");
  assert.doesNotMatch(after0008, /grant select on public\.businesses to anon/, "anon not given the base table back");
  // writes: grants stay as 0024 left them (only UPDATE (logo) for signed-in users)
  const writes = read("0024_vendor_table_write_lockdown.sql");
  assert.match(writes, /revoke insert, update, delete on public\.businesses from authenticated;/);
  assert.match(writes, /grant\s+update \(logo\)\s+on public\.businesses to authenticated;/);
  assert.doesNotMatch(sql, /\b(grant|revoke)\b[^\n]*businesses/i, "0047 changes no grant on businesses");
  // the header explains why it is safe, and the pre-check lists it
  const header = sql.slice(0, sql.indexOf("do $$"));
  assert.match(header, /The tenth, businesses/);
  assert.match(header, /'businesses'\)/);
});

test("0047 split: SELECT gets the floor, writes keep the original expressions, FOR ALL dropped last", () => {
  const sql = readFileSync(FILE, "utf8");
  assert.match(sql, /'create policy %I on public\.%I as %s for select to %s using \(\(%s\) and \(select public\.token_fresh\(\)\)\)',\s*t\.read_pol, t\.tbl, lower\(a\.permissive\), roles_sql, a\.qual\)/);
  assert.match(sql, /check_expr := coalesce\(a\.with_check, a\.qual\);/);
  assert.match(sql, /for insert to %s with check \(%s\)',\s*t\.base \|\| ' insert', t\.tbl, lower\(a\.permissive\), roles_sql, check_expr\)/);
  assert.match(sql, /for update to %s using \(%s\) with check \(%s\)',\s*t\.base \|\| ' update', t\.tbl, lower\(a\.permissive\), roles_sql, a\.qual, check_expr\)/);
  assert.match(sql, /for delete to %s using \(%s\)',\s*t\.base \|\| ' delete', t\.tbl, lower\(a\.permissive\), roles_sql, a\.qual\)/);
  const drop = sql.indexOf("execute format('drop policy %I on public.%I', t.all_pol, t.tbl)");
  assert.ok(drop > sql.indexOf("' delete', t.tbl"), "FOR ALL dropped only after the replacements exist");
  // never overwrite or widen: a taken write-policy name leaves the table alone
  assert.match(sql, /if taken is not null then[\s\S]*?continue;/);
  // read policy already floored: nothing
  assert.match(sql, /elsif coalesce\(r\.qual, ''\) !~ 'token_fresh' then/);
  // no hard-coded expression: everything is read from pg_policies
  assert.doesNotMatch(sql.slice(sql.indexOf("do $$\ndeclare")), /is_business_owner\(business_id\)\)?\s*(with check|\))/);
});

test("0047 stops before changing anything without token_fresh(), and ends with the gap NOTICE", () => {
  const sql = readFileSync(FILE, "utf8");
  const guard = sql.indexOf("to_regprocedure('public.token_fresh()') is null");
  assert.ok(guard > 0 && guard < sql.indexOf("for t in"), "guard first");
  assert.match(sql, /raise exception '0047: public\.token_fresh\(\) is missing/);
  const gap = sql.lastIndexOf("do $$");
  const tail = sql.slice(gap);
  assert.match(tail, /cmd in \('SELECT', 'ALL'\)/);
  assert.match(tail, /roles && array\['authenticated', 'public'\]::name\[\]/);
  assert.match(tail, /!~ 'token_fresh'/);
  assert.match(tail, /raise notice '0047: GAP - /);
  assert.match(tail, /raise notice '0047: every account-scoped/);
});

test("0047 header carries a read-only pre-check for the live database; 0043-0046 untouched by it", () => {
  const sql = readFileSync(FILE, "utf8");
  const header = sql.slice(0, sql.indexOf("do $$"));
  const query = header.slice(header.indexOf("--   select tablename"));
  assert.match(query, /from pg_policies/);
  assert.doesNotMatch(query, /\b(alter|create|drop|insert|update|delete|grant|revoke)\b/i, "read-only");
  for (const [tbl] of NINE) assert.ok(query.includes(`'${tbl}'`), `pre-check lists ${tbl}`);
  for (const name of ["0043_verify_later.sql", "0044_auth_hardening.sql", "0045_clear_customer_throwaway_passwords.sql", "0046_business_token_floor.sql"]) {
    assert.ok(existsSync(join(DIR, name)), name);
  }
});
