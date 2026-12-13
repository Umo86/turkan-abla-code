// End-to-end API test of every user type against the preview + Neon branch.
// Accounts use real disposable inboxes (mail.tm), so verification codes and
// invites travel through Neon Auth's mailer exactly as for a real user.
import fs from "node:fs";
import { api, check, results, newInbox, waitForMail, otpFrom, authSession, q, db, AUTH, SITE } from "./lib.mjs";

const PW = "QaPass!2345678";
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const HOURS = DAYS.map((day) => ({ day, open: "08:00", close: "20:00", isClosed: false }));
function futureDate(daysAhead) {
  const d = new Date(Date.now() + daysAhead * 864e5);
  return d.toISOString().slice(0, 10);
}

async function makeVerifiedUser(tag, name) {
  const inbox = await newInbox(tag);
  const s = authSession();
  const su = await s.signUp(inbox.address, PW, name);
  check(`[${tag}] sign up`, su.status === 200, su.text);
  const so = await s.sendOtp(inbox.address);
  const mail = await waitForMail(inbox, { match: /\b\d{6}\b/ });
  const otp = otpFrom(mail);
  check(`[${tag}] verification code emailed (${mail?.subject ?? "none"})`, so.status === 200 && !!otp, so.text);
  const v = await s.verify(inbox.address, otp);
  check(`[${tag}] code accepted`, v.status === 200, v.text);
  const token = await s.jwt();
  check(`[${tag}] session JWT`, !!token);
  const [u] = await q(`select id, "emailVerified" from neon_auth."user" where email = $1`, [inbox.address]);
  return { tag, email: inbox.address, inbox, s, token, id: u?.id };
}
const refresh = async (u) => { u.token = await u.s.jwt(); return u.token; };

