// In-memory stand-ins for getSupabaseAdmin(), getStripe() and Resend, driven
// by globalThis.__fake (set per test). Queries are answered by
// __fake.db(table, query) -> { data, error }; every query is recorded.

function state() {
  globalThis.__fake ??= { db: () => ({ data: null, error: null }), queries: [], stripe: null };
  return globalThis.__fake;
}

class Query {
  constructor(table) {
    this.q = { table, op: "select", columns: "", filters: [], values: null };
  }
  select(columns = "*") {
    if (this.q.op === "select") this.q.columns = columns;
    else this.q.returning = columns;
    return this;
  }
  insert(values) { this.q.op = "insert"; this.q.values = values; return this; }
  upsert(values) { this.q.op = "upsert"; this.q.values = values; return this; }
  update(values) { this.q.op = "update"; this.q.values = values; return this; }
  delete() { this.q.op = "delete"; return this; }
  eq(column, value) { this.q.filters.push(["eq", column, value]); return this; }
  neq(column, value) { this.q.filters.push(["neq", column, value]); return this; }
  in(column, value) { this.q.filters.push(["in", column, value]); return this; }
  gt(column, value) { this.q.filters.push(["gt", column, value]); return this; }
  gte(column, value) { this.q.filters.push(["gte", column, value]); return this; }
  lt(column, value) { this.q.filters.push(["lt", column, value]); return this; }
  lte(column, value) { this.q.filters.push(["lte", column, value]); return this; }
  is(column, value) { this.q.filters.push(["is", column, value]); return this; }
  not(column, op, value) { this.q.filters.push(["not", column, [op, value]]); return this; }
  or(expression) { this.q.filters.push(["or", expression, null]); return this; }
  ilike(column, value) { this.q.filters.push(["ilike", column, value]); return this; }
  contains(column, value) { this.q.filters.push(["contains", column, value]); return this; }
  range() { return this; }
  filter(column, op, value) { this.q.filters.push([op, column, value]); return this; }
  order() { return this; }
  limit() { return this; }
  maybeSingle() { this.q.single = true; return this; }
  single() { this.q.single = true; return this; }
  then(resolve, reject) {
    const fake = state();
    fake.queries.push(this.q);
    return Promise.resolve()
      .then(() => fake.db(this.q.table, this.q) ?? { data: null, error: null })
      .then(resolve, reject);
  }
}

export function getSupabaseAdmin() {
  const fake = state();
  return {
    from: (table) => new Query(table),
    rpc: async (name, args) => {
      fake.queries.push({ table: `rpc:${name}`, op: "rpc", values: args });
      return fake.rpc ? fake.rpc(name, args) : { data: null, error: null };
    },
    auth: {
      admin: {
        deleteUser: async (id) => {
          const q = { table: "auth.users", op: "delete", values: id, filters: [] };
          fake.queries.push(q);
          const answer = fake.db("auth.users", q);
          return { error: answer?.error ?? null };
        },
      },
    },
  };
}

export function getStripe() {
  const fake = state();
  if (!fake.stripe) throw new Error("Stripe is not configured.");
  return fake.stripe;
}

/** A test sets __fake.resend = { emails: { send } } to capture emails; otherwise there is no Resend. */
export function getResend() { return state().resend ?? null; }
export function getEmailFrom() { return "test@example.invalid"; }
