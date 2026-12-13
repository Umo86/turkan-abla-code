import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// "Post a job" + bids. Imports the REAL modules (Node strips the types), the
// same rule as payouts.test.mjs: these rules decide who sees a customer's
// request and how many quotes a business may send.
const jobs = await import("../src/lib/jobs.ts");
const { JOB_BIDS_PER_MONTH, PLANS } = await import("../src/lib/plans.ts");
const { londonSlotMillis } = await import("../src/lib/londonTime.ts");
const { jobsMessages } = await import("../src/lib/i18n/messages/jobs.ts");

const read = (path) => readFileSync(path, "utf8");
const code = (path) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const DAY = 24 * 60 * 60 * 1000;
const FOLDER = "a".repeat(32);
const PHOTO = `https://abc123.public.blob.vercel-storage.com/job-photos/${FOLDER}/1700000000000-deadbeef.jpg`;

// ---------------------------------------------------------------------------
// Eligibility and limits
// ---------------------------------------------------------------------------

test("bid limits live in one constant: Small 10, Big unlimited, Free none, Turkey membership none", () => {
  assert.equal(JOB_BIDS_PER_MONTH.small, 10);
  assert.equal(JOB_BIDS_PER_MONTH.big, null);
  assert.equal(JOB_BIDS_PER_MONTH.free, 0);
  // Owner decision 2026-11: only Silver (small) and Gold (big) see jobs - in
  // every country since 5 Dec 2026 (no separate Turkey membership row).
  assert.equal("trMembership" in JOB_BIDS_PER_MONTH, false);
  for (const plan of Object.keys(PLANS)) assert.ok(plan in JOB_BIDS_PER_MONTH, `${plan} has a job-bid entry`);
});

test("only Silver (small) and Gold (big) may see jobs; Bronze (free) is locked out - in every country", () => {
  const tier = (plan) => jobs.jobBidTier({ plan });
  assert.equal(tier("free"), null);
  assert.equal(tier("nonsense"), null, "anything unrecognised is Bronze (free)");
  assert.equal(tier(undefined), null);
  assert.equal(tier("small"), "small");
  assert.equal(tier("big"), "big");

  assert.equal(jobs.canSeeJobs(null), false);
  assert.equal(jobs.canSeeJobs("small"), true);
  assert.equal(jobs.canSeeJobs("big"), true);
  assert.equal(jobs.jobBidLimit("small"), 10);
  assert.equal(jobs.jobBidLimit("big"), null);
  assert.equal(jobs.jobBidLimit(null), 0);
});

test("only the business OWNER on a paid plan may bid - never staff or customers", () => {
  assert.equal(jobs.canSendBids({ role: "business", tier: "small" }), true);
  assert.equal(jobs.canSendBids({ role: "business", tier: "big" }), true);
  assert.equal(jobs.canSendBids({ role: "business", tier: null }), false);
  assert.equal(jobs.canSendBids({ role: "staff", tier: "big" }), false);
  assert.equal(jobs.canSendBids({ role: "customer", tier: "big" }), false);
  assert.equal(jobs.canSendBids({ role: "admin", tier: "big" }), false);
  assert.equal(jobs.jobsTabVisible({ role: "business" }), true);
  assert.equal(jobs.jobsTabVisible({ role: "staff" }), false);
});

test("x of 10 bids left: never negative, unlimited stays unlimited", () => {
  assert.equal(jobs.bidsRemaining(10, 0), 10);
  assert.equal(jobs.bidsRemaining(10, 9), 1);
  assert.equal(jobs.bidsRemaining(10, 10), 0);
  assert.equal(jobs.bidsRemaining(10, 25), 0);
  assert.equal(jobs.bidsRemaining(10, Number.NaN), 10);
  assert.equal(jobs.bidsRemaining(null, 500), null);
});

// ---------------------------------------------------------------------------
// Expiry and statuses
// ---------------------------------------------------------------------------

test("a job expires after 14 days, or at the end of the wanted day if sooner", () => {
  const created = londonSlotMillis("2026-12-01", "10:00");
  assert.equal(jobs.jobExpiresAt(created, null), created + 14 * DAY);
  assert.equal(jobs.jobExpiresAt(created, "2026-12-03"), londonSlotMillis("2026-12-04", "00:00"));
  assert.equal(jobs.jobExpiresAt(created, "2027-02-01"), created + 14 * DAY, "a far wanted date is capped at 14 days");
  assert.equal(jobs.jobExpiresAt(created, "not-a-date"), created + 14 * DAY);
});

