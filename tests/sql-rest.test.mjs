import test from "node:test";
import assert from "node:assert/strict";

// Integration tests for src/lib/db/sqlRest.ts against a real Postgres.
// Point SQLREST_TEST_DATABASE_URL at a scratch database to run them, e.g.
//   SQLREST_TEST_DATABASE_URL=postgresql://postgres@localhost:55432/postgres npm test
// Without it they are skipped, so the default suite still runs anywhere.

const url = process.env.SQLREST_TEST_DATABASE_URL;
const skip = url ? false : "SQLREST_TEST_DATABASE_URL not set";

let pool;
let client;
let SqlRestClient;

test.before(async () => {
  if (!url) return;
  ({ SqlRestClient } = await import("../src/lib/db/sqlRest.ts"));
  const pg = (await import("pg")).default;
  pool = new pg.Pool({ connectionString: url });
  await pool.query(`
    drop schema public cascade; create schema public;
    set timezone = 'UTC';
    create table public.owners (id uuid primary key, name text not null);
    create table public.items (
      id uuid primary key default gen_random_uuid(),
      owner_id uuid references public.owners(id),
      name text not null,
      big bigint,
      price numeric(10,2) default 0 not null,
      tags text[] default '{}' not null,
      extra jsonb default '{}'::jsonb not null,
      status text default 'active' not null,
      created_at timestamptz default now() not null
    );
    create table public.kv (key text primary key, value jsonb default '{}'::jsonb not null, hits integer default 0 not null);
    create function public.add(a integer, b integer default 1) returns integer language sql as $$ select a + b $$;
    create function public.make_owner(p jsonb) returns public.owners language sql as $$ insert into public.owners select * from jsonb_populate_record(null::public.owners, p) returning * $$;
    create function public.noop(p uuid) returns void language sql as $$ select $$;
    create function public.owner_names() returns setof public.owners language sql as $$ select * from public.owners order by name $$;
    create function public.boom() returns void language plpgsql as $$ begin raise exception 'This offer is sold out.'; end $$;
  `);
  client = new SqlRestClient(async (text, params) => (await pool.query(text, params)).rows);
});

test.after(async () => {
  if (pool) await pool.end();
});

const OWNER = "11111111-1111-4111-8111-111111111111";
const OWNER2 = "22222222-2222-4222-8222-222222222222";

test("insert + select() returns rows shaped like PostgREST", { skip }, async () => {
  const owner = await client.from("owners").insert({ id: OWNER, name: "Ada" }).select().single();
  assert.equal(owner.error, null);
  assert.deepEqual(owner.data, { id: OWNER, name: "Ada" });

  const { data, error, status } = await client
    .from("items")
    .insert([
      { owner_id: OWNER, name: "a", big: 1785852000000, price: 12.5, tags: ["x", "y"], extra: { n: 1, flag: true } },
      { owner_id: OWNER, name: "b", big: 2, extra: { n: 2 } },
    ])
    .select("id, name, big, price, tags, extra, status, created_at");
  assert.equal(error, null);
  assert.equal(status, 201);
  assert.equal(data.length, 2);
  assert.equal(typeof data[0].big, "number", "bigint comes back as a JSON number");
  assert.equal(data[0].big, 1785852000000);
  assert.equal(data[0].price, 12.5);
  assert.deepEqual(data[0].tags, ["x", "y"]);
  assert.deepEqual(data[0].extra, { n: 1, flag: true });
  assert.equal(data[1].status, "active", "omitted columns take their defaults");
  assert.match(data[0].created_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?\+00:00$/);
});

test("insert without select() returns null data", { skip }, async () => {
  const res = await client.from("items").insert({ owner_id: OWNER, name: "c", big: 3 });
  assert.equal(res.error, null);
  assert.equal(res.data, null);
});

