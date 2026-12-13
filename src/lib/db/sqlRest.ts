/**
 * A small PostgREST-compatible query builder that runs as plain SQL.
 *
 * Why this exists: on Supabase, trusted server code talked to the database
 * through supabase-js with the service-role key, i.e. through PostgREST with
 * RLS bypassed. Neon's Data API only accepts end-user tokens, so the server
 * instead connects straight to Postgres as the database owner. This module
 * keeps every existing `admin.from(...).select(...).eq(...)` call site working
 * unchanged by translating the subset of the PostgREST builder this app uses
 * into parameterised SQL.
 *
 * Results are produced by Postgres itself (`to_jsonb`), so value shapes match
 * what PostgREST returned: bigint as JSON numbers, timestamptz as ISO strings
 * with an offset, jsonb as nested objects.
 *
 * Supported (everything the codebase uses, nothing more):
 *   from(t).select(cols?, { count: "exact", head? })
 *   insert(row|rows) / upsert(row|rows, { onConflict?, ignoreDuplicates? })
 *   update(patch) / delete()   - each optionally followed by .select(cols?)
 *   filters: eq neq gt gte lt lte in is like ilike contains not or filter match
 *   modifiers: order limit range single maybeSingle
 *   rpc(fn, args)
 * Column references may be JSON paths ("extra->key", "extra->>key").
 * Select lists may embed a many-to-one relation: "col, rel(colA, colB)".
 *
 * Pure TypeScript with no imports, so node --test can load it directly.
 */

export type SqlExecutor = (text: string, params: unknown[]) => Promise<Record<string, unknown>[]>;

export interface SqlRestError {
  message: string;
  code: string;
  details: string | null;
  hint: string | null;
}

export interface SqlRestResult<T = any> {
  data: T;
  error: SqlRestError | null;
  count: number | null;
  status: number;
  statusText: string;
}

type Op = "select" | "insert" | "upsert" | "update" | "delete";

interface Catalog {
  primaryKey(table: string): Promise<string[]>;
  manyToOne(table: string, rel: string): Promise<{ fromCols: string[]; toCols: string[] } | null>;
  fn(name: string): Promise<FunctionInfo | null>;
}

interface FunctionInfo {
  returnsSet: boolean;
  returnsVoid: boolean;
  args: { name: string; type: string; hasDefault: boolean }[];
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const JSON_KEY = /^[A-Za-z0-9_\-]+$/;

export class SqlRestQueryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SqlRestQueryError";
  }
}

function quoteIdent(name: string): string {
  if (!IDENT.test(name)) throw new SqlRestQueryError(`Invalid identifier: ${name}`);
  return `"${name}"`;
}

/** "extra->a->>b" -> "extra"->'a'->>'b'. Plain names are just quoted. */
export function columnRef(ref: string, alias?: string): string {
  const trimmed = ref.trim();
  const parts = trimmed.split(/(->>|->)/);
  const base = parts.shift() as string;
  let sql = (alias ? `${quoteIdent(alias)}.` : "") + quoteIdent(base);
  for (let i = 0; i < parts.length; i += 2) {
    const arrow = parts[i];
    const key = parts[i + 1];
    if (!key || !JSON_KEY.test(key)) throw new SqlRestQueryError(`Invalid JSON path in column: ${ref}`);
    sql += /^\d+$/.test(key) ? `${arrow}${key}` : `${arrow}'${key}'`;
  }
  return sql;
}

/** Splits on commas that are not inside parentheses. */
function splitTopLevel(input: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of input) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

/** JSON-serialisable form of a value headed for a jsonb parameter. */
function toJsonValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  return value;
}

/** Scalar parameter as the driver should receive it. */
function toParam(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (value !== null && typeof value === "object" && !Array.isArray(value)) return JSON.stringify(value);
  return value;
}

/** Parses a PostgREST list literal "(a,b,"c d")" into ["a","b","c d"]. */
function parseList(literal: string): string[] {
  const inner = literal.trim().replace(/^\(/, "").replace(/\)$/, "");
  if (!inner) return [];
  return inner.split(",").map((part) => part.trim().replace(/^"(.*)"$/, "$1"));
}