test("an open job past its expiry reads as expired before any cron runs", () => {
  const now = Date.now();
  assert.equal(jobs.jobDisplayStatus({ status: "open", expires_at: new Date(now + 1000).toISOString() }, now), "open");
  assert.equal(jobs.jobDisplayStatus({ status: "open", expires_at: new Date(now - 1000).toISOString() }, now), "expired");
  assert.equal(jobs.jobDisplayStatus({ status: "booked", expires_at: new Date(now - 1000).toISOString() }, now), "booked");
  assert.equal(jobs.jobDisplayStatus({ status: "closed", expires_at: new Date(now + DAY).toISOString() }, now), "closed");
  assert.equal(jobs.jobDisplayStatus({ status: "open" }, now), "expired", "no expiry fails closed");
});

test("a pending bid on a job that is no longer open shows as Job closed", () => {
  const now = Date.now();
  const open = { status: "open", expires_at: new Date(now + DAY).toISOString() };
  const closed = { status: "closed", expires_at: new Date(now + DAY).toISOString() };
  assert.equal(jobs.bidDisplayStatus({ status: "pending" }, open, now), "pending");
  assert.equal(jobs.bidDisplayStatus({ status: "pending" }, closed, now), "job_closed");
  assert.equal(jobs.bidDisplayStatus({ status: "accepted" }, { status: "booked" }, now), "accepted");
  // Round 2: the other quotes on a booked job read "Another quote was chosen" (display only).
  assert.equal(jobs.bidDisplayStatus({ status: "pending" }, { status: "booked", expires_at: new Date(now + DAY).toISOString() }, now), "not_chosen");
  assert.equal(jobs.bidDisplayStatus({ status: "declined" }, open, now), "declined");
  assert.equal(jobs.countsAsLiveBid({ status: "withdrawn" }), false);
  assert.equal(jobs.countsAsLiveBid({ status: "pending" }), true);
});

test("state transitions: who may close, accept, decline, bid, edit and withdraw", () => {
  const now = Date.now();
  const open = { status: "open", expires_at: new Date(now + DAY).toISOString() };
  const expired = { status: "open", expires_at: new Date(now - DAY).toISOString() };
  const booked = { status: "booked", expires_at: new Date(now + DAY).toISOString() };
  const pending = { status: "pending" };
  const m = (action, input) => jobs.mayPerform(action, input, now);

  assert.equal(m("close", { job: open, isOwner: true }), true);
  assert.equal(m("close", { job: open, isOwner: false }), false, "only the owner closes");
  assert.equal(m("close", { job: booked, isOwner: true }), false);

  assert.equal(m("accept", { job: open, bid: pending, isOwner: true }), true);
  assert.equal(m("accept", { job: open, bid: pending, isOwner: false }), false);
  assert.equal(m("accept", { job: expired, bid: pending, isOwner: true }), false, "never on an expired job");
  assert.equal(m("accept", { job: booked, bid: pending, isOwner: true }), false, "only once");
  assert.equal(m("accept", { job: open, bid: { status: "declined" }, isOwner: true }), false);
  assert.equal(m("accept", { job: open, bid: { status: "withdrawn" }, isOwner: true }), false);
  assert.equal(m("decline", { job: open, bid: pending, isOwner: true }), true);

  assert.equal(m("bid", { job: open, bid: null }), true);
  assert.equal(m("bid", { job: open, bid: { status: "withdrawn" } }), true, "re-bidding reuses the row");
  assert.equal(m("bid", { job: open, bid: { status: "declined" } }), false);
  assert.equal(m("bid", { job: expired, bid: null }), false);
  assert.equal(m("bid", { job: open, bid: null, isOwner: true }), false, "nobody bids on their own job");
  assert.equal(m("editBid", { job: open, bid: pending, isBidder: true }), true);
  assert.equal(m("editBid", { job: booked, bid: pending, isBidder: true }), false);
  assert.equal(m("withdrawBid", { job: open, bid: { status: "accepted" }, isBidder: true }), false);
  assert.equal(m("withdrawBid", { job: open, bid: pending, isBidder: false }), false);
});