test("filters: eq, neq, gt/gte/lt/lte, in, is, ilike, order, limit", { skip }, async () => {
  const gt = await client.from("items").select("name").gt("big", 1).lte("big", 3).order("big", { ascending: false });
  assert.deepEqual(gt.data.map((r) => r.name), ["c", "b"]);
  const inList = await client.from("items").select("name").in("name", ["a", "c"]).order("name");
  assert.deepEqual(inList.data.map((r) => r.name), ["a", "c"]);
  const empty = await client.from("items").select("name").in("name", []);
  assert.deepEqual(empty.data, []);
  const ne = await client.from("items").select("name").neq("name", "a").order("name");
  assert.deepEqual(ne.data.map((r) => r.name), ["b", "c"]);
  const isNull = await client.from("items").select("name").is("owner_id", null);
  assert.deepEqual(isNull.data, []);
  const ilike = await client.from("items").select("name").ilike("name", "A");
  assert.deepEqual(ilike.data.map((r) => r.name), ["a"]);
  const limited = await client.from("items").select("name").order("name").limit(2);
  assert.deepEqual(limited.data.map((r) => r.name), ["a", "b"]);
  const ranged = await client.from("items").select("name").order("name").range(1, 2);
  assert.deepEqual(ranged.data.map((r) => r.name), ["b", "c"]);
});

test("JSON path filters and contains", { skip }, async () => {
  await client.from("items").update({ extra: { slugAliases: ["old-slug"], code: "AB12" } }).eq("name", "c");
  const byText = await client.from("items").select("name").filter("extra->>code", "eq", "AB12");
  assert.deepEqual(byText.data.map((r) => r.name), ["c"]);
  const contains = await client.from("items").select("name").contains("extra->slugAliases", JSON.stringify(["old-slug"]));
  assert.deepEqual(contains.data.map((r) => r.name), ["c"]);
  const missingKey = await client.from("items").select("name").is("extra->loyaltyAwardedAt", null).order("name");
  assert.deepEqual(missingKey.data.map((r) => r.name), ["a", "b", "c"], "an absent key matches is(null)");
  const notNull = await client.from("items").select("name").not("extra->slugAliases", "is", null);
  assert.deepEqual(notNull.data.map((r) => r.name), ["c"]);
});

test("not(in) and or() string syntax", { skip }, async () => {
  const notIn = await client.from("items").select("name").not("name", "in", "(a,b)");
  assert.deepEqual(notIn.data.map((r) => r.name), ["c"]);
  const either = await client.from("items").select("name").or("name.eq.a,big.is.null").order("name");
  assert.deepEqual(either.data.map((r) => r.name), ["a"]);
});

test("count exact with head", { skip }, async () => {
  const res = await client.from("items").select("id", { count: "exact", head: true }).eq("owner_id", OWNER);
  assert.equal(res.error, null);
  assert.equal(res.data, null);
  assert.equal(res.count, 3);
});

test("single and maybeSingle follow PostgREST semantics", { skip }, async () => {
  const none = await client.from("items").select("id").eq("name", "zzz").maybeSingle();
  assert.equal(none.error, null);
  assert.equal(none.data, null);
  const many = await client.from("items").select("id").maybeSingle();
  assert.equal(many.error.code, "PGRST116");
  const missing = await client.from("items").select("id").eq("name", "zzz").single();
  assert.equal(missing.error.code, "PGRST116");
  assert.equal(missing.data, null);
});

test("update with select returns changed rows; single-column update works", { skip }, async () => {
  const one = await client.from("items").update({ status: "archived" }).eq("name", "b").select("name, status");
  assert.deepEqual(one.data, [{ name: "b", status: "archived" }]);
  const multi = await client.from("items").update({ status: "active", big: 20 }).eq("name", "b").select("big, status").single();
  assert.deepEqual(multi.data, { big: 20, status: "active" });
  const noMatch = await client.from("items").update({ status: "x" }).eq("name", "nope").select("id");
  assert.deepEqual(noMatch.data, []);
});

