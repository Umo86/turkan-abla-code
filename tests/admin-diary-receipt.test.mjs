import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import { randomUUID } from "node:crypto";

const require = createRequire(import.meta.url);
// Run the real route handlers with no network, mail service or production credentials.
function compile(path, deps) {
  const source = readFileSync(
    new URL("../src/" + path, import.meta.url),
    "utf8",
  );
  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const exports = {};
  new Function("exports", "require", js)(exports, (id) =>
    id === "next/server"
      ? { NextResponse: Response }
      : id === "node:crypto" || id === "react"
        ? require(id)
        : deps,
  );
  return exports;
}
const businessId = randomUUID(),
  staffId = randomUUID(),
  serviceId = randomUUID(),
  id = randomUUID();
const request = (body) =>
  new Request("https://example.test/?businessId=" + businessId, {
    method: "POST",
    body: JSON.stringify(body),
  });
function setup() {
  let user = {
    uid: randomUUID(),
    role: "customer",
    email: "admin@example.test",
    profile: { isAdmin: false },
  };
  const writes = [],
    audit = [],
    emails = [];
  const db = {
    sql: async () => [],
    from(table) {
      const chain = {
        select() {
          return chain;
        },
        eq() {
          return chain;
        },
        order() {
          return { data: [] };
        },
        limit() {
          return chain;
        },
        in() {
          return chain;
        },
        gt() {
          return chain;
        },
        neq() {
          return chain;
        },
        insert(value) {
          audit.push(value);
          return {};
        },
        update(value) {
          writes.push(value);
          return chain;
        },
        delete() {
          writes.push("deleted");
          return chain;
        },
        single() {
          return chain.maybeSingle();
        },
        maybeSingle() {
          return {
            data: {
              bookings: {
                id,
                staff_id: staffId,
                business_id: businessId,
                date_str: "2032-01-01",
                time_str: "11:00",
                status: "booked",
                duration_mins: 30,
              },
              businesses: { id: businessId, business_name: "Salon" },
              services: {
                id: serviceId,
                name: "Cut",
                duration_minutes: 30,
                price_minor: 2000,
                active: true,
              },
              booking_payments: null,
            }[table],
          };
        },
      };
      return chain;
    },
    rpc: async () => ({}),
  };
  const deps = {
    requireServerUser: async () => user,
    requireAppCheck: async () => {},
    enforceDurableRateLimit: async () => {},
    serverErrorStatus: () => 403,
    getSupabaseAdmin: () => db,
    isUuid: (v) => typeof v === "string" && v.length === 36,
    makeT: () => (key) => key,
    localeFromRequest: () => "en",
    publicErrorMessage: (e) => e.message,
    effectivePaymentMethodsForRow: () => ({}),
    staffMayTakeService: () => true,
    resolveBookableStaff: async () => ({ ok: true, name: "Mia" }),
    timezoneForCountry: () => "Europe/London",
    venueSlotMillis: () => Date.now() + 86400000,
    expireStalePendingBookings: async () => {},
    resolveBusinessPlan: async () => "silver",
    bookingLimit: () => null,
    fetchStaffTimeOff: async () => [],
    canonicalPhone: () => "",
    resolveBookingChannel: () => "direct",
    notifyNewBooking: async () => {},
    createBookingWithinPlan: async (db, row) => {
      writes.push(row);
      return { data: row };
    },
    isLocalContactVerificationBypassEnabled: () => false,
    formatMoney: (n) => (n / 100).toFixed(2),
    LifecycleEmail: () => null,
    getEmailFrom: () => "test@example.test",
    getResend: () => ({
      emails: {
        send: async (mail, key) => {
          emails.push({ mail, key });
          return { data: { id: "test" } };
        },
      },
    }),
  };
  Object.assign(deps, compile("lib/adminApi.ts", deps));
  const diary = compile("app/api/admin/diary/route.ts", deps);
  const bookings = compile("app/api/bookings/route.ts", deps);
  const edits = compile("app/api/admin/bookings/route.ts", deps);
  const receipt = compile("lib/shopReceipt.ts", deps);
  return {
    user,
    db,
    writes,
    audit,
    emails,
    deps,
    diary,
    bookings,
    edits,
    receipt,
  };
}
const booking = {
  businessId,
  staffId,
  serviceId,
  dateStr: "2032-01-01",
  time: "11:00",
  customerName: "Alex",
};
const create = () => request({ action: "create", adminEntry: true, booking });
test("ordinary accounts cannot use admin controls", async () => {
  const { diary, bookings, edits, writes } = setup();
  for (const [handler, req] of [
    [diary.GET, request({})],
    [diary.PATCH, request({})],
    [bookings.POST, create()],
    [edits.DELETE, request({ id, confirm: true })],
  ])
    assert.equal((await handler(req)).status, 403);
  assert.deepEqual(writes, []);
});
test("admin walk-in respects leave and carries no personal admin contact details", async () => {
  const { user, deps, writes, audit, bookings } = setup();
  user.profile.isAdmin = true;
  deps.fetchStaffTimeOff = async () => [{}];
  assert.equal((await bookings.POST(create())).status, 400);
  assert.equal(writes.length, 0);
  deps.fetchStaffTimeOff = async () => [];
  const response = await bookings.POST(create());
  assert.equal(response.status, 200, await response.text());
  assert.equal(writes[0].customer_id, null);
  assert.equal(writes[0].customer_email, "");
  assert.equal(writes[0].staff_name, "Mia");
  assert.equal(audit[0].action, "bookings.create");
});
test("admin reassignments validate membership and time off even with force", async () => {
  const { user, deps, edits, writes } = setup();
  user.profile.isAdmin = true;
  const change = () =>
    edits.PATCH(
      request({ id, force: true, updates: { staffId: randomUUID() } }),
    );
  deps.resolveBookableStaff = async () => ({ ok: false });
  assert.equal((await change()).status, 400);
  deps.resolveBookableStaff = async () => ({ ok: true, name: "Mia" });
  deps.fetchStaffTimeOff = async () => [{}];
  assert.equal((await change()).status, 409);
  assert.deepEqual(writes, []);
});
test("receipt goes to the buyer once, itemises credit and shipping and excludes gift secrets", async () => {
  const { db, emails, receipt } = setup();
  let sent = false;
  db.sql = async (sql) => {
    if (sql.includes("returning p.email"))
      return sent
        ? []
        : [{ email: "buyer@example.test", business_name: "Salon" }];
    if (sql.includes("receiptSent")) sent = true;
    return [];
  };
  const order = {
    id,
    businessId,
    lines: [{ name: "Shampoo", quantity: 2, totalMinor: 2500 }],
    quote: {
      subtotalMinor: 2500,
      benefitMinor: 500,
      shippingMinor: 300,
      totalMinor: 2300,
      currency: "GBP",
    },
    issuedGiftCardCodes: ["secret-code"],
    paymentStatus: "pending",
  };
  await receipt.emailShopReceipt(order);
  assert.equal(emails.length, 0);
  order.paymentStatus = "paid";
  await receipt.emailShopReceipt(order);
  await receipt.emailShopReceipt(order);
  assert.equal(emails.length, 1);
  const { mail, key } = emails[0];
  assert.deepEqual(mail.to, ["buyer@example.test"]);
  assert.equal(key.idempotencyKey, "shop-receipt-" + id);
  assert.equal(mail.react.props.seller.name, "Salon");
  assert.deepEqual(
    mail.react.props.details.map((d) => d.value),
    ["25.00", "25.00", "−5.00", "3.00", "23.00"],
  );
  assert.ok(!JSON.stringify(mail).includes("secret-code"));
});
test("logo changes are validated and audited without storing image bytes in the audit entry", async () => {
  const { user, deps, writes, audit, diary } = setup();
  user.profile.isAdmin = true;
  Object.assign(deps, await import("../src/lib/businessImages.ts"));
  assert.equal((await diary.GET(request({}))).status, 200);
  assert.equal(
    (
      await diary.PATCH(
        request({ businessId, logo: "https://example.test/invalid" }),
      )
    ).status,
    400,
  );
  const logo =
    "data:image/jpeg;base64," +
    readFileSync(
      new URL("../public/emails/vogue_staff_invite.jpg", import.meta.url),
    ).toString("base64");
  assert.equal((await diary.PATCH(request({ businessId, logo }))).status, 200);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].logo, logo);
  assert.equal(audit[0].action, "businesses.logo");
  assert.ok(!JSON.stringify(audit).includes("base64"));
});
test("editing a client, cancelling, and deleting an unpaid appointment are audited", async () => {
  const { user, edits, writes, audit, db } = setup();
  user.profile.isAdmin = true;
  const calls = [];
  db.rpc = async (name, args) => {
    calls.push([name, args]);
    return {};
  };
  const edit = (updates) => edits.PATCH(request({ id, updates }));
  assert.equal(
    (
      await edit({
        customerName: "Alex Taylor",
        time: "11:00",
        dateStr: "2032-01-01",
        staffId,
      })
    ).status,
    200,
  );
  assert.equal(calls.length, 0);
  assert.equal(writes[0].customer_name, "Alex Taylor");
  assert.equal((await edit({ status: "cancelled" })).status, 200);
  assert.equal(calls[0][0], "set_booking_slot_status");
  assert.equal(calls[0][1].p_status, "cancelled");
  assert.equal((await edits.DELETE(request({ id }))).status, 400);
  assert.equal(
    (await edits.DELETE(request({ id, confirm: true }))).status,
    200,
  );
  assert.equal(writes.at(-1), "deleted");
  assert.deepEqual(
    audit.map((x) => x.action),
    ["bookings.patch", "bookings.patch", "bookings.delete"],
  );
});
test("moving an appointment uses a checked slot and the validated staff display name", async () => {
  const { user, edits, writes, db } = setup();
  user.profile.isAdmin = true;
  const calls = [];
  db.rpc = async (name, args) => {
    calls.push([name, args]);
    return {};
  };
  const response = await edits.PATCH(
    request({ id, updates: { time: "12:00", staffName: "Incorrect name" } }),
  );
  assert.equal(response.status, 200, await response.text());
  assert.equal(calls[0][0], "reschedule_booking");
  assert.equal(writes[0].staff_name, "Mia");
});
test("unrefunded paid bookings are protected from deletion", async () => {
  const { user, edits, writes, db } = setup();
  user.profile.isAdmin = true;
  const original = db.from;
  db.from = (table) => {
    const query = original(table);
    if (table === "booking_payments") query.limit = () => ({ data: [{ id }] });
    return query;
  };
  assert.equal(
    (await edits.DELETE(request({ id, confirm: true }))).status,
    409,
  );
  assert.equal(writes.length, 0);
});
test("workspace restricts access and scopes orders to the selected business", async () => {
  const { user, db, deps } = setup();
  const api = compile("app/api/admin/business-summary/route.ts", deps);
  const get = (section) =>
    api.GET(
      new Request(
        "https://example.test/?businessId=" +
          businessId +
          "&section=" +
          section,
      ),
    );
  assert.equal((await get("orders")).status, 403);
  user.profile.isAdmin = true;
  assert.equal((await get("unknown")).status, 400);
  db.sql = async (sql, params) => {
    assert.match(sql, /where business_id=\$1/);
    assert.equal(params[0], businessId);
    return [
      { id, quote: { totalMinor: 500, currency: "GBP", private: "hidden" } },
    ];
  };
  const res = await get("orders");
  assert.deepEqual((await res.json()).rows, [
    { id, total: 500, currency: "GBP" },
  ]);
});
test("key management checks admin, confirmation, stale account and audit redaction", async () => {
  const { user, deps, audit } = setup();
  let saved;
  Object.assign(deps, {
    OwnKeysError: class extends Error {},
    ownKeysStatus: async () => ({
      connected: true,
      accountId: "demo",
      last4: "1234",
    }),
    saveOwnKeys: async (input) => {
      saved = input;
      return { accountId: "demo", last4: "5678", mode: "test" };
    },
  });
  const api = compile("app/api/admin/business-keys/route.ts", deps);
  const body = {
    businessId,
    action: "save",
    confirm: true,
    accountId: "demo",
    last4: "1234",
    secretKey: "sample-never-log",
  };
  const send = (patch = {}) => api.POST(request({ ...body, ...patch }));
  assert.equal((await send()).status, 403);
  user.profile.isAdmin = true;
  assert.equal((await send({ confirm: false })).status, 400);
  assert.equal((await send({ accountId: "stale" })).status, 409);
  assert.equal(saved, undefined);
  const response = await send();
  assert.equal(response.status, 200);
  assert.equal(saved.actorId, user.uid);
  assert.equal(saved.businessId, businessId);
  assert.equal(audit.length, 1);
  assert.ok(
    !(JSON.stringify(audit) + (await response.text())).includes(body.secretKey),
  );
});
test("all 8 real language/page combinations validate and reject HTML, missing text and broken placeholders", () => {
  const { deps } = setup();
  Object.assign(deps, compile("lib/i18n/messages/marketing.ts", deps));
  const { pageFields, validCopy } = compile("lib/siteContent.ts", deps);
  for (const page of ["privacy", "terms", "cookiePolicy", "about"])
    for (const locale of ["en", "tr"]) {
      const fields = pageFields(page, locale);
      assert.ok(Object.keys(fields).length > 2);
      assert.equal(validCopy(fields, fields), true, page + " " + locale);
      for (const title of ["", "<script>test</script>", "{unknown}"])
        assert.equal(
          validCopy(fields, { ...fields, [page + ".title"]: title }),
          false,
        );
    }
  assert.equal(pageFields("login", "en"), null);
  assert.equal(pageFields("terms", "de"), null);
});
test("publish requires admin and confirmation, rejects stale revisions and serves translated changes", async () => {
  const { user, deps, db, audit } = setup();
  Object.assign(deps, compile("lib/i18n/messages/marketing.ts", deps), {
    getServerLocale: async () => "tr",
    makeT: (m, l) => (k) => m[l][k],
  });
  Object.assign(deps, compile("lib/siteContent.ts", deps));
  const api = compile("app/api/admin/content/route.ts", deps);
  const fields = {
    ...deps.pageFields("terms", "tr"),
    "terms.title": "Yeni metin",
  };
  const send = (patch = {}) =>
    api.POST(
      request({
        page: "terms",
        locale: "tr",
        version: 0,
        fields,
        confirm: true,
        ...patch,
      }),
    );
  assert.equal((await send()).status, 403);
  user.profile.isAdmin = true;
  assert.equal((await send({ confirm: false })).status, 400);
  assert.equal((await send()).status, 409);
  db.sql = async (sql, p) => {
    assert.equal(p[1], "tr");
    return sql.startsWith("insert")
      ? [{ version: 1 }]
      : [{ version: 1, content: fields, published_at: "2026-12-15" }];
  };
  assert.equal((await send()).status, 200);
  assert.equal(
    (await deps.publishedPage("terms")).t("terms.title"),
    "Yeni metin",
  );
  assert.equal(audit.length, 1);
});
test("support access protects admins, requires reason, scopes read-only appointments and logs changes", async () => {
  const { user, deps, db, audit } = setup();
  const api = compile("app/api/admin/support/route.ts", deps);
  const get = () =>
    api.GET(
      new Request(
        "https://example.test/?businessId=" + businessId + "&section=owner",
      ),
    );
  const change = (patch = {}) =>
    api.POST(
      request({
        businessId,
        action: "suspend",
        reason: "support test",
        confirm: true,
        ...patch,
      }),
    );
  assert.equal((await get()).status, 403);
  assert.equal((await change()).status, 403);
  user.profile.isAdmin = true;
  assert.equal((await change({ businessId: user.uid })).status, 400);
  assert.equal((await change({ reason: "" })).status, 400);
  assert.equal((await change({ confirm: false })).status, 400);
  assert.equal((await change()).status, 409);
  const calls = [];
  db.sql = async (sql, p) => {
    calls.push([sql, p]);
    return [{ id: businessId }];
  };
  assert.equal((await get()).status, 200);
  assert.match(calls[0][0], /^select date_str/);
  assert.equal(calls[0][1][0], businessId);
  assert.equal((await change()).status, 200);
  assert.equal((await change({ action: "restore" })).status, 200);
  assert.match(calls[1][0], /is_admin is not true/);
  assert.equal(calls[2][1][1], false);
  assert.equal(audit.length, 3);
});
test("email retry requires a failure, rejects missing bookings, respects contact gating and clears accepted sends", async () => {
  const { user, deps, db, audit } = setup();
  user.profile.isAdmin = true;
  const api = compile("app/api/admin/support/route.ts", deps);
  const retry = () =>
    api.POST(
      request({
        businessId,
        action: "retry",
        sourceId: id,
        kind: "confirmation",
        confirm: true,
      }),
    );
  assert.equal((await retry()).status, 409);
  let present = false,
    allowed = false,
    sends = 0,
    removed = 0;
  db.sql = async (sql, p) => {
    assert.equal(p[0], businessId);
    if (sql.startsWith("update")) return [{ attempts: 1 }];
    if (sql.startsWith("delete")) removed++;
    return present ? [{ id }] : [];
  };
  Object.assign(deps, {
    newBookingEmailPayload: (b) => b,
    mayMessageBookingContact: () => allowed,
    sendBookingConfirmationEmail: async () => {
      sends++;
      return { sent: true };
    },
  });
  assert.equal((await retry()).status, 422);
  present = true;
  assert.equal((await retry()).status, 422);
  assert.equal(sends, 0);
  allowed = true;
  assert.equal((await retry()).status, 200);
  assert.equal(sends, 1);
  assert.equal(removed, 1);
  assert.equal(audit.length, 3);
});
test("complimentary upgrades protect linked accounts and never change billing fields", async () => {
  const { deps, user, db, audit } = setup();
  Object.assign(deps, compile("lib/plans.ts", deps));
  Object.assign(deps, compile("lib/adminPlanAssign.ts", deps), {
    entitledPlan: (r) => r.plan_id,
  });
  const route = compile("app/api/admin/plan/route.ts", deps);
  const patch = (p = {}) =>
    route.PATCH(
      request({
        businessId,
        planId: "small",
        planInterval: "monthly",
        expectedPlan: "free",
        complimentary: true,
        ...p,
      }),
    );
  const current = {
    plan_id: "free",
    stripe_subscription_id: "demo",
    status: "past_due",
  };
  let written = null,
    guard = false;
  db.from = (table) => ({
    select() {
      return this;
    },
    eq() {
      return this;
    },
    is(k, v) {
      guard = k === "stripe_subscription_id" && v === null;
      return this;
    },
    maybeSingle() {
      return { data: current };
    },
    update(row) {
      written = row;
      return this;
    },
    single() {
      return { data: written };
    },
    insert(row) {
      audit.push(row);
      return {};
    },
  });
  assert.equal((await patch()).status, 403);
  user.profile.isAdmin = true;
  assert.equal((await patch()).status, 409);
  current.stripe_subscription_id = null;
  assert.equal((await patch({ force: true })).status, 409);
  assert.equal((await patch({ expectedPlan: "small" })).status, 409);
  assert.equal((await patch({ planId: "free" })).status, 409);
  assert.equal((await patch({ planExpiresAt: "2020-01-01" })).status, 400);
  assert.equal(written, null);
  assert.equal((await patch()).status, 200);
  assert.ok(guard);
  assert.equal(written.plan_id, "small");
  assert.equal(written.plan_expires_at, null);
  assert.equal(
    Object.keys(written).some((k) => k.startsWith("stripe_")),
    false,
  );
  assert.equal(audit[0].detail.complimentary, true);
  current.plan_id = "small";
  assert.equal(
    (
      await patch({
        planId: "big",
        expectedPlan: "small",
        planExpiresAt: "2099-01-01T23:59:59.999Z",
      })
    ).status,
    200,
  );
  assert.equal(written.plan_id, "big");
  assert.ok(written.plan_expires_at);
});