// ---------------------------------------------------------------------------
// Feed matching
// ---------------------------------------------------------------------------

test("a business sees jobs in its own country and city, for services it offers", () => {
  const business = { country: "GB", city: "London", categories: ["Nails", "Lashes & Brows"], mobile: false };
  const job = { country: "GB", city: "london ", category: "Nails", location_type: "salon" };
  assert.equal(jobs.jobMatchesBusiness(job, business), true, "city match ignores case and spaces");
  assert.equal(jobs.jobMatchesBusiness({ ...job, country: "TR" }, business), false);
  assert.equal(jobs.jobMatchesBusiness({ ...job, city: "Leeds" }, business), false);
  assert.equal(jobs.jobMatchesBusiness({ ...job, category: "Makeup" }, business), false);
  assert.equal(jobs.jobMatchesBusiness({ ...job, location_type: "home" }, business), false, "at-home jobs need mobile visits");
  assert.equal(jobs.jobMatchesBusiness({ ...job, location_type: "home" }, { ...business, mobile: true }), true);
  assert.equal(jobs.jobMatchesBusiness(job, { ...business, city: "" }), false, "no city, no jobs");
});

test("feed date filter: next 7 days and flexible", () => {
  const today = "2026-12-01";
  assert.equal(jobs.passesDateFilter({ wanted_date: "2026-12-05" }, "week", today), true);
  assert.equal(jobs.passesDateFilter({ wanted_date: "2026-12-12" }, "week", today), false);
  assert.equal(jobs.passesDateFilter({ flexible: true }, "flexible", today), true);
  assert.equal(jobs.passesDateFilter({ flexible: false, wanted_date: "2026-12-02" }, "flexible", today), false);
  assert.equal(jobs.toFeedDateFilter("anything"), "any");
});

// ---------------------------------------------------------------------------
// Input validation
// ---------------------------------------------------------------------------

const validJob = {
  category: "Nails",
  description: "Gel nails, short almond shape please",
  flexible: false,
  wantedDate: "2026-12-05",
  timeOfDay: "morning",
  country: "GB",
  city: "london",
  area: "Hackney",
  locationType: "salon",
  budgetMinMinor: 2000,
  budgetMaxMinor: 4000,
  photos: [PHOTO],
};
const opts = { today: "2026-12-01", photoFolder: FOLDER };

test("a valid job is accepted, the city canonicalised and the currency taken from the country", () => {
  const result = jobs.validateJobInput(validJob, opts);
  assert.equal(result.ok, true);
  assert.equal(result.value.city, "London");
  assert.equal(result.value.currency, "GBP");
  assert.equal(jobs.validateJobInput({ ...validJob, country: "DE", city: "Berlin" }, opts).value.currency, "EUR");
  const flexible = jobs.validateJobInput({ ...validJob, flexible: true, wantedDate: "garbage", timeOfDay: undefined }, opts);
  assert.equal(flexible.ok, true);
  assert.equal(flexible.value.wantedDate, null);
});

test("every job field is validated with length and range limits", () => {
  const bad = (patch, field) => {
    const result = jobs.validateJobInput({ ...validJob, ...patch }, opts);
    assert.equal(result.ok, false, JSON.stringify(patch));
    assert.equal(result.field, field, JSON.stringify(patch));
  };
  bad({ category: "Other" }, "category");
  bad({ category: "<script>" }, "category");
  bad({ description: "short" }, "description");
  bad({ description: "x".repeat(501) }, "description");
  bad({ wantedDate: "2026-11-30" }, "when");
  bad({ wantedDate: "2027-06-01" }, "when");
  bad({ wantedDate: "2026-02-30" }, "when");
  bad({ timeOfDay: "midnight" }, "timeOfDay");
  bad({ country: "XX" }, "country");
  bad({ city: "Atlantis" }, "city");
  bad({ city: "" }, "city");
  bad({ area: "a".repeat(81) }, "area");
  bad({ locationType: "office" }, "locationType");
  bad({ budgetMinMinor: 5000, budgetMaxMinor: 1000 }, "budget");
  bad({ budgetMinMinor: -1 }, "budget");
  bad({ budgetMaxMinor: 12.5 }, "budget");
  bad({ budgetMaxMinor: 20_000_000 }, "budget");
  bad({ photos: [PHOTO, PHOTO, PHOTO, PHOTO] }, "photos");
  bad({ photos: "nope" }, "photos");
});