function parseScalarLiteral(raw: string): unknown {
  if (raw === "null") return null;
  if (raw === "true") return true;
  if (raw === "false") return false;
  return raw;
}

class Params {
  readonly values: unknown[] = [];
  add(value: unknown): string {
    this.values.push(value);
    return `$${this.values.length}`;
  }
}

type FilterFn = (params: Params) => string;

function comparison(op: string, col: string, value: unknown): FilterFn {
  // Identifiers are validated when the SQL is built, inside execute()'s
  // try/catch, so a bad column name comes back as { error } like PostgREST
  // rather than throwing at the call site.
  return (params) => {
    const ref = columnRef(col);
    switch (op) {
      case "eq":
        return `${ref} = ${params.add(toParam(value))}`;
      case "neq":
        return `${ref} <> ${params.add(toParam(value))}`;
      case "gt":
        return `${ref} > ${params.add(toParam(value))}`;
      case "gte":
        return `${ref} >= ${params.add(toParam(value))}`;
      case "lt":
        return `${ref} < ${params.add(toParam(value))}`;
      case "lte":
        return `${ref} <= ${params.add(toParam(value))}`;
      case "like":
        return `${ref} like ${params.add(value)}`;
      case "ilike":
        return `${ref} ilike ${params.add(value)}`;
      case "in": {
        const list = Array.isArray(value) ? value : parseList(String(value));
        if (list.length === 0) return "false";
        return `${ref} = any(${params.add(list.map(toParam))})`;
      }
      case "is": {
        const v = typeof value === "string" ? parseScalarLiteral(value) : value;
        if (v === null) return `${ref} is null`;
        if (v === true) return `${ref} is true`;
        if (v === false) return `${ref} is false`;
        throw new SqlRestQueryError(`Unsupported is() value: ${String(value)}`);
      }
      case "cs":
      case "contains": {
        const json = typeof value === "string" ? value : JSON.stringify(toJsonValue(value));
        return `${ref} @> ${params.add(json)}::jsonb`;
      }
      default:
        throw new SqlRestQueryError(`Unsupported filter operator: ${op}`);
    }
  };
}

function negate(op: string, col: string, value: unknown): FilterFn {
  const inner = comparison(op, col, value);
  if (op === "is") {
    return () => {
      const ref = columnRef(col);
      const v = typeof value === "string" ? parseScalarLiteral(value) : value;
      if (v === null) return `${ref} is not null`;
      if (v === true) return `${ref} is not true`;
      if (v === false) return `${ref} is not false`;
      throw new SqlRestQueryError(`Unsupported not.is value: ${String(value)}`);
    };
  }
  return (params) => `not (${inner(params)})`;
}

/** "a.is.null,b.eq.5" -> (a is null or b = $n) */
function orFilter(expression: string): FilterFn {
  const clauses = splitTopLevel(expression).map((clause) => {
    const negated = clause.includes(".not.");
    const cleaned = clause.replace(".not.", ".");
    const firstDot = cleaned.indexOf(".");
    const secondDot = cleaned.indexOf(".", firstDot + 1);
    if (firstDot < 0 || secondDot < 0) throw new SqlRestQueryError(`Unsupported or() clause: ${clause}`);
    const col = cleaned.slice(0, firstDot);
    const op = cleaned.slice(firstDot + 1, secondDot);
    const raw = cleaned.slice(secondDot + 1);
    const value = op === "in" ? parseList(raw) : parseScalarLiteral(raw);
    return negated ? negate(op, col, value) : comparison(op, col, value);
  });
  return (params) => `(${clauses.map((fn) => fn(params)).join(" or ")})`;
}

function ok<T>(data: T, count: number | null = null, status = 200): SqlRestResult<T> {
  return { data, error: null, count, status, statusText: "OK" };
}

