import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const dir = new URL("../supabase/migrations/", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();

// Every table whose currency column 0001 limits to GBP/TRY must be widened by a
// later migration, or an EU business (EUR) fails the CHECK on its first write.
test("EUR is allowed on every table 0001 restricts to GBP/TRY", () => {
  const initial = readFileSync(new URL("0001_initial_schema.sql", dir), "utf8");
  const tables = [...initial.matchAll(/create table public\.(\w+) \(([\s\S]*?)\n\);/g)]
    .filter(([, , body]) => /check \(currency in \('GBP','TRY'\)\)/.test(body))
    .map(([, name]) => name);
  assert.ok(tables.length >= 6);
  const later = files.filter((f) => f > "0001").map((f) => readFileSync(new URL(f, dir), "utf8")).join("\n");
  assert.match(later, /'+GBP'+,'+EUR'+,'+TRY'+/);
  for (const table of tables) assert.ok(later.includes(`'${table}'`), `${table} not widened to EUR`);
});