test("job photos must be this customer's own uploads", () => {
  assert.equal(jobs.isAllowedJobPhotoUrl(PHOTO, FOLDER), true);
  assert.equal(jobs.isAllowedJobPhotoUrl(PHOTO, "b".repeat(32)), false, "another customer's folder");
  assert.equal(jobs.isAllowedJobPhotoUrl(PHOTO.replace("https:", "http:"), FOLDER), false);
  assert.equal(jobs.isAllowedJobPhotoUrl(PHOTO.replace(".jpg", ".svg"), FOLDER), false);
  assert.equal(jobs.isAllowedJobPhotoUrl(`https://evil.example.com/job-photos/${FOLDER}/x.jpg`, FOLDER), false);
  assert.equal(jobs.isAllowedJobPhotoUrl(`javascript:alert(1)`, FOLDER), false);
  assert.equal(jobs.isAllowedJobPhotoUrl(PHOTO, "not-a-folder"), false);
});

test("bids: price, date, time and message are validated; the time must be in the future", () => {
  const base = {
    jobId: "11111111-1111-4111-8111-111111111111",
    serviceId: "22222222-2222-4222-8222-222222222222",
    priceMinor: 3500,
    date: "2026-12-05",
    time: "10:30",
    message: "Happy to help",
  };
  const now = londonSlotMillis("2026-12-01", "09:00");
  const v = (patch) => jobs.validateBidInput({ ...base, ...patch }, { today: "2026-12-01", now });
  assert.equal(v({}).ok, true);
  assert.equal(v({ jobId: "x" }).field, "job");
  assert.equal(v({ serviceId: "x" }).field, "service");
  assert.equal(v({ priceMinor: 0 }).field, "price");
  assert.equal(v({ priceMinor: 10.5 }).field, "price");
  assert.equal(v({ priceMinor: 20_000_000 }).field, "price");
  assert.equal(v({ date: "2026-11-30" }).field, "date");
  assert.equal(v({ date: "2027-12-01" }).field, "date");
  assert.equal(v({ time: "25:00" }).field, "time");
  assert.equal(v({ date: "2026-12-01", time: "08:00" }).field, "time", "earlier today is in the past");
  assert.equal(v({ message: "m".repeat(501) }).field, "message");
});

test("database refusals map to the right message and status", () => {
  assert.equal(jobs.jobErrorCode("ERROR: bid_limit_reached"), "bid_limit_reached");
  assert.equal(jobs.jobErrorStatus("bid_limit_reached"), 403);
  assert.equal(jobs.jobErrorCode("job_not_open"), "job_not_open");
  assert.equal(jobs.jobErrorStatus("job_not_open"), 409);
  assert.equal(jobs.jobErrorCode('duplicate key value violates unique constraint "job_bids_one_per_business"'), "bid_locked");
  assert.equal(jobs.jobErrorCode("That time slot has just been taken. Please pick another."), "slot_taken");
  assert.equal(jobs.jobErrorCode("something else"), null);
  for (const key of ["job_not_found", "job_not_open", "bid_not_found", "bid_not_pending", "bid_locked", "bid_limit_reached", "slot_taken"]) {
    assert.ok(`jobs.api.err.${key}` in jobsMessages.en);
    assert.ok(`jobs.api.err.${key}` in jobsMessages.tr);
  }
});

// ---------------------------------------------------------------------------
// Route guards (source pins)
// ---------------------------------------------------------------------------

const CUSTOMER_ROUTE = "src/app/api/jobs/route.ts";
const FEED_ROUTE = "src/app/api/jobs/feed/route.ts";
const BIDS_ROUTE = "src/app/api/jobs/bids/route.ts";
const UPLOAD_ROUTE = "src/app/api/uploads/job-photo/route.ts";
const SERVER = "src/lib/jobsServer.ts";
const MIGRATION = "supabase/migrations/0037_job_posts.sql";