function fail(error: SqlRestError, status = 400): SqlRestResult<null> {
  return { data: null, error, count: null, status, statusText: "Error" };
}

export function toSqlRestError(error: unknown): SqlRestError {
  const e = error as { message?: string; code?: string; detail?: string; details?: string; hint?: string };
  return {
    message: e?.message || String(error),
    code: e?.code || "",
    details: e?.detail ?? e?.details ?? null,
    hint: e?.hint ?? null,
  };
}

// Result mirrors supabase-js's untyped client: rows are any[] until .single()
// or .maybeSingle() narrows them to one row. Call sites rely on any[] so that
// `(data ?? []).map((row) => ...)` gets a contextually typed callback.
export class SqlRestQueryBuilder<Result = any[]> implements PromiseLike<SqlRestResult<Result>> {
  private op: Op = "select";
  private columns = "*";
  private returning: string | null = null;
  private countMode: "exact" | null = null;
  private head = false;
  private values: Record<string, unknown>[] = [];
  private onConflict: string | null = null;
  private ignoreDuplicates = false;
  private filters: FilterFn[] = [];
  private orders: { col: string; ascending: boolean; nullsFirst?: boolean }[] = [];
  private limitN: number | null = null;
  private offsetN: number | null = null;
  private singleMode: "single" | "maybe" | null = null;

  private readonly table: string;
  private readonly exec: SqlExecutor;
  private readonly catalog: Catalog;

  // Plain assignments, not parameter properties: node --test strips types
  // without transforming, and parameter properties need a transform.
  constructor(table: string, exec: SqlExecutor, catalog: Catalog) {
    this.table = table;
    this.exec = exec;
    this.catalog = catalog;
  }

  select(columns = "*", options: { count?: "exact" | "planned" | "estimated"; head?: boolean } = {}): this {
    if (this.op === "select") {
      this.columns = columns;
      if (options.count) this.countMode = "exact";
      if (options.head) this.head = true;
    } else {
      this.returning = columns;
    }
    return this;
  }

  insert(values: Record<string, unknown> | Record<string, unknown>[]): this {
    this.op = "insert";
    this.values = Array.isArray(values) ? values : [values];
    return this;
  }

  upsert(
    values: Record<string, unknown> | Record<string, unknown>[],
    options: { onConflict?: string; ignoreDuplicates?: boolean } = {},
  ): this {
    this.op = "upsert";
    this.values = Array.isArray(values) ? values : [values];
    this.onConflict = options.onConflict ?? null;
    this.ignoreDuplicates = options.ignoreDuplicates === true;
    return this;
  }

  update(values: Record<string, unknown>): this {
    this.op = "update";
    this.values = [values];
    return this;
  }

  delete(): this {
    this.op = "delete";
    return this;
  }

  eq(col: string, value: unknown): this {
    this.filters.push(comparison("eq", col, value));
    return this;
  }
  neq(col: string, value: unknown): this {
    this.filters.push(comparison("neq", col, value));
    return this;
  }
  gt(col: string, value: unknown): this {
    this.filters.push(comparison("gt", col, value));
    return this;
  }
  gte(col: string, value: unknown): this {
    this.filters.push(comparison("gte", col, value));
    return this;
  }
  lt(col: string, value: unknown): this {
    this.filters.push(comparison("lt", col, value));
    return this;
  }
  lte(col: string, value: unknown): this {
    this.filters.push(comparison("lte", col, value));
    return this;
  }
  like(col: string, pattern: string): this {
    this.filters.push(comparison("like", col, pattern));
    return this;
  }
  ilike(col: string, pattern: string): this {
    this.filters.push(comparison("ilike", col, pattern));
    return this;
  }
  in(col: string, values: readonly unknown[]): this {
    this.filters.push(comparison("in", col, [...values]));
    return this;
  }
  is(col: string, value: null | boolean): this {
    this.filters.push(comparison("is", col, value));
    return this;
  }
  contains(col: string, value: unknown): this {
    this.filters.push(comparison("contains", col, value));
    return this;
  }
  not(col: string, op: string, value: unknown): this {
    this.filters.push(negate(op, col, value));
    return this;
  }
  or(expression: string): this {
    this.filters.push(orFilter(expression));
    return this;
  }
  filter(col: string, op: string, value: unknown): this {
    if (op.startsWith("not.")) this.filters.push(negate(op.slice(4), col, value));
    else this.filters.push(comparison(op, col, value));
    return this;
  }
  match(query: Record<string, unknown>): this {
    for (const [col, value] of Object.entries(query)) this.eq(col, value);
    return this;
  }