test("conditional claim: update ... is(json key, null) only matches once", { skip }, async () => {
  const first = await client.from("items").update({ extra: { loyaltyAwardedAt: 1 } }).eq("name", "a").is("extra->loyaltyAwardedAt", null).select("id");
  assert.equal(first.data.length, 1);
  const second = await client.from("items").update({ extra: { loyaltyAwardedAt: 2 } }).eq("name", "a").is("extra->loyaltyAwardedAt", null).select("id");
  assert.equal(second.data.length, 0);
});

test("upsert: default pk target, onConflict, ignoreDuplicates returns no row for a duplicate", { skip }, async () => {
  const a = await client.from("kv").upsert({ key: "pricing", value: { a: 1 } }).select().single();
  assert.deepEqual(a.data, { key: "pricing", value: { a: 1 }, hits: 0 });
  const b = await client.from("kv").upsert({ key: "pricing", value: { a: 2 } }, { onConflict: "key" }).select().single();
  assert.deepEqual(b.data.value, { a: 2 });
  const fresh = await client.from("kv").upsert({ key: "evt_1" }, { onConflict: "key", ignoreDuplicates: true }).select("key");
  assert.deepEqual(fresh.data, [{ key: "evt_1" }]);
  const dup = await client.from("kv").upsert({ key: "evt_1" }, { onConflict: "key", ignoreDuplicates: true }).select("key");
  assert.deepEqual(dup.data, [], "a duplicate claim returns nothing, which is how webhook idempotency detects replays");
});

test("delete with filters", { skip }, async () => {
  const del = await client.from("kv").delete().eq("key", "evt_1").select("key");
  assert.deepEqual(del.data, [{ key: "evt_1" }]);
  const plain = await client.from("kv").delete().eq("key", "nothing");
  assert.equal(plain.error, null);
});

test("embedded many-to-one relation in select", { skip }, async () => {
  const res = await client.from("items").select("name, owners(name)").eq("name", "a").single();
  assert.deepEqual(res.data, { name: "a", owners: { name: "Ada" } });
});

test("rpc: scalar, composite, void, setof, defaults and raised errors", { skip }, async () => {
  assert.deepEqual((await client.rpc("add", { a: 2, b: 3 })).data, 5);
  assert.deepEqual((await client.rpc("add", { a: 2 })).data, 3, "defaulted args may be omitted");
  const made = await client.rpc("make_owner", { p: { id: OWNER2, name: "Bea" } });
  assert.deepEqual(made.data, { id: OWNER2, name: "Bea" });
  const v = await client.rpc("noop", { p: OWNER });
  assert.equal(v.error, null);
  assert.equal(v.data, null);
  const set = await client.rpc("owner_names");
  assert.deepEqual(set.data.map((o) => o.name), ["Ada", "Bea"]);
  const boom = await client.rpc("boom");
  assert.equal(boom.data, null);
  assert.equal(boom.error.code, "P0001");
  assert.equal(boom.error.message, "This offer is sold out.");
  const missing = await client.rpc("does_not_exist");
  assert.equal(missing.error.code, "PGRST202");
});

test("database errors surface as { error } with the SQLSTATE code", { skip }, async () => {
  const dup = await client.from("owners").insert({ id: OWNER, name: "again" });
  assert.equal(dup.data, null);
  assert.equal(dup.error.code, "23505");
  const bad = await client.from("items").select("not a column");
  assert.ok(bad.error, "invalid identifiers are refused before reaching SQL");
});

test("identifiers are validated, values are parameterised", { skip }, async () => {
  const injection = await client.from("items").select("name").eq("name", "a'; drop table public.items; --");
  assert.equal(injection.error, null);
  assert.deepEqual(injection.data, []);
  const still = await client.from("items").select("id", { count: "exact", head: true });
  assert.equal(still.count, 3);
  const badCol = await client.from("items").select("name").eq("name; drop table x", "a");
  assert.ok(badCol.error);
});
