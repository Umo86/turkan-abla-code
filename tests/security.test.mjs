import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const authTrigger = await readFile(new URL("../supabase/migrations/0002_auth_profile_trigger.sql", import.meta.url), "utf8");
const emailOnlyTrigger = await readFile(new URL("../supabase/migrations/0014_email_only_verification.sql", import.meta.url), "utf8");
const customerPage = await readFile(new URL("../src/app/customer/page.tsx", import.meta.url), "utf8");
const customerOnboarding = await readFile(new URL("../src/app/customer/onboarding/page.tsx", import.meta.url), "utf8");
const businessApi = await readFile(new URL("../src/app/api/businesses/route.ts", import.meta.url), "utf8");
const serverAuth = await readFile(new URL("../src/lib/serverAuth.ts", import.meta.url), "utf8");
const adminLockdown = await readFile(new URL("../supabase/migrations/0023_admin_column_lockdown.sql", import.meta.url), "utf8");
const profileMapping = await readFile(new URL("../src/lib/profileMapping.ts", import.meta.url), "utf8");
const adminApi = await readFile(new URL("../src/lib/adminApi.ts", import.meta.url), "utf8");
const adminBootstrap = await readFile(new URL("../src/app/api/admin/bootstrap/route.ts", import.meta.url), "utf8");
const vendorLockdown = await readFile(new URL("../supabase/migrations/0024_vendor_table_write_lockdown.sql", import.meta.url), "utf8");
const paymentsServer = await readFile(new URL("../src/lib/paymentsServer.ts", import.meta.url), "utf8");
const rateLimitRpc = await readFile(new URL("../supabase/migrations/0025_atomic_rate_limit.sql", import.meta.url), "utf8");
const voucherRpc = await readFile(new URL("../supabase/migrations/0026_atomic_voucher_redeem.sql", import.meta.url), "utf8");
const vouchersLib = await readFile(new URL("../src/lib/vouchers.ts", import.meta.url), "utf8");
const nextConfig = await readFile(new URL("../next.config.ts", import.meta.url), "utf8");
const reviewsLockdown = await readFile(new URL("../supabase/migrations/0027_reviews_write_lockdown.sql", import.meta.url), "utf8");
const nurtureRoute = await readFile(new URL("../src/app/api/cron/nurture/route.ts", import.meta.url), "utf8");

test("signup metadata cannot self-assign a privileged role", () => {
  // The auth trigger clamps client-supplied role metadata to customer/business
  // - 'staff' (granted via invites) and 'admin' must be unreachable from signUp.
  assert.match(authTrigger, /when 'business' then 'business'/);
  assert.match(authTrigger, /else 'customer'/);
  assert.doesNotMatch(authTrigger, /when 'staff' then 'staff'/);
  assert.doesNotMatch(authTrigger, /when 'admin' then 'admin'/);
});

test("profile creation is gated on a real email confirmation, and only that", () => {
  // Email-only app (0014): the triggers must key off auth.users.email_confirmed_at
  // - the only trustworthy signal - and must NOT require phone_confirmed_at
  // (no SMS is ever sent, so that gate would block every signup) nor consult
  // raw_user_meta_data for a verification decision.
  assert.match(emailOnlyTrigger, /if new\.email_confirmed_at is not null then/);
  assert.doesNotMatch(emailOnlyTrigger, /email_confirmed_at is not null and new\.phone_confirmed_at is not null/);
  assert.doesNotMatch(emailOnlyTrigger, /raw_user_meta_data->>'(email|phone)_verified'/);
  // The role clamp survives the rewrite: both triggers route the claimed role
  // through claimed_signup_role.
  const clampUses = emailOnlyTrigger.match(/claimed_signup_role\(new\.raw_user_meta_data\)/g) || [];
  assert.ok(clampUses.length >= 2, "both trigger functions must clamp the signup role");
});

test("customer auth rejects external redirects and keeps secure low-friction registration", () => {
  assert.match(customerPage, /safeInternalRedirect/);
  assert.match(customerPage, /registerCustomerWithSupabase/);
  // Login is passwordless (6-digit email code): the page must use the shared
  // code-login hook and contain no password sign-in at all.
  assert.match(customerPage, /useEmailCodeLogin/);
  assert.doesNotMatch(customerPage, /signInWithPassword|signInWithSupabase/);
  assert.match(customerPage, /acceptedTerms/);
});