  order(col: string, options: { ascending?: boolean; nullsFirst?: boolean } = {}): this {
    this.orders.push({ col, ascending: options.ascending !== false, nullsFirst: options.nullsFirst });
    return this;
  }
  limit(count: number): this {
    this.limitN = Math.max(0, Math.floor(count));
    return this;
  }
  range(from: number, to: number): this {
    this.offsetN = Math.max(0, Math.floor(from));
    this.limitN = Math.max(0, Math.floor(to) - Math.floor(from) + 1);
    return this;
  }
  single(): SqlRestQueryBuilder<any> {
    this.singleMode = "single";
    return this as unknown as SqlRestQueryBuilder<any>;
  }
  maybeSingle(): SqlRestQueryBuilder<any> {
    this.singleMode = "maybe";
    return this as unknown as SqlRestQueryBuilder<any>;
  }

  then<R1 = SqlRestResult<Result>, R2 = never>(
    onfulfilled?: ((value: SqlRestResult<Result>) => R1 | PromiseLike<R1>) | null,
    onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): PromiseLike<R1 | R2> {
    return (this.execute() as Promise<SqlRestResult<Result>>).then(onfulfilled, onrejected);
  }

  private whereClause(params: Params): string {
    if (this.filters.length === 0) return "";
    return ` where ${this.filters.map((fn) => fn(params)).join(" and ")}`;
  }

  private orderClause(): string {
    if (this.orders.length === 0) return "";
    return ` order by ${this.orders
      .map((o) => `${columnRef(o.col)} ${o.ascending ? "asc" : "desc"}${o.nullsFirst === undefined ? "" : o.nullsFirst ? " nulls first" : " nulls last"}`)
      .join(", ")}`;
  }

  /** Builds the select list for `columns`, resolving embedded relations. */
  private async selectList(columns: string, alias: string): Promise<string> {
    const items = splitTopLevel(columns || "*");
    const out: string[] = [];
    for (const item of items) {
      if (item === "*") {
        out.push(`${quoteIdent(alias)}.*`);
        continue;
      }
      const embed = /^([A-Za-z_][A-Za-z0-9_]*)\((.*)\)$/.exec(item);
      if (embed) {
        const [, rel, relCols] = embed;
        const link = await this.catalog.manyToOne(this.table, rel);
        if (!link) throw new SqlRestQueryError(`No foreign key from ${this.table} to ${rel}`);
        const join = link.fromCols
          .map((c, i) => `${quoteIdent("r")}.${quoteIdent(link.toCols[i])} = ${quoteIdent(alias)}.${quoteIdent(c)}`)
          .join(" and ");
        const inner = splitTopLevel(relCols || "*")
          .map((c) => (c === "*" ? `${quoteIdent("r")}.*` : `${columnRef(c, "r")} as ${quoteIdent(c.split(/->>?/).pop() as string)}`))
          .join(", ");
        out.push(
          `(select to_jsonb(e) from (select ${inner} from public.${quoteIdent(rel)} ${quoteIdent("r")} where ${join} limit 1) e) as ${quoteIdent(rel)}`,
        );
        continue;
      }
      const aliasMatch = /^([A-Za-z_][A-Za-z0-9_]*):(.+)$/.exec(item);
      if (aliasMatch) {
        out.push(`${columnRef(aliasMatch[2], alias)} as ${quoteIdent(aliasMatch[1])}`);
        continue;
      }
      const name = item.split(/->>?/).pop() as string;
      out.push(`${columnRef(item, alias)} as ${quoteIdent(name)}`);
    }
    return out.join(", ");
  }