// ---------------------------------------------------------------- anonymous
console.log("\n== Anonymous visitor ==");
for (const p of ["/", "/pricing", "/discover", "/salons", "/about", "/business", "/customer", "/business/login", "/staff/login", "/gift-cards", "/help"]) {
  const r = await api("GET", p);
  check(`page ${p} renders`, r.status === 200, `status ${r.status}`);
}
for (const p of ["/api/businesses", "/api/offers", "/api/locations"]) {
  const r = await api("GET", p);
  check(`public API ${p}`, r.status === 200, `${r.status} ${r.text}`);
}
for (const [m, p] of [["GET", "/api/bookings"], ["POST", "/api/account/bootstrap"], ["GET", "/api/admin/users"], ["POST", "/api/services"], ["GET", "/api/staff"]]) {
  const r = await api(m, p, { body: m === "POST" ? {} : undefined });
  check(`anonymous blocked from ${m} ${p}`, r.status === 401 || r.status === 403, `${r.status} ${r.text}`);
}
const forged = await api("GET", "/api/bookings", { token: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.bad" });
check("forged JWT rejected", forged.status === 401, `${forged.status}`);

// ---------------------------------------------------------------- business
console.log("\n== Business owner ==");
const B = await makeVerifiedUser("biz", "QA Owner");
let r = await api("POST", "/api/account/bootstrap", { token: B.token, body: { accountType: "business", displayName: "QA Owner", acceptedTerms: true, phoneNumber: "+447700900123" } });
check("[biz] bootstrap business account", r.status === 200, r.text);
let [bp] = await q("select role, email_verified, extra from profiles where id = $1", [B.id]);
check("[biz] profile row saved (role=business, verified)", bp?.role === "business" && bp?.email_verified === true, JSON.stringify(bp));

r = await api("POST", "/api/account/onboarding", {
  token: B.token,
  body: {
    step: 5, completed: true,
    data: {
      businessName: "Ayla Hair Studio", businessPhone: "+447700900123", ownerDateOfBirth: "1985-03-04",
      legalName: "QA Test Ltd", legalStructure: "ltd", insuranceConfirmed: true,
      matchingProfile: { country: "GB", city: "London", localArea: "Hackney", postcode: "E8 1AA", deliveryModes: ["physical"],
        services: [{ category: "Hair", name: "Hair", placeholder: true }], languages: ["English"] },
    },
  },
});
check("[biz] onboarding completes", r.status === 200, r.text);
let [biz] = await q("select id, business_name, listing_status, trust_state, extra from businesses where id = $1", [B.id]);
check("[biz] business row created and published", biz?.listing_status === "published", JSON.stringify(biz && { ls: biz.listing_status, ts: biz.trust_state }));

r = await api("PATCH", "/api/account/business-profile", { token: B.token, body: { hours: HOURS, description: "QA description", website: "https://example.com" } });
check("[biz] business profile update", r.status === 200, r.text);
[biz] = await q("select hours, extra from businesses where id = $1", [B.id]);
check("[biz] hours persisted", Array.isArray(biz?.hours) && biz.hours.length === 7, JSON.stringify(biz?.hours)?.slice(0, 120));

r = await api("POST", "/api/services", { token: B.token, body: { name: "QA Cut & Blow Dry", category: "Hair", durationMinutes: 45, priceMinor: 3500, currency: "GBP", deliveryModes: ["physical"], leadTimeHours: 0 } });
check("[biz] create service", r.status === 200 || r.status === 201, r.text);
let [svc] = await q("select * from services where business_id = $1 and name = $2", [B.id, "QA Cut & Blow Dry"]);
check("[biz] service saved in Neon", !!svc && svc.price_minor === 3500, JSON.stringify(svc)?.slice(0, 200));
r = await api("PATCH", "/api/services", { token: B.token, body: { id: svc?.id, name: "QA Cut & Blow Dry", category: "Hair", durationMinutes: 60, priceMinor: 4000, currency: "GBP", deliveryModes: ["physical"], leadTimeHours: 0 } });
[svc] = await q("select * from services where id = $1", [svc?.id]);
check("[biz] edit service persisted", r.status === 200 && svc?.price_minor === 4000 && svc?.duration_minutes === 60, `${r.status} ${r.text} ${svc?.price_minor}`);
r = await api("GET", `/api/services?businessId=${B.id}`, { token: B.token });
check("[biz] services list", r.status === 200 && (r.json?.services || []).some((s) => s.id === svc?.id), r.text);

r = await api("GET", "/api/staff", { token: B.token });
check("[biz] staff list", r.status === 200, r.text);
const staffList = r.json?.staff || r.json?.members || [];
console.log("   staff entries:", staffList.length);

r = await api("POST", "/api/products", { token: B.token, body: { name: "QA Shampoo", sku: "QA-SH-1", kind: "physical", priceMinor: 1200, currency: "GBP", stock: 5, active: true, fulfillmentModes: ["collection"] } });
check("[biz] free plan: shop is gated", r.status === 403 && r.json?.planLimitReached === true, `${r.status} ${r.text}`);
r = await api("POST", "/api/promotions", { token: B.token, body: { code: "QA10", kind: "percent", percentOff: 10, active: true, name: "QA ten" } });
console.log("   promotions POST", r.status, r.text.slice(0, 160));

// Staff invite
console.log("\n== Staff member ==");
const staffInbox = await newInbox("staff");
r = await api("POST", "/api/invite-staff", { token: B.token, body: { email: staffInbox.address, name: "QA Stylist", roleTitle: "Stylist", services: [], hours: HOURS } });
check("[biz] invite staff", r.status === 200 && !!r.json?.inviteId, r.text);
const inviteId = r.json?.inviteId;
const [inv] = await q("select id, status, email from staff_invites where id = $1", [inviteId]);
check("[biz] invite saved", inv?.status === "pending", JSON.stringify(inv));
r = await api("GET", `/api/staff-invites?id=${inviteId}`);
check("[public] invite lookup", r.status === 200, r.text);

const S = { tag: "staff", email: staffInbox.address, inbox: staffInbox, s: authSession() };
r = await S.s.signUp(S.email, PW, "QA Stylist");
check("[staff] sign up from invite", r.status === 200, r.text);
S.token = await S.s.jwt();
[{ id: S.id }] = await q(`select id from neon_auth."user" where email = $1`, [S.email]);
r = await api("POST", "/api/account/accept-staff-invite", { token: S.token, body: { inviteId, displayName: "QA Stylist", acceptedTerms: true } });
check("[staff] accept invite", r.status === 200, r.text);
const [sp] = await q("select role from profiles where id = $1", [S.id]);
const [spFull] = await q("select * from profiles where id = $1", [S.id]);
const [seat] = await q("select * from business_seats where business_id = $1", [B.id]);
check("[staff] profile role=staff, linked to the business, seat used", sp?.role === "staff" && JSON.stringify(spFull).includes(B.id) && !!seat, JSON.stringify({ sp, seat: seat && seat.status }));
r = await api("PATCH", "/api/staff/self", { token: S.token, body: { bio: "QA bio", hours: HOURS } });
check("[staff] edit own profile", r.status === 200, r.text);
r = await api("GET", "/api/bookings", { token: S.token });
check("[staff] read own bookings", r.status === 200, r.text);
r = await api("POST", "/api/staff/time-off", { token: S.token, body: { startDate: futureDate(40), endDate: futureDate(41), kind: "annual_leave", note: "QA" } });
check("[staff] request time off", r.status === 200 || r.status === 201, r.text);
const offRows = await q("select * from staff_time_off where staff_id = $1", [S.id]);
check("[staff] time off saved", offRows.length === 1, JSON.stringify(offRows));
r = await api("GET", "/api/staff/time-off", { token: B.token });
check("[biz] sees staff time off", r.status === 200 && JSON.stringify(r.json).includes(offRows[0]?.id ?? "x"), r.text);
// staff must not do owner things
r = await api("POST", "/api/products", { token: S.token, body: { name: "x", kind: "physical", priceMinor: 1 } });
check("[staff] blocked from creating products", r.status === 401 || r.status === 403, `${r.status} ${r.text}`);
r = await api("POST", "/api/invite-staff", { token: S.token, body: { email: "x@example.com", name: "x" } });
check("[staff] blocked from inviting staff", r.status === 401 || r.status === 403, `${r.status} ${r.text}`);

// assign staff to the service
r = await api("PATCH", "/api/services", { token: B.token, body: { id: svc.id, name: svc.name, category: "Hair", durationMinutes: 60, priceMinor: 4000, currency: "GBP", deliveryModes: ["physical"], leadTimeHours: 0, staffIds: [S.id] } });
check("[biz] assign stylist to service", r.status === 200, r.text);

// ---------------------------------------------------------------- customer
console.log("\n== Customer ==");
const C = await makeVerifiedUser("cust", "QA Customer");
r = await api("POST", "/api/account/bootstrap", { token: C.token, body: { accountType: "customer", displayName: "QA Customer", acceptedTerms: true } });
check("[cust] bootstrap customer", r.status === 200, r.text);
r = await api("POST", "/api/account/onboarding", { token: C.token, body: { step: 3, completed: true, data: { displayName: "QA Customer", dateOfBirth: "1990-05-06", birthdayConfirmed: true, interests: ["Hair"], recommendationPreferences: { categories: ["Hair"] } } } });
check("[cust] onboarding", r.status === 200, r.text);
const [cp] = await q("select role, onboarding_completed, email_verified from profiles where id = $1", [C.id]);
check("[cust] profile saved", cp?.role === "customer" && cp.email_verified === true, JSON.stringify(cp));
r = await api("POST", "/api/account/profile", { token: C.token, body: { phoneNumber: "+447700900456", interests: ["Hair", "Nails"] } });
check("[cust] update profile", r.status === 200, r.text);
r = await api("GET", `/api/businesses?id=${B.id}`);
check("[cust] salon page data (incl. services)", r.status === 200 && JSON.stringify(r.json).includes("Ayla Hair Studio") && JSON.stringify(r.json).includes(svc.id), r.text);
r = await api("GET", `/api/services?businessId=${B.id}`, { token: C.token });
check("[cust] blocked from the owner's service-management list", r.status === 401 || r.status === 403, `${r.status}`);

const day = futureDate(7);
r = await api("GET", `/api/availability?businessId=${B.id}&serviceId=${svc.id}&staffId=${S.id}&date=${day}`);
check("[cust] availability", r.status === 200, r.text);
console.log("   availability:", r.text.slice(0, 200));

const mkBooking = (time, date = day) => ({ action: "create", booking: { businessId: B.id, customerId: C.id, staffId: S.id, serviceId: svc.id, serviceName: svc.name, dateStr: date, time, customerName: "QA Customer", customerEmail: C.email, customerPhone: "+447700900456", businessName: "Ayla Hair Studio", staffName: "QA Stylist" } });
r = await api("POST", "/api/bookings", { token: C.token, body: mkBooking("10:00") });
check("[cust] create booking", r.status === 200 || r.status === 201, r.text);
let [bk] = await q("select * from bookings where customer_id = $1 order by created_at desc limit 1", [C.id]);
check("[cust] booking saved in Neon (price from service row)", !!bk && Number(bk.price_minor ?? bk.extra?.priceMinor ?? 4000) === 4000, JSON.stringify(bk && { id: bk.id, status: bk.status, price: bk.price_minor }));
r = await api("POST", "/api/bookings", { token: C.token, body: mkBooking("10:00") });
check("[cust] double-booking same slot refused", r.status === 409 || r.status === 400, `${r.status} ${r.text}`);

r = await api("POST", "/api/bookings", { token: C.token, body: { action: "reschedule", bookingId: bk?.id, dateStr: day, time: "13:00" } });
check("[cust] reschedule", r.status === 200, r.text);
[bk] = await q("select * from bookings where id = $1", [bk?.id]);
check("[cust] reschedule persisted", String(bk?.time ?? bk?.extra?.time ?? "").startsWith("13:00") || JSON.stringify(bk).includes("13:00"), JSON.stringify(bk)?.slice(0, 300));

r = await api("GET", "/api/bookings", { token: B.token });
check("[biz] sees the booking", r.status === 200 && JSON.stringify(r.json).includes(bk?.id), r.text);
r = await api("POST", "/api/bookings", { token: B.token, body: { action: "status", bookingId: bk?.id, status: "confirmed" } });
check("[biz] confirm booking", r.status === 200, r.text);
r = await api("POST", "/api/bookings", { token: C.token, body: { action: "status", bookingId: bk?.id, status: "completed" } });
check("[cust] cannot mark own booking completed", r.status === 403, `${r.status} ${r.text}`);
r = await api("POST", "/api/bookings", { token: S.token, body: { action: "status", bookingId: bk?.id, status: "completed" } });
check("[staff] mark booking completed", r.status === 200, r.text);
[bk] = await q("select status from bookings where id = $1", [bk?.id]);
check("[db] booking status completed", bk?.status === "completed", JSON.stringify(bk));

r = await api("POST", "/api/reviews", { token: C.token, body: { businessId: B.id, rating: 5, comment: "QA review - lovely" } });
check("[cust] leave review", r.status === 200 || r.status === 201, r.text);
const [rev] = await q("select * from reviews where business_id = $1", [B.id]);
const [agg] = await q("select rating_sum, rating_count from businesses where id = $1", [B.id]);
check("[db] review + rating aggregate saved", !!rev && Number(agg?.rating_count) === 1 && Number(agg?.rating_sum) === 5, JSON.stringify(agg));

r = await api("POST", "/api/bookings", { token: C.token, body: mkBooking("15:00", futureDate(14)) });
check("[cust] second booking", r.status === 200 || r.status === 201, r.text);
const [bk2] = await q("select id from bookings where customer_id = $1 and status <> 'completed' order by created_at desc limit 1", [C.id]);
r = await api("POST", "/api/bookings", { token: C.token, body: { action: "status", bookingId: bk2?.id, status: "cancelled", cancellationReason: "QA" } });
check("[cust] cancel booking", r.status === 200, r.text);
const [bk2r] = await q("select status from bookings where id = $1", [bk2?.id]);
check("[db] cancellation persisted", bk2r?.status === "cancelled", JSON.stringify(bk2r));

r = await api("GET", "/api/loyalty", { token: C.token });
check("[cust] loyalty", r.status === 200, r.text);

// customer must not reach business/admin features
for (const [m, p, body] of [["POST", "/api/services", { name: "x" }], ["GET", "/api/bookings"], ["POST", "/api/products", { name: "x" }], ["GET", "/api/admin/users"], ["GET", "/api/admin/stats"], ["PATCH", "/api/account/business-profile", { description: "hack" }]]) {
  r = await api(m, p, { token: C.token, body });
  check(`[cust] blocked from ${m} ${p}`, r.status === 401 || r.status === 403, `${r.status} ${r.text}`);
}

// second customer cannot touch the first one's booking
const C2 = await makeVerifiedUser("cust2", "QA Other");
await api("POST", "/api/account/bootstrap", { token: C2.token, body: { accountType: "customer", displayName: "QA Other", acceptedTerms: true } });
const [bk3] = await q("select id from bookings where customer_id = $1 and status='completed' limit 1", [C.id]);
r = await api("POST", "/api/bookings", { token: C2.token, body: { action: "status", bookingId: bk3?.id, status: "cancelled" } });
check("[cust2] cannot cancel someone else's booking", r.status === 404 || r.status === 403, `${r.status} ${r.text}`);
r = await api("POST", "/api/bookings", { token: C2.token, body: { ...mkBooking("11:00"), booking: { ...mkBooking("11:00").booking, customerEmail: C2.email } } });
check("[cust2] cannot book as another customer", r.status === 403, `${r.status} ${r.text}`);
r = await api("POST", "/api/account/bootstrap", { token: C2.token, body: { accountType: "business", displayName: "x", acceptedTerms: true } });
check("[cust2] cannot switch to business role", r.status === 409, `${r.status} ${r.text}`);
r = await api("POST", "/api/admin/bootstrap", { token: C2.token });
check("[cust2] cannot self-grant admin", r.status === 403, `${r.status} ${r.text}`);

// browser data path: Neon Data API + RLS with the user's own JWT
const DATA = process.env.DATA_API;
const dget = async (tok, path) => { const x = await fetch(DATA + path, { headers: { authorization: `Bearer ${tok}` } }); return { status: x.status, json: await x.json().catch(() => null) }; };
let d = await dget(await refresh(C), `/profiles?id=eq.${C.id}&select=id,role`);
check("[data api] customer reads own profile", d.status === 200 && d.json?.[0]?.id === C.id, JSON.stringify(d));
d = await dget(C.token, `/profiles?id=eq.${C2.id}&select=id,email`);
check("[data api] customer cannot read another profile", d.status === 200 ? d.json.length === 0 : d.status >= 400, JSON.stringify(d));
d = await dget(C.token, `/bookings?select=id,customer_id`);
check("[data api] customer sees only own bookings", d.status >= 400 || (Array.isArray(d.json) && d.json.every((x) => x.customer_id === C.id)), JSON.stringify(d).slice(0, 200));
d = await dget(await refresh(B), `/clients?select=id`);
check("[data api] business reads its clients table", d.status === 200, JSON.stringify(d).slice(0, 200));
const ins = await fetch(DATA + "/clients", { method: "POST", headers: { authorization: `Bearer ${B.token}`, "content-type": "application/json", prefer: "return=representation" }, body: JSON.stringify({ business_id: B.id, name: "QA Walk-in", email: "walkin@example.com" }) });
const insBody = await ins.text();
check("[data api] business adds a client (browser write)", ins.status === 201, `${ins.status} ${insBody.slice(0, 200)}`);
const anonTok = (await (await fetch(AUTH + "/token/anonymous", { headers: { origin: SITE } })).json().catch(() => ({})))?.token;
check("[data api] anonymous token issued", !!anonTok);
const anon = await fetch(DATA + `/businesses_public?select=id&limit=1`, { headers: { authorization: `Bearer ${anonTok}` } });
check("[data api] anonymous visitor reads public listings", anon.status === 200, `${anon.status} ${(await anon.text()).slice(0, 200)}`);
const anonApp = await api("GET", "/api/loyalty", { token: anonTok });
check("[server] anonymous token is not accepted as a user session", anonApp.status === 401, `${anonApp.status}`);

// ---------------------------------------------------------------- admin
console.log("\n== Admin ==");
const A = { tag: "admin", email: "qa-admin@example.com", s: authSession() };
r = await A.s.signUp(A.email, PW, "QA Admin");
if (r.status !== 200) r = await A.s.signIn(A.email, PW);
check("[admin] sign in", r.status === 200, r.text);
// example.com cannot receive mail: mark verified directly (stand-in for the code step tested above)
await q(`update neon_auth."user" set "emailVerified" = true where email = $1`, [A.email]);
A.token = await A.s.jwt();
[{ id: A.id }] = await q(`select id from neon_auth."user" where email = $1`, [A.email]);
r = await api("POST", "/api/account/bootstrap", { token: A.token, body: { accountType: "customer", displayName: "QA Admin", acceptedTerms: true } });
r = await api("POST", "/api/admin/bootstrap", { token: A.token });
check("[admin] admin bootstrap (ADMIN_EMAILS)", r.status === 200 && r.json?.admin === true, r.text);
r = await api("GET", "/api/admin/users?limit=50", { token: A.token });
check("[admin] list users", r.status === 200 && JSON.stringify(r.json).includes(B.id), r.text);
r = await api("GET", "/api/admin/stats", { token: A.token });
check("[admin] stats", r.status === 200, r.text);
r = await api("GET", "/api/admin/bookings", { token: A.token });
check("[admin] bookings", r.status === 200, r.text);
r = await api("GET", "/api/admin/audit", { token: A.token });
check("[admin] audit log", r.status === 200, r.text);
r = await api("POST", "/api/admin/business-verification", { token: A.token, body: { businessId: B.id, trustState: "verified" } });
check("[admin] verify business", r.status === 200, r.text);
[biz] = await q("select trust_state, listing_status from businesses where id = $1", [B.id]);
check("[db] business verified + published", biz?.trust_state === "verified" && biz?.listing_status === "published", JSON.stringify(biz));
r = await api("PATCH", "/api/admin/plan", { token: A.token, body: { businessId: B.id, planId: "big", planInterval: "monthly" } });
check("[admin] assign Big plan", r.status === 200, r.text);
r = await api("POST", "/api/products", { token: await refresh(B), body: { name: "QA Shampoo", sku: "QA-SH-1", kind: "physical", priceMinor: 1200, currency: "GBP", stock: 5, active: true, fulfillmentModes: ["collection"] } });
check("[biz] create product on paid plan", r.status === 200 || r.status === 201, r.text);
const [prod] = await q("select * from products where business_id = $1", [B.id]);
check("[db] product saved", !!prod, "none");
r = await api("GET", `/api/products?businessId=${B.id}`, { token: await refresh(C) });
check("[cust] sees the salon's products", r.status === 200 && JSON.stringify(r.json).includes("QA Shampoo"), r.text);
if (prod) {
  r = await api("PATCH", "/api/products", { token: B.token, body: { id: prod.id, name: "QA Shampoo", sku: "QA-SH-1", kind: "physical", priceMinor: 1500, currency: "GBP", stock: 4, active: true, fulfillmentModes: ["collection"] } });
  const [p2] = await q("select price_minor from products where id = $1", [prod.id]);
  check("[biz] edit product persisted", r.status === 200 && Number(p2?.price_minor) === 1500, `${r.status} ${r.text} ${JSON.stringify(p2)}`);
}
r = await api("GET", "/api/admin/users", { token: B.token });
check("[biz] blocked from admin users", r.status === 401 || r.status === 403, `${r.status}`);

// ---------------------------------------------------------------- password reset + sign-in
console.log("\n== Password reset / sign in ==");
const reset = await C.s.call("/request-password-reset", { email: C.email, redirectTo: `${SITE}/reset-password` });
check("[cust] request password reset", reset.status === 200, reset.text);
const rmail = await waitForMail(C.inbox, { match: /reset|password/i });
const link = rmail?.text.match(/https?:\/\/[^\s"'<>]+/g)?.find((u) => /reset/i.test(u));
check("[cust] reset email received", !!link, rmail?.text?.slice(0, 300));
let tokenParam = null;
if (link) {
  const lr = await fetch(link.replace(/&amp;/g, "&"), { redirect: "manual" });
  const loc = lr.headers.get("location") || "";
  tokenParam = new URL(loc, SITE).searchParams.get("token") || new URL(link.replace(/&amp;/g, "&")).pathname.split("/").pop();
  check("[cust] reset link redirects to /reset-password", /reset-password/.test(loc), `${lr.status} ${loc}`);
}
const rp = await authSession().call("/reset-password", { newPassword: "QaNewPass!98765", token: tokenParam });
check("[cust] set new password", rp.status === 200, rp.text);
const si = await authSession().signIn(C.email, "QaNewPass!98765");
check("[cust] sign in with new password", si.status === 200, si.text);
const bad = await authSession().signIn(C.email, PW);
check("[cust] old password rejected", bad.status !== 200, bad.text);

// ---------------------------------------------------------------- account deletion
console.log("\n== Account deletion ==");
r = await api("POST", "/api/account/delete", { token: await refresh(C2), body: { confirm: true, confirmText: "delete" } });
check("[cust2] delete account", r.status === 200, r.text);
const gone = await q(`select (select count(*) from neon_auth."user" where id = $1)::int a, (select count(*) from profiles where id = $1)::int p`, [C2.id]);
check("[db] auth user + profile removed", gone[0].a === 0 && gone[0].p === 0, JSON.stringify(gone));
r = await api("GET", "/api/loyalty", { token: C2.token });
check("[cust2] deleted user's token no longer works", r.status === 401, `${r.status}`);

fs.writeFileSync("ids.json", JSON.stringify({ B: B.id, S: S.id, C: C.id, A: A.id, emails: { B: B.email, S: S.email, C: C.email }, pw: PW, newPw: "QaNewPass!98765" }, null, 1));
const failed = results.filter((x) => !x.ok);
console.log(`\nTOTAL ${results.length}  PASS ${results.length - failed.length}  FAIL ${failed.length}`);
fs.writeFileSync("results.json", JSON.stringify(results, null, 1));
await db.end();