test("customer onboarding never signs in with a phone credential", () => {
  assert.doesNotMatch(customerOnboarding, /signInWithPhoneNumber|NEXT_PUBLIC_SKIP_VERIFICATION/);
  assert.doesNotMatch(customerOnboarding, /birthday:\s*birthday/);
});

test("public business API only returns published listings", () => {
  // Supabase port: the row-shaped sibling of isPublishedBusinessRecord gates
  // both the detail lookup and the listing filter.
  assert.match(businessApi, /isPublishedBusinessRow/);
  assert.match(businessApi, /\.filter\(\(row\) => isPublishedBusinessRow\(row\)\)/);
  assert.match(businessApi, /!isPublishedBusinessRow\(row\)/);
});

test("critical routes have a durable abuse-control primitive", () => {
  assert.match(serverAuth, /enforceDurableRateLimit/);
  assert.match(serverAuth, /rate_limits/);
});

test("admin status lives in a client-unwritable column, not the self-writable extra blob", () => {
  // A1 (CRITICAL privilege-escalation): the fix moves the admin flag to a
  // dedicated is_admin column. The migration must add it, backfill real admins,
  // scrub the old keys out of extra, and forbid the browser role from writing it.
  assert.match(adminLockdown, /add column if not exists is_admin boolean not null default false/);
  assert.match(adminLockdown, /set is_admin = true/); // backfill
  assert.match(adminLockdown, /extra - 'isAdmin' - 'admin' - 'role'/); // scrub
  assert.match(adminLockdown, /revoke update \(is_admin\) on public\.profiles from authenticated/);
});

test("rowToProfile never lets the client-writable extra blob shadow security fields", () => {
  // The merge must strip isAdmin/admin/role from `extra` before spreading, so a
  // user who writes extra.isAdmin/extra.role cannot forge authorization.
  assert.match(profileMapping, /const \{ isAdmin: _drop1, admin: _drop2, role: _drop3, \.\.\.safeExtra \}/);
  assert.match(profileMapping, /Object\.assign\(out, safeExtra\)/);
  // isAdmin is sourced from the real column, never from extra.
  assert.match(profileMapping, /isAdmin: "is_admin"/);
  // The old unconditional spread of the whole extra blob must be gone.
  assert.doesNotMatch(profileMapping, /Object\.assign\(out, extra as Record<string, unknown>\)/);
});

test("requireAdmin trusts only the is_admin column, not extra-derived fallbacks", () => {
  assert.match(adminApi, /user\.profile\.isAdmin === true/);
  // The role==="admin" / profile.admin fallbacks (which read the spoofable extra
  // blob) must be gone.
  assert.doesNotMatch(adminApi, /user\.profile\.role === "admin"/);
  assert.doesNotMatch(adminApi, /user\.profile\.admin === true/);
});