  private columnsOf(rows: Record<string, unknown>[]): string[] {
    const set = new Set<string>();
    for (const row of rows) for (const key of Object.keys(row)) if (row[key] !== undefined) set.add(key);
    const cols = [...set];
    cols.forEach(quoteIdent);
    return cols;
  }

  private rowsJson(rows: Record<string, unknown>[]): string {
    return JSON.stringify(
      rows.map((row) => Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined).map(([k, v]) => [k, toJsonValue(v)]))),
    );
  }

  private async buildSql(params: Params): Promise<{ text: string; wantsRows: boolean }> {
    const t = `public.${quoteIdent(this.table)}`;

    if (this.op === "select") {
      const list = await this.selectList(this.columns, "t");
      const where = this.whereClause(params);
      const order = this.orderClause();
      const window = this.orders.length ? `row_number() over (${order.trim()})` : "row_number() over ()";
      const limit = this.limitN !== null ? ` limit ${this.limitN}` : "";
      const offset = this.offsetN !== null ? ` offset ${this.offsetN}` : "";
      const count = this.countMode ? `(select count(*) from ${t} ${quoteIdent("t")}${where})` : "null";
      const data = this.head
        ? "null::jsonb"
        : `coalesce((select jsonb_agg(to_jsonb(q) - '__rn' order by q.__rn) from (select ${list}, ${window} as __rn from ${t} ${quoteIdent("t")}${where}${order}${limit}${offset}) q), '[]'::jsonb)`;
      return { text: `select ${data} as data, ${count} as count`, wantsRows: !this.head };
    }

    const returning = this.returning !== null ? ` returning ${await this.returningList(this.returning)}` : "";
    const wrapMany = (statements: string[]) => {
      const ctes = statements.map((s, i) => `q${i} as (${s})`).join(", ");
      if (this.returning === null) return `with ${ctes} select null::jsonb as data, null as count`;
      const union = statements.map((_, i) => `select * from q${i}`).join(" union all ");
      return `with ${ctes} select coalesce((select jsonb_agg(to_jsonb(q)) from (${union}) q), '[]'::jsonb) as data, null as count`;
    };
    const wrap = (statement: string) => wrapMany([statement]);

    if (this.op === "insert" || this.op === "upsert") {
      if (this.values.length === 0) return { text: `select '[]'::jsonb as data, null as count`, wantsRows: true };
      // Rows are grouped by the exact set of keys they carry, one INSERT per
      // group inside a single statement. A key a row leaves out then takes the
      // column DEFAULT, instead of NULL from a shared column list.
      const groups = new Map<string, Record<string, unknown>[]>();
      for (const row of this.values) {
        const key = this.columnsOf([row]).join(",");
        groups.set(key, [...(groups.get(key) ?? []), row]);
      }
      const target =
        this.op === "upsert"
          ? this.onConflict
            ? this.onConflict.split(",").map((c) => c.trim())
            : await this.catalog.primaryKey(this.table)
          : [];
      target.forEach(quoteIdent);
      const statements = [...groups.entries()].map(([key, rows]) => {
        const cols = key ? key.split(",") : [];
        if (cols.length === 0) return `insert into ${t} default values${returning}`;
        const colList = cols.map(quoteIdent).join(", ");
        const source = `select ${colList} from jsonb_populate_recordset(null::${t}, ${params.add(this.rowsJson(rows))}::jsonb)`;
        let conflict = "";
        if (this.op === "upsert") {
          const updatable = cols.filter((c) => !target.includes(c));
          conflict =
            this.ignoreDuplicates || updatable.length === 0
              ? ` on conflict (${target.map(quoteIdent).join(", ")}) do nothing`
              : ` on conflict (${target.map(quoteIdent).join(", ")}) do update set ${updatable.map((c) => `${quoteIdent(c)} = excluded.${quoteIdent(c)}`).join(", ")}`;
        }
        return `insert into ${t} (${colList}) ${source}${conflict}${returning}`;
      });
      return { text: wrapMany(statements), wantsRows: this.returning !== null };
    }

    if (this.op === "update") {
      const patch = this.values[0] ?? {};
      const cols = this.columnsOf([patch]);
      if (cols.length === 0) throw new SqlRestQueryError("update() called with no columns");
      const colList = cols.map(quoteIdent).join(", ");
      const source = `(select ${colList} from jsonb_populate_record(null::${t}, ${params.add(this.rowsJson([patch]).slice(1, -1))}::jsonb))`;
      const set = cols.length === 1 ? `${colList} = (select ${colList} from ${source} s)` : `(${colList}) = ${source}`;
      return { text: wrap(`update ${t} set ${set}${this.whereClause(params)}${returning}`), wantsRows: this.returning !== null };
    }

    return { text: wrap(`delete from ${t}${this.whereClause(params)}${returning}`), wantsRows: this.returning !== null };
  }

  private async returningList(columns: string): Promise<string> {
    const items = splitTopLevel(columns || "*");
    return items
      .map((item) => {
        if (item === "*") return "*";
        if (/\(/.test(item)) throw new SqlRestQueryError("Embedded relations are not supported in returning()");
        return `${columnRef(item)} as ${quoteIdent(item.split(/->>?/).pop() as string)}`;
      })
      .join(", ");
  }

  async execute(): Promise<SqlRestResult> {
    const params = new Params();
    let built: { text: string; wantsRows: boolean };
    try {
      built = await this.buildSql(params);
    } catch (error) {
      return fail(toSqlRestError(error));
    }
    try {
      const rows = await this.exec(built.text, params.values);
      const first = rows[0] ?? {};
      const rawCount = first.count;
      const count = rawCount === null || rawCount === undefined ? null : Number(rawCount);
      let data = (first.data ?? null) as unknown;
      if (typeof data === "string") data = JSON.parse(data);
      if (this.singleMode && Array.isArray(data)) {
        if (data.length === 1) return ok(data[0], count);
        if (data.length === 0 && this.singleMode === "maybe") return ok(null, count);
        return fail(
          {
            message: "JSON object requested, multiple (or no) rows returned",
            code: "PGRST116",
            details: `The result contains ${data.length} rows`,
            hint: null,
          },
          406,
        );
      }
      return ok(data, count, this.op === "insert" || this.op === "upsert" ? 201 : 200);
    } catch (error) {
      return fail(toSqlRestError(error));
    }
  }
}