test("every jobs route checks the session server-side and is rate limited", () => {
  for (const path of [CUSTOMER_ROUTE, FEED_ROUTE, BIDS_ROUTE, UPLOAD_ROUTE]) {
    const source = code(path);
    assert.match(source, /await requireServerUser\(request\)/, `${path} authenticates`);
    assert.match(source, /enforceDurableRateLimit\(`job/, `${path} is rate limited`);
  }
  // Banned accounts are refused at that front door.
  assert.match(read("src/lib/serverAuth.ts"), /resolved\.isBanned === true/);
});

test("customer routes are customer-only and scoped to the caller's own jobs", () => {
  const source = code(CUSTOMER_ROUTE);
  assert.match(source, /user\.role !== "customer"/);
  const scoped = source.match(/\.from\("job_posts"\)[^;]*?;/gs) ?? [];
  assert.ok(scoped.length >= 4);
  for (const query of scoped.filter((q) => /\.select\(/.test(q) && !/insert\(/.test(q))) {
    assert.match(query, /\.eq\("customer_id", user\.uid\)/, `unscoped job read: ${query.slice(0, 120)}`);
  }
  // Accept is one transaction in the database, by the job's owner only.
  assert.match(source, /admin\.rpc\("accept_job_bid", \{\s*p_job: job\.id,\s*p_bid: bid\.id,\s*p_customer: user\.uid/);
  // Price, date and time come from the BID ROW, never the request body.
  assert.match(source, /const priceMinor = Number\(bid\.price_minor\)/);
  assert.doesNotMatch(source, /body\.price|body\.priceMinor|body\.date\b|body\.time\b/);
  // Money logic is reused, not copied.
  // The same deposit rule as /book: bookingPaymentOptions (which applies
  // bookingMoneyPlan) - and, for a card-only business, the full price.
  assert.match(source, /bookingPaymentOptions\(/);
  assert.match(source, /createBookingPaymentIntent\(/);
  assert.match(source, /notifyNewBooking\(admin, booking\)/);
  assert.doesNotMatch(source, /splitFor\(|commission_rate|\* 0\.1/);
});

test("the feed and bid routes are owner-only and read no job before the plan check", () => {
  for (const path of [FEED_ROUTE, BIDS_ROUTE]) {
    const source = code(path);
    assert.match(source, /user\.role !== "business"/, `${path}: owner only (staff are refused)`);
    const gate = source.search(/canSeeJobs\(context\.tier\)|canSendBids\(/);
    const firstJobRead = source.indexOf('.from("job_posts")');
    assert.ok(gate > 0 && firstJobRead > gate, `${path}: plan gate before any job_posts read`);
    assert.match(source, /loadBidderContext\(admin, user\.uid\)/, `${path}: business id is the verified uid`);
  }
  const feed = code(FEED_ROUTE);
  assert.match(feed, /access: "locked"/);
  assert.match(feed, /\.eq\("business_id", user\.uid\)/, "own bids only");
});

test("no customer identity reaches a business before acceptance", () => {
  const server = read(SERVER);
  const feedColumns = /JOB_PUBLIC_COLUMNS =\s*"([^"]+)"/.exec(server)?.[1] ?? "";
  assert.ok(feedColumns.length > 0);
  assert.doesNotMatch(feedColumns, /customer|email|phone|name/);
  assert.match(server, /export const JOB_FEED_COLUMNS = JOB_PUBLIC_COLUMNS;/);
  const view = server.slice(server.indexOf("export function publicJobView"), server.indexOf("export type PublicJobView"));
  assert.doesNotMatch(view, /customer/);
  // Photo URLs carry a one-way hash, not the customer's id.
  assert.match(server, /createHash\("sha256"\)\.update\(`job-photos:\$\{uid\}`\)/);
  // Businesses never get other businesses' prices - only counts.
  const feed = code(FEED_ROUTE);
  assert.doesNotMatch(feed, /price_minor/);
  assert.match(feed, /bidCountsFor\(admin, ids\)/);
});

test("the monthly limit and one-bid-per-job are enforced in the database, atomically", () => {
  const sql = read(MIGRATION);
  assert.match(sql, /constraint job_bids_one_per_business unique \(job_id, business_id\)/);
  assert.match(sql, /pg_advisory_xact_lock\(hashtextextended\('job_bids:' \|\| p_business::text, 0\)\)/);
  assert.match(sql, /if v_used >= p_limit then\s+raise exception 'bid_limit_reached'/);
  assert.match(sql, /select \* into v_job from public\.job_posts where id = p_job for update;/);
  assert.match(sql, /v_booking := public\.create_booking\(p_booking\);/);
  assert.match(sql, /if v_bid\.status <> 'pending' then\s+raise exception 'bid_not_pending'/);
  // Server-only tables: RLS on, no policies, grants revoked.
  assert.match(sql, /alter table public\.job_posts enable row level security;/);
  assert.match(sql, /alter table public\.job_bids enable row level security;/);
  assert.doesNotMatch(sql, /create policy/i);
  assert.match(sql, /revoke all on function public\.place_job_bid\([^)]*\) from public;/);
  assert.match(sql, /revoke all on function public\.accept_job_bid\(uuid, uuid, uuid, jsonb\) from public;/);
  // The route passes the limit from plans.ts - the database holds no copy.
  const bids = code(BIDS_ROUTE);
  assert.match(bids, /admin\.rpc\("place_job_bid", \{[\s\S]*p_business: user\.uid,[\s\S]*p_limit: context\.limit,/);
  assert.doesNotMatch(sql, /p_limit integer default/);
});

test("photo upload: customers (or a visitor's own job draft) only, JPEG bytes only, size-capped", () => {
  const source = code(UPLOAD_ROUTE);
  assert.match(source, /user\.role !== "customer"/);
  assert.match(source, /looksLikeJpeg\(/);
  assert.match(source, /body\.byteLength > JOB_PHOTO_MAX_BYTES/);
  // Signed in: the caller's own hashed folder. Not signed in: only with a
  // live job draft, into that draft's folder (see tests/job-draft.test.mjs).
  assert.match(source, /folder = jobPhotoFolder\(user\.uid\);/);
  assert.match(source, /if \(!draft \|\| draft\.jobId\) return NextResponse\.json\(.*\{ status: 401 \}\);/);
  assert.match(source, /job-photos\/\$\{folder\}\//);
  assert.equal(jobs.JOB_PHOTO_MAX_BYTES, 4 * 1024 * 1024);
});

test("the new-bid email is preview-safe and capped per job", () => {
  const server = read(SERVER);
  const fn = server.slice(server.indexOf("export async function notifyCustomerOfNewBid"));
  assert.match(fn, /isLocalContactVerificationBypassEnabled\(\)\) return;/);
  assert.match(fn, /if \(!process\.env\.RESEND_API_KEY\) return;/);
  assert.match(fn, /enforceDurableRateLimit\(`job-bid-email:\$\{jobId\}`, 1,/);
});

test("expired jobs are swept by the existing daily cron", () => {
  const cron = code("src/app/api/cron/expire-pending/route.ts");
  assert.match(cron, /\.from\("job_posts"\)\s*\.update\(\{ status: "expired"/);
  assert.match(read("vercel.json"), /\/api\/cron\/expire-pending/);
});

test("the dashboard Jobs tab is wired like the other owner tabs", () => {
  const page = read("src/app/dashboard/page.tsx");
  // r29: the sidebar and the phone bar both render visibleBusinessNav()
  // (src/lib/dashboardNav.ts), so the jobs rule is written once, there.
  assert.match(page, /jobs: ClipboardList/);
  assert.match(page, /ownerRole: jobsTabVisible\(\{ role: profile\?\.role \?\? null \}\)/);
  assert.equal((page.match(/visibleBusinessNav\(/g) || []).length, 1, "one menu model for sidebar and phone bar");
  assert.match(page, /const showJobs = jobsTabVisible\(\{ role: profile\?\.role \?\? null \}\)/);
  const nav = read("src/lib/dashboardNav.ts");
  assert.match(nav, /if \(!ctx\.ownerRole \|\| pricing === null\) return "hidden"/);
  assert.match(nav, /const tier = jobBidTier\(\{ plan \}\);/);
});

test("pricing copy reads the bid limits from plans.ts", () => {
  const copy = read("src/lib/pricingCopy.ts");
  assert.match(copy, /JOB_BIDS_PER_MONTH\[plan\]/);
  assert.match(copy, /featured: jobRequestsFeature\(t, "small"\)/);
  assert.match(copy, /featured: jobRequestsFeature\(t, "big"\)/);
  assert.match(copy, /featured: jobRequestsFeature\(t, "free"\)/);
});

test("Turkish job copy uses talep/teklif and puts no case suffix on a placeholder", () => {
  for (const [key, value] of Object.entries(jobsMessages.tr)) {
    const texts = typeof value === "string" ? [value] : Object.values(value);
    for (const text of texts) {
      assert.doesNotMatch(text, /\}'[a-zıüöçşğ]/i, `${key}: suffix on a placeholder`);
      assert.doesNotMatch(text, /\bsen\b|\bsenin\b/i, `${key}: formal register only`);
    }
  }
  assert.match(jobsMessages.tr["jobs.cta.post"], /Talep/);
  assert.match(jobsMessages.tr["jobs.biz.sendBid"], /Teklif/);
});

test("posting a job is open in every country (JOBS_ENABLED_COUNTRIES is still the one switch)", () => {
  // 5 Dec 2026: anyone in any country may sign up, and the plans that quote
  // are the same everywhere, so Turkey is no longer switched off.
  for (const code of ["GB", "DE", "TR", "US", "AE", "AU"]) assert.ok(jobs.JOBS_ENABLED_COUNTRIES.includes(code), code);
  assert.equal(jobs.jobsEnabledIn("tr"), true);
  assert.equal(jobs.jobsEnabledIn("XX"), false);
  assert.equal(jobs.validateJobInput({ ...validJob, country: "TR", city: "Istanbul" }, opts).ok, true);
  assert.equal(jobs.isJobsDisabledCity("Antalya"), false);
  assert.equal(jobs.isJobsDisabledCity("London"), false);
  for (const locale of ["en", "tr"]) assert.ok(jobsMessages[locale]["jobs.api.invalid.countryUnavailable"]);
  assert.match(code("src/components/jobs/JobForm.tsx"), /JOBS_ENABLED_COUNTRIES\.map/);
  // r28: the entry points read jobsOfferedTo, which is exactly these two rules.
  assert.match(code("src/components/jobs/PostJobCta.tsx"), /jobsOfferedTo\(\{ country \}\)/);
  assert.match(code("src/components/jobs/PostJobCta.tsx"), /jobsOfferedTo\(\{ city \}\)/);
  assert.match(code("src/lib/jobs.ts"), /if \(country && !jobsEnabledIn\(country\)\) return false;\s*return !isJobsDisabledCity\(where\.city\);/);
  assert.match(code("src/app/page.tsx"), /showPostJob &&/);
});

test("accepting a bid books only the terms the customer saw", () => {
  const route = code("src/app/api/jobs/route.ts");
  assert.match(route, /seen\.priceMinor/);
  assert.match(route, /jobs\.api\.err\.bid_changed/);
  assert.match(code("src/components/jobs/CustomerJobs.tsx"), /expected: \{ priceMinor: bid\.priceMinor, date: bid\.date, time: bid\.time \}/);
  for (const locale of ["en", "tr"]) assert.ok(jobsMessages[locale]["jobs.api.err.bid_changed"]);
});

test("job photos lose EXIF/GPS and comments before they are stored", () => {
  const seg = (marker, payload) => [0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff, ...payload];
  const exif = [...Buffer.from("Exif\0\0GPS-51.5,-0.12")];
  const jfif = [...Buffer.from("JFIF\0")];
  const input = Uint8Array.from([0xff, 0xd8, ...seg(0xe0, jfif), ...seg(0xe1, exif), ...seg(0xfe, [...Buffer.from("hi")]), ...seg(0xdb, [0, 1, 2]), 0xff, 0xda, 0, 2, 9, 9, 9, 0xff, 0xd9]);
  const out = jobs.stripJpegMetadata(input);
  assert.ok(out);
  assert.equal(Buffer.from(out).includes(Buffer.from("GPS")), false);
  assert.equal(Buffer.from(out).includes(Buffer.from("hi")), false);
  assert.ok(Buffer.from(out).includes(Buffer.from("JFIF")));
  assert.deepEqual([...out.subarray(out.length - 7)], [0xff, 0xda, 0, 2, 9, 9, 9, 0xff, 0xd9].slice(-7));
  assert.equal(jobs.stripJpegMetadata(Uint8Array.from([0x89, 0x50, 0x4e, 0x47])), null);
  assert.equal(jobs.stripJpegMetadata(Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff])), null, "a segment longer than the file");
  assert.match(code("src/app/api/uploads/job-photo/route.ts"), /stripJpegMetadata\(/);
  assert.match(code("src/app/api/account/delete/route.ts"), /job-photos\/\$\{jobPhotoFolder\(uid\)\}/);
});