test("admin bootstrap writes the is_admin column via service role, not extra.isAdmin", () => {
  assert.match(adminBootstrap, /\.update\(\{ is_admin: true \}\)/);
  assert.doesNotMatch(adminBootstrap, /profileToRow\(\{ isAdmin: true \}/);
});

test("the durable rate limiter increments atomically (no burst-bypass race)", () => {
  // B1: a single atomic RPC replaces the SELECT-then-UPDATE that let concurrent
  // requests each read the same count and slip past the cap.
  assert.match(rateLimitRpc, /insert into public\.rate_limits[\s\S]*on conflict \(id\) do update/);
  assert.match(serverAuth, /admin\.rpc\("increment_rate_limit"/);
  // The old read-modify-write path is gone.
  assert.doesNotMatch(serverAuth, /\.from\("rate_limits"\)\s*\.select/);
});

test("abuse-control IP keys use the trusted x-real-ip, not a spoofable XFF leftmost", () => {
  // B2: clientIp() prefers x-real-ip (set by Vercel's edge) so an attacker cannot
  // rotate synthetic IPs by prepending x-forwarded-for values.
  assert.match(serverAuth, /export function clientIp/);
  assert.match(serverAuth, /x-real-ip/);
});

test("security headers set a CSP with clickjacking protection, and the widget stays framable", () => {
  // B3: CSP + HSTS + nosniff globally; /embed/* is the only path allowed to be iframed.
  assert.match(nextConfig, /Content-Security-Policy/);
  assert.match(nextConfig, /Strict-Transport-Security/);
  assert.match(nextConfig, /X-Content-Type-Options/);
  assert.match(nextConfig, /frame-ancestors \$\{opts\.frameable \? "\*" : "'none'"\}/);
  assert.match(nextConfig, /source: "\/embed\/:path\*"/);
  assert.match(nextConfig, /\(\?!embed\)/); // the strict set excludes /embed
});

test("voucher redemption is a single atomic conditional claim (no double-redeem race)", async () => {
  // C1: the RPC updates only a currently-valid voucher, so two concurrent scans
  // cannot both redeem it; the client calls the RPC, not a SELECT-then-UPDATE.
  assert.match(voucherRpc, /update public\.vouchers[\s\S]*where[\s\S]*status = 'valid'/);
  // r51 (L9): the browser now calls /api/vouchers/redeem, which runs the same
  // single conditional UPDATE server-side (owner or active staff).
  assert.match(vouchersLib, /fetch\("\/api\/vouchers\/redeem"/);
  assert.doesNotMatch(vouchersLib, /\.from\("vouchers"\)\s*\.update/);
  const route = await readFile(new URL("../src/app/api/vouchers/redeem/route.ts", import.meta.url), "utf8");
  assert.match(route, /update public\.vouchers[\s\S]*where[\s\S]*and status = 'valid'/);
});

test("reviews cannot be written directly by the browser — only via the validated service route", () => {
  // The one RLS write-gap 0024 missed: reviews had for-all-to-authenticated with
  // no revoke, so a customer could post a review for a business they never visited.
  assert.match(reviewsLockdown, /revoke insert, update, delete on public\.reviews from authenticated/);
});

test("nurture (rebook/win-back) emails are consent-gated and carry an unsubscribe link", () => {
  // PECR/GDPR: marketing-nature emails need a consent basis + one-click opt-out.
  assert.match(nurtureRoute, /readMarketingConsent/);
  assert.match(nurtureRoute, /emailConsentByCustomer\.get\(customerId\)/);
  assert.match(nurtureRoute, /buildUnsubscribeUrl\(APP_URL, customerId\)/);
});

test("new customers get a welcome email and referral codes attribute", () => {
  // Both were lost in the Firebase->Supabase migration: the welcome-customer
  // caller was missing, and signup never captured the ?ref= referral code.
  assert.match(customerPage, /\/api\/welcome-customer/);
  assert.match(customerPage, /referralParam/);
  assert.match(customerPage, /referredByCode: referralParam/);
});

test("no-show fee is the deposit snapshot frozen at booking, not the free-text policy string", () => {
  // A3: chargeNoShowFee computed the fee off business.extra.policies.deposit,
  // which only ever holds free-text terms, so the fee always came out 0. It then
  // read the service's CURRENT DepositConfig, which a business could raise after
  // the booking. It must now charge only the snapshot taken at booking time.
  assert.match(paymentsServer, /noShowFeeFromSnapshot\(booking\.extra\)/);
  assert.match(paymentsServer, /businessMovedTooLate\(booking\.extra/);
  assert.doesNotMatch(paymentsServer, /from\("services"\)\s*\.select\("extra"\)/);
  // The buggy free-text-string read must be gone (match the exact removed
  // expression, not the substring — a doc comment still names the old key).
  assert.doesNotMatch(paymentsServer, /\(policies\.deposit \?\?/);
  assert.doesNotMatch(paymentsServer, /deposit\.type === "fixed"/);
});

test("vendors cannot forge trust/rating/publish/boost by writing their own row directly", () => {
  // A2 (HIGH): the browser role loses INSERT/UPDATE/DELETE on the vendor tables
  // so it cannot set trust_state/rating/listing_status/matching_profile/boosted_at
  // directly against PostgREST; only the single presentational `logo` column stays
  // client-writable. All other writes go through validated service-role routes.
  assert.match(vendorLockdown, /revoke insert, update, delete on public\.businesses from authenticated/);
  assert.match(vendorLockdown, /grant\s+update \(logo\)\s+on public\.businesses to authenticated/);
  assert.match(vendorLockdown, /revoke insert, update, delete on public\.services\s+from authenticated/);
  assert.match(vendorLockdown, /revoke insert, update, delete on public\.products\s+from authenticated/);
});

test("stored social links can never carry a javascript: URL - write side and render side", async () => {
  // A business account could save socials[].url = "javascript:..." and it
  // rendered as <a href> on the PUBLIC profile - stored XSS on click. The
  // scheme check runs at BOTH ends because rows written before the fix exist.
  const { safeHttpUrl } = await import("../src/lib/validation.ts");
  assert.equal(safeHttpUrl("https://instagram.com/salon"), "https://instagram.com/salon");
  assert.equal(safeHttpUrl("http://example.com/x?y=1"), "http://example.com/x?y=1");
  for (const evil of [
    "javascript:alert(document.cookie)",
    "JAVASCRIPT:alert(1)",
    " javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "instagram.com/salon", // relative/bare - browsers would resolve it on-site, refuse
    "",
  ]) {
    assert.equal(safeHttpUrl(evil), "", `must refuse: ${evil}`);
  }

  const patchRoute = await readFile(new URL("../src/app/api/account/business-profile/route.ts", import.meta.url), "utf8");
  assert.match(patchRoute, /url: safeHttpUrl\(/, "the PATCH route must scheme-check social URLs before storing");

  const profilePage = await readFile(new URL("../src/app/business/[id]/BusinessProfileClient.tsx", import.meta.url), "utf8");
  const rawHrefs = profilePage.match(/href=\{(social|s)\.url\}/g) || [];
  assert.equal(rawHrefs.length, 0, "no social URL may reach an href without safeHttpUrl");
  assert.match(profilePage, /href=\{safeHttpUrl\(/, "render side guards pre-fix rows");
});

test("the unauthenticated Stripe-sample surface is gone (was a live-key hole)", async () => {
  // /api/sample/* + /sample were an unauthenticated Stripe Connect demo that
  // fell back to the LIVE Stripe key and did service-role DB writes in prod.
  // Deleted wholesale - assert no trace remains that could be re-served.
  const { stat } = await import("node:fs/promises");
  for (const dir of ["../src/app/api/sample", "../src/app/sample", "../src/lib/sample"]) {
    await assert.rejects(stat(new URL(dir, import.meta.url)), `${dir} must not exist - it was a live-Stripe hole`);
  }
});

test("check-availability throttles per IP - no free account-enumeration oracle", async () => {
  const route = await readFile(new URL("../src/app/api/auth/check-availability/route.ts", import.meta.url), "utf8");
  assert.match(route, /enforceDurableRateLimit\(`check-availability:/, "must rate-limit the enumeration oracle");
});

test("checkout quote and session are rate limited (promo oracle + stock-reservation DoS)", async () => {
  const quote = await readFile(new URL("../src/app/api/checkout/quote/route.ts", import.meta.url), "utf8");
  const session = await readFile(new URL("../src/app/api/checkout/session/route.ts", import.meta.url), "utf8");
  assert.match(quote, /enforceDurableRateLimit\(`checkout-quote:/);
  assert.match(session, /enforceDurableRateLimit\(`checkout-session:/);
});

test("write routes filter infra errors and reject non-object bodies (no raw leak / TypeError 500)", async () => {
  for (const file of [
    "../src/app/api/account/business-profile/route.ts",
    "../src/app/api/gift-cards/route.ts",
    "../src/app/api/waitlist/route.ts",
    "../src/app/api/business/offers/route.ts",
  ]) {
    const src = await readFile(new URL(file, import.meta.url), "utf8");
    assert.match(src, /publicErrorMessage\(/, `${file}: catches must route through the infra-error denylist`);
    assert.ok(!/error instanceof Error \? error\.message/.test(src), `${file}: no raw error.message may reach the client`);
  }
  // The routes that dereference body properties must guard non-object bodies
  // (either form: reject-and-return, or coalesce-to-{}), so a JSON literal
  // null/number/string can't throw a raw TypeError into the 500 response.
  for (const file of ["../src/app/api/account/business-profile/route.ts", "../src/app/api/waitlist/route.ts", "../src/app/api/gift-cards/route.ts"]) {
    const src = await readFile(new URL(file, import.meta.url), "utf8");
    assert.match(src, /typeof raw(Body)? (!==|===) "object"[\s\S]{0,40}Array\.isArray\(raw/, `${file}: must guard non-object JSON bodies before property access`);
  }
});