export class SqlRestClient {
  private readonly catalog: Catalog;
  private readonly exec: SqlExecutor;

  constructor(exec: SqlExecutor) {
    this.exec = exec;
    this.catalog = createCatalog(exec);
  }

  from(table: string): SqlRestQueryBuilder<any[]> {
    return new SqlRestQueryBuilder<any[]>(table, this.exec, this.catalog);
  }

  async rpc(fn: string, args: Record<string, unknown> = {}): Promise<SqlRestResult<any>> {
    try {
      const info = await this.catalog.fn(fn);
      if (!info) {
        return fail({ message: `Could not find the function public.${fn}`, code: "PGRST202", details: null, hint: null }, 404);
      }
      const params = new Params();
      const named: string[] = [];
      for (const [key, value] of Object.entries(args)) {
        if (value === undefined) continue;
        const arg = info.args.find((a) => a.name === key);
        if (!arg) {
          return fail({ message: `Function public.${fn} has no argument ${key}`, code: "PGRST202", details: null, hint: null }, 404);
        }
        const isJson = arg.type === "jsonb" || arg.type === "json";
        const param = isJson ? JSON.stringify(toJsonValue(value)) : toParam(value);
        named.push(`${quoteIdent(key)} => ${params.add(param)}::${arg.type}`);
      }
      const call = `public.${quoteIdent(fn)}(${named.join(", ")})`;
      const text = info.returnsVoid
        ? `select ${call}, null::jsonb as data`
        : info.returnsSet
          ? `select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) as data from ${call} x`
          : `select to_jsonb(${call}) as data`;
      const rows = await this.exec(text, params.values);
      let data = (rows[0]?.data ?? null) as unknown;
      if (typeof data === "string" && !info.returnsVoid) {
        try {
          data = JSON.parse(data);
        } catch {
          /* already a plain string */
        }
      }
      if (info.returnsVoid) data = null;
      return ok(data);
    } catch (error) {
      return fail(toSqlRestError(error));
    }
  }
}

function createCatalog(exec: SqlExecutor): Catalog {
  const pk = new Map<string, Promise<string[]>>();
  const fk = new Map<string, Promise<{ fromCols: string[]; toCols: string[] } | null>>();
  const fns = new Map<string, Promise<FunctionInfo | null>>();
  return {
    primaryKey(table) {
      if (!pk.has(table)) {
        pk.set(
          table,
          exec(
            `select array_to_json(array_agg(a.attname order by k.ord)) as cols
               from pg_index i
               join pg_class c on c.oid = i.indrelid
               join pg_namespace n on n.oid = c.relnamespace
               cross join lateral unnest(i.indkey) with ordinality as k(attnum, ord)
               join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
              where i.indisprimary and n.nspname = 'public' and c.relname = $1`,
            [table],
          ).then((rows) => {
            const cols = rows[0]?.cols;
            const list = (typeof cols === "string" ? JSON.parse(cols) : cols) as string[] | null;
            if (!list || list.length === 0) throw new SqlRestQueryError(`Table ${table} has no primary key`);
            return list;
          }),
        );
      }
      return pk.get(table) as Promise<string[]>;
    },
    manyToOne(table, rel) {
      const key = `${table}->${rel}`;
      if (!fk.has(key)) {
        fk.set(
          key,
          exec(
            `select array_to_json(array(select a.attname from unnest(con.conkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.n order by k.o)) as from_cols,
                    array_to_json(array(select a.attname from unnest(con.confkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = con.confrelid and a.attnum = k.n order by k.o)) as to_cols
               from pg_constraint con
               join pg_class src on src.oid = con.conrelid
               join pg_class dst on dst.oid = con.confrelid
               join pg_namespace n on n.oid = src.relnamespace
              where con.contype = 'f' and n.nspname = 'public' and src.relname = $1 and dst.relname = $2
              order by con.conname
              limit 1`,
            [table, rel],
          ).then((rows) => {
            if (!rows[0]) return null;
            const parse = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v) as string[];
            return { fromCols: parse(rows[0].from_cols), toCols: parse(rows[0].to_cols) };
          }),
        );
      }
      return fk.get(key) as Promise<{ fromCols: string[]; toCols: string[] } | null>;
    },
    fn(name) {
      if (!fns.has(name)) {
        fns.set(
          name,
          exec(
            `select p.proretset as returns_set,
                    p.prorettype = 'void'::regtype as returns_void,
                    coalesce(array_to_json(p.proargnames), '[]'::json) as arg_names,
                    coalesce((select json_agg(format_type(t, null) order by o) from unnest(p.proargtypes::oid[]) with ordinality u(t, o)), '[]'::json) as arg_types,
                    p.pronargdefaults as defaults
               from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = $1
              limit 1`,
            [name],
          ).then((rows) => {
            const row = rows[0];
            if (!row) return null;
            const parse = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v) as string[];
            const names = parse(row.arg_names);
            const types = parse(row.arg_types);
            const defaults = Number(row.defaults || 0);
            return {
              returnsSet: row.returns_set === true || row.returns_set === "t",
              returnsVoid: row.returns_void === true || row.returns_void === "t",
              args: types.map((type, i) => ({ name: names[i], type, hasDefault: i >= types.length - defaults })),
            };
          }),
        );
      }
      return fns.get(name) as Promise<FunctionInfo | null>;
    },
  };
}
