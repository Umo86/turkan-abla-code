// Regression tests for the r23 functional-QA fixes (tester ids C1-C6, H1-H9,
// M1-M11, L1-L16 in design/qa/QA_REPORT.md). Each block names its tester id.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

// ---------------------------------------------------------------------------
// C1 CRM import
// ---------------------------------------------------------------------------
test("C1: import insert no longer uses WITH ORDINALITY on a column-definition list", () => {
  const route = read("src/app/api/crm/import/route.ts");
  // Postgres: "WITH ORDINALITY cannot be used with a column definition list".
  assert.doesNotMatch(route, /jsonb_to_recordset\([^)]*\)\s+with\s+ordinality/i);
  assert.match(route, /jsonb_array_elements\(\$2::jsonb\) with ordinality as r\(elem, ord\)/);
  // The consent rules stay exactly as they were.
  assert.match(route, /suppressions\.has\(`email:\$\{v\.row\.email\}`\)/);
  assert.match(route, /storedEmail !== v\.row\.email/, "consent for a different stored address is still refused");
  assert.match(route, /storedPhone !== v\.row\.phone/);
  assert.match(route, /const confirmConsent = body\.confirmConsent === true;/);
});

test("C1: import validation keeps Turkish names, flags duplicates and matches existing clients", async () => {
  const csv = await import("../src/lib/crm/importCsv.ts");
  const existing = [
    { id: "by-email", email: "ayse@example.com", phone: "" },
    { id: "by-phone", email: "", phone: "07700 900555" },
  ];
  const rows = [
    { name: "  İpek Çağdaş-Öğüt ", email: "ipek@example.com", emailConsent: "yes" },
    { name: "Ayşe", email: "AYSE@example.com", emailConsent: "yes" },
    { name: "Şule", phone: "+44 7700 900555", smsConsent: "yes" },
    { name: "İpek again", email: "Ipek@Example.com" },
  ];
  const v = csv.validateImport(rows, existing, { confirmConsent: true, defaultCountry: "GB" });
  assert.equal(v[0].row.name, "İpek Çağdaş-Öğüt");
  assert.equal(v[0].existingId, null);
  assert.equal(v[0].row.emailConsent, true);
  assert.equal(v[1].existingId, "by-email");
  assert.equal(v[2].existingId, "by-phone");
  assert.equal(v[2].row.phone, "+447700900555");
  assert.ok(v[3].errors.includes("duplicate_in_file"));
  // Without the owner's confirmation nothing is marketable.
  const off = csv.validateImport(rows, existing, { confirmConsent: false, defaultCountry: "GB" });
  assert.ok(off.every((r) => !r.row.emailConsent && !r.row.smsConsent));
});

// ---------------------------------------------------------------------------
// C2 recommendation preferences merge + tolerant ranker
// ---------------------------------------------------------------------------
const STORED_PREFS = {
  schemaVersion: 1, services: ["Lashes & Brows", "Nails"], country: "GB", city: "London", area: "Hackney",
  postcode: "E8", postcodes: ["E8"], latitude: 51.54, longitude: -0.06, radiusKm: 7,
  deliveryModes: ["physical"], timing: "this_week", preferredTimes: ["Evenings"],
  budgetByCategory: { "Lashes & Brows": { max: 60, currency: "GBP" }, Nails: { max: 30, currency: "GBP" } },
  languages: ["Turkish"], accessibility: [], practitionerPreference: "woman", sensitivePreferencesConsent: true,
};
// Exactly the keys Settings > Personal details sends (ProfilePage.tsx).
const SETTINGS_PAYLOAD = {
  schemaVersion: 1, services: ["Lashes & Brows", "Nails"], country: "GB", city: "London", area: "Dalston",
  postcode: "E8", postcodes: ["E8"], deliveryModes: ["physical"], timing: "this_week", preferredTimes: ["Evenings"],
  languages: ["Turkish"], accessibility: [], practitionerPreference: "woman",
};

test("C2: a settings save keeps budgets, radius, coordinates and consent it does not send", async () => {
  const { mergeRecommendationPreferences } = await import("../src/lib/recommendationPreferences.ts");
  const merged = mergeRecommendationPreferences(STORED_PREFS, SETTINGS_PAYLOAD);
  assert.equal(merged.area, "Dalston", "sent keys win");
  assert.equal(merged.radiusKm, 7);
  assert.equal(merged.latitude, 51.54);
  assert.equal(merged.longitude, -0.06);
  assert.deepEqual(merged.budgetByCategory["Lashes & Brows"], { max: 60, currency: "GBP" });
  assert.equal(merged.sensitivePreferencesConsent, true);
});

test("C2: a withdrawn sensitive-preferences consent is never re-granted", async () => {
  const { mergeRecommendationPreferences } = await import("../src/lib/recommendationPreferences.ts");
  assert.equal(mergeRecommendationPreferences(STORED_PREFS, { sensitivePreferencesConsent: false }).sensitivePreferencesConsent, false);
  const withdrawn = { ...STORED_PREFS, sensitivePreferencesConsent: false };
  assert.equal(mergeRecommendationPreferences(withdrawn, SETTINGS_PAYLOAD).sensitivePreferencesConsent, false);
  assert.equal(mergeRecommendationPreferences({}, { sensitivePreferencesConsent: "yes" }).sensitivePreferencesConsent, false);
});

test("C2: merge validates what it keeps; a newly added interest gets a currency-only budget", async () => {
  const { mergeRecommendationPreferences } = await import("../src/lib/recommendationPreferences.ts");
  const merged = mergeRecommendationPreferences({ ...STORED_PREFS, latitude: 200, radiusKm: 9999 }, { services: ["Nails", "Massage"] });
  assert.equal(merged.latitude, null);
  assert.equal(merged.radiusKm, 100);
  assert.deepEqual(merged.budgetByCategory, { Nails: { max: 30, currency: "GBP" }, Massage: { currency: "GBP" } });
  // r19 (review/site-fixes): completing with no treatments stores NO interest
  // (the old "Hair & Styling" default matched no category); delivery mode
  // still defaults to physical.
  const completedEmpty = mergeRecommendationPreferences({}, { services: [] }, { completed: true });
  assert.deepEqual(completedEmpty.services, [], "no made-up default interest");
  assert.deepEqual(completedEmpty.deliveryModes, ["physical"]);
  // A completion that does not send services keeps the stored ones.
  assert.deepEqual(mergeRecommendationPreferences(STORED_PREFS, {}, { completed: true }).services, STORED_PREFS.services);
});

test("C2: both preference writers use the shared merge; the ranker survives missing fields", async () => {
  for (const rel of ["src/app/api/account/onboarding/route.ts", "src/app/api/account/profile/route.ts"]) {
    assert.match(read(rel), /mergeRecommendationPreferences\(/, rel);
  }
  assert.doesNotMatch(read("src/app/api/account/profile/route.ts"), /patch\.recommendationPreferences = body\.recommendationPreferences;/);
  const { rankBusinesses } = await import("../src/lib/recommendations.ts");
  const broken = { services: ["Lashes & Brows"], country: "GB" }; // the post-bug shape
  const business = {
    id: "b", businessName: "B", primaryCategory: "Lashes & Brows", secondaryCategories: [], city: "London", postcode: "", country: "GB",
    description: "", headerImage: "", logo: "", rating: 4, ratingCount: 1,
    matchingProfile: { country: "GB", services: [{ category: "Lashes & Brows", name: "Lift", price: 40, currency: "GBP" }] },
  };
  const ranked = rankBusinesses(broken, [business]);
  assert.equal(ranked.length, 1);
  assert.ok(ranked[0].matchReasons.includes("Within your typical budget"));
  assert.match(read("src/lib/publicError.ts"), /cannot read propert/);
});

// ---------------------------------------------------------------------------
// C3 social handles
// ---------------------------------------------------------------------------
test("C3: handles become the platform profile URL; URLs stay on the platform's own hosts", async () => {
  const { normalizeSocialLink } = await import("../src/lib/socialLinks.ts");
  const ok = (p, v) => { const r = normalizeSocialLink(p, v); assert.equal(r.ok, true, `${p} ${v}`); return r.url; };
  const bad = (p, v) => assert.equal(normalizeSocialLink(p, v).ok, false, `${p} ${v} should be refused`);
  assert.equal(ok("Instagram", "@testqa_salon"), "https://www.instagram.com/testqa_salon/");
  assert.equal(ok("Instagram", "salon.london"), "https://www.instagram.com/salon.london/");
  // Merge r23: an Instagram PROFILE link is stored in the same canonical form
  // as "@salon" (one value whether typed in the checklist or the editor);
  // a post link keeps its path.
  assert.equal(ok("Instagram", "instagram.com/salon"), "https://www.instagram.com/salon/");
  assert.equal(ok("Instagram", "https://m.instagram.com/salon/?hl=en"), "https://www.instagram.com/salon/");
  assert.equal(ok("Instagram", "https://www.instagram.com/p/AbC123/"), "https://www.instagram.com/p/AbC123/");
  assert.equal(ok("Instagram", "instagram.com/explore"), "https://instagram.com/explore");
  assert.equal(ok("Instagram", "http://www.instagram.com/salon/#x"), "https://www.instagram.com/salon/");
  assert.equal(ok("TikTok", "@my.salon"), "https://www.tiktok.com/@my.salon");
  assert.equal(ok("Twitter", "@salon_ldn"), "https://x.com/salon_ldn");
  assert.equal(ok("Facebook", "https://m.facebook.com/profile.php?id=123"), "https://m.facebook.com/profile.php?id=123");
  assert.equal(ok("LinkedIn", "https://www.linkedin.com/company/salon"), "https://www.linkedin.com/company/salon");
  assert.equal(ok("Custom...", "example.com/me"), "https://example.com/me");
  assert.equal(ok("Instagram", "   "), "");
  bad("Instagram", "javascript:alert(1)");
  bad("Custom...", "javascript:alert(1)");
  bad("Custom...", "data:text/html,<script>alert(1)</script>");
  bad("Instagram", "https://evil.example/instagram.com/x");
  bad("Instagram", "https://instagram.com.evil.example/x");
  bad("Instagram", "https://user:pw@instagram.com/x");
  bad("Instagram", "@bad handle");
  bad("Instagram", "@<script>");
  bad("LinkedIn", "@salon");
  bad("Instagram", "https://www.instagram.com/");
  bad("Twitter", "@waytoolonghandle_123");
});

test("C3: the profile route refuses unusable links instead of reporting success", () => {
  const route = read("src/app/api/account/business-profile/route.ts");
  assert.match(route, /normalizeSocialLink\(platform, s\.url\)/);
  assert.match(route, /code: "social_invalid"/);
  assert.match(route, /safeHttpUrl\(result\.url\)/, "stored URLs still pass the http(s) guard");
  const editor = read("src/components/BusinessProfileEditor.tsx");
  assert.match(editor, /normalizeSocialLink\(social\.platform, social\.url\)/);
  assert.match(editor, /socials: normalizedSocials/);
});

// ---------------------------------------------------------------------------
// C4 money exact to the penny
// ---------------------------------------------------------------------------
test("C4: booking amounts and client spend are computed in minor units", async () => {
  const { bookingMinor, clientSpendMinor } = await import("../src/lib/money.ts");
  assert.equal(bookingMinor({ priceMinor: 3550, price: 36 }), 3550);
  assert.equal(bookingMinor({ price: 36 }), 3600, "very old rows without price_minor fall back");
  // The tester's client: one £35.50 visit, legacy total_spent = 36.
  assert.equal(clientSpendMinor({ storedMinor: null, storedMajor: 36, bookingsMinor: 3550, bookingsCount: 1 }), 3550);
  assert.equal(clientSpendMinor({ storedMinor: 3550, storedMajor: 36, bookingsMinor: 3550, bookingsCount: 1 }), 3550);
  // Walk-in history beyond the bookings still counts.
  assert.equal(clientSpendMinor({ storedMinor: null, storedMajor: 140, bookingsMinor: 3550, bookingsCount: 1 }), 14000);
  assert.equal(clientSpendMinor({ storedMinor: 9000, storedMajor: 90, bookingsMinor: 3550, bookingsCount: 1 }), 9000);
  const { formatMoney } = await import("../src/lib/i18n/format.ts");
  assert.equal(formatMoney(3550, "GBP", { alwaysPence: true }), "£35.50");
  assert.equal(formatMoney(2300, "GBP", { alwaysPence: true }), "£23.00", "L1: one format side by side");
  assert.equal(formatMoney(2300, "EUR", { alwaysPence: true }), "€23.00");
  assert.match(formatMoney(2300, "TRY", { alwaysPence: true }), /23,00/);
});

test("C4: business figures no longer read the rounded price or whole-unit formatter", () => {
  for (const rel of ["src/components/DashboardOverview.tsx", "src/components/GrowthChannels.tsx"]) {
    const src = read(rel);
    assert.doesNotMatch(src, /b\.price \|\| 0/, rel);
    assert.doesNotMatch(src, /wholeUnits: true/, rel);
    assert.match(src, /bookingMinor\(b\)/, rel);
  }
  const clients = read("src/lib/clientsServer.ts");
  assert.doesNotMatch(clients, /Math\.round\(Number\(booking\.price\) \|\| 0\)/);
  assert.match(clients, /total_spent_minor/);
  assert.match(read("src/lib/crm/crmServer.ts"), /clientSpendMinor\(/);
  assert.match(read("src/lib/bookings.ts"), /Number\(row\.price_minor\) \/ 100/);
  const mig = read("supabase/migrations/0060_client_spend_minor_units.sql");
  assert.match(mig, /add column if not exists total_spent_minor bigint;/);
  assert.doesNotMatch(mig, /\b(drop|delete|truncate)\b/i);
  const backfill = read("supabase/migrations/0061_backfill_client_spend_minor.sql");
  assert.match(backfill, /total_spent_minor is null/);
  assert.match(backfill, /rounded_major = c\.total_spent/, "only rows the bookings explain exactly");
});

// ---------------------------------------------------------------------------
// C5 job posting limits
// ---------------------------------------------------------------------------
test("C5: the daily cap counts created jobs and says when posting reopens", async () => {
  const jobs = await import("../src/lib/jobs.ts");
  const now = Date.parse("2026-11-29T12:00:00Z");
  const h = 60 * 60 * 1000;
  assert.equal(jobs.JOB_POSTS_PER_DAY, 5);
  assert.deepEqual(jobs.jobDailyCap([], now), { allowed: true });
  assert.deepEqual(jobs.jobDailyCap([now - h, now - 2 * h, now - 3 * h, now - 4 * h], now), { allowed: true });
  const five = [now - 23 * h, now - 10 * h, now - 5 * h, now - 2 * h, now - h];
  // Verify later composes with C5: the SAME created-jobs count, limit 2 while
  // unverified (UNVERIFIED_LIMITS.jobPostsPerDay), retry when the older of
  // the two leaves the window.
  assert.deepEqual(jobs.jobDailyCap([now - h], now, 2), { allowed: true });
  assert.deepEqual(jobs.jobDailyCap([now - 20 * h, now - h], now, 2), { allowed: false, retryAtMs: now - 20 * h + jobs.JOB_POST_WINDOW_MS });
  assert.deepEqual(jobs.jobDailyCap(five, now), { allowed: false, retryAtMs: now - 23 * h + jobs.JOB_POST_WINDOW_MS });
  // Older than 24h does not count.
  assert.deepEqual(jobs.jobDailyCap([now - 25 * h, ...five.slice(1)], now), { allowed: true });
  assert.match(jobs.formatJobRetryAt(now + h, "en"), /13:00/);
  assert.match(jobs.formatJobRetryAt(now + h, "tr"), /13:00/);
});

test("C5: all form problems are reported at once; validateJobInput still reports the first", async () => {
  const jobs = await import("../src/lib/jobs.ts");
  const options = { today: "2026-11-29", photoFolder: "0".repeat(32) };
  const problems = jobs.listJobInputProblems({ description: "short", wantedDate: "2026-11-01", country: "GB", city: "London", locationType: "salon" }, options);
  assert.deepEqual(problems, ["category", "description", "when", "timeOfDay"]);
  const first = jobs.validateJobInput({ description: "short" }, options);
  assert.equal(first.ok, false);
  assert.equal(first.field, "category");
  const good = jobs.validateJobInput({ category: jobs.JOB_CATEGORIES[0], description: "A valid description here", flexible: true, country: "GB", city: "London", locationType: "home" }, options);
  assert.equal(good.ok, true);
});

test("C5: both post routes validate before the cap, and the cap is not an attempt counter", () => {
  for (const rel of ["src/app/api/jobs/route.ts", "src/app/api/jobs/draft/submit/route.ts"]) {
    const src = read(rel);
    assert.doesNotMatch(src, /job-post:\$\{user\.uid\}`, 5/, `${rel}: the old pre-validation 5/24h attempt limiter is gone`);
    const validate = src.indexOf("validateJobInput(");
    const cap = src.indexOf("checkJobDailyCap(admin, user.uid");
    assert.ok(validate > 0 && cap > validate, `${rel}: validation runs before the cap`);
    // Verify later's per-IP cap is counted after validation and the cap too.
    const ip = src.indexOf("jobPostUnverifiedIpLimit(request, t)");
    assert.ok(ip > cap, `${rel}: per-IP cap after the per-account cap`);
  }
  const limits = read("src/lib/jobPostLimits.ts");
  assert.match(limits, /job-post-attempt:\$\{uid\}`, JOB_POST_ATTEMPTS_PER_HOUR, 60 \* 60 \* 1000/);
  assert.match(limits, /"Retry-After"/);
  assert.match(read("src/components/jobs/JobForm.tsx"), /listJobInputProblems\(/);
});

// ---------------------------------------------------------------------------
// C6 / L16 CRM client panel
// ---------------------------------------------------------------------------
test("C6: client panel is a closable full-screen sheet on phones; L16 View profile always visible", () => {
  const src = read("src/components/ClientsManager.tsx");
  assert.match(src, /role="dialog"/);
  assert.match(src, /aria-modal="true"/);
  assert.match(src, /fixed inset-0 sm:inset-auto/);
  assert.match(src, /h-\[100dvh\]/);
  // Close sits on the name row as a non-shrinking button; actions wrap below.
  assert.match(src, /className="shrink-0 flex h-11 w-11[^"]*"/);
  assert.match(src, /mt-4 flex flex-wrap gap-2/);
  assert.match(src, /event\.key === "Escape"/);
  assert.match(src, /addEventListener\("popstate", onPop\)/);
  assert.doesNotMatch(src, /md:opacity-0 md:group-hover:opacity-100/, "View profile must not be hidden until hover");
});

// ---------------------------------------------------------------------------
// H4 primary category
// ---------------------------------------------------------------------------
test("H4: the owner's chosen category wins over the cheapest service's", async () => {
  const { chosenPrimaryCategory } = await import("../src/lib/businessCategory.ts");
  // The catalogue sync rewrote primaryCategory to "Nails"; the owner chose Hair Styling.
  assert.equal(chosenPrimaryCategory({ primaryCategory: "Nails", ownerPrimaryCategory: "Hair Styling" }), "Hair Styling");
  assert.equal(chosenPrimaryCategory({ primaryCategory: "Nails", signupCategories: ["Hair Styling", "Nails"] }), "Hair Styling");
  assert.equal(chosenPrimaryCategory({ primaryCategory: "Nails" }), "Nails");
  assert.equal(chosenPrimaryCategory({}, "Makeup"), "Makeup");
  assert.equal(chosenPrimaryCategory(null), "Beauty");
  const route = read("src/app/api/businesses/route.ts");
  assert.match(route, /primaryCategory: chosenPrimaryCategory\(extra\)/);
  assert.match(read("src/lib/businessMapping.ts"), /chosenPrimaryCategory\(extra, services\[0\]\?\.category\)/);
  assert.match(read("src/app/api/account/business-profile/route.ts"), /extraPatch\.ownerPrimaryCategory = /);
  assert.doesNotMatch(read("src/lib/servicesServer.ts"), /ownerPrimaryCategory/, "the catalogue sync never writes the owner's choice");
});

// ---------------------------------------------------------------------------
// H1 owner stays bookable; "any available"; staff hours follow the business
// ---------------------------------------------------------------------------
test("H1: staff hours follow the business unless set as their own", async () => {
  const team = await import("../src/lib/bookableTeam.ts");
  const hours = [{ day: "Friday", open: "10:00", close: "16:00", isWorking: true }];
  assert.equal(team.staffHoursMode({ hoursMode: "business", hours }), "business");
  assert.equal(team.effectiveStaffHours({ hoursMode: "business", hours }), undefined, "undefined = use the business's hours");
  assert.deepEqual(team.effectiveStaffHours({ hoursMode: "custom", hours }), hours);
  // Before the setting: copied hours are kept as their own; none = business.
  assert.equal(team.staffHoursMode({ hours }), "custom");
  assert.equal(team.staffHoursMode({}), "business");
  assert.equal(team.ownerTakesAppointments({}), true, "on by default");
  assert.equal(team.ownerTakesAppointments({ ownerTakesAppointments: false }), false);
});

test("H1: 'Any available professional' appears for two or more interchangeable people", async () => {
  const { withAnyAvailable, ANY_AVAILABLE_ID } = await import("../src/lib/bookableTeam.ts");
  const svc = { id: "s1", price: 35.5, duration: 45 };
  const owner = { staff: { id: "biz", name: "Ayşe" }, serviceDetails: svc };
  const stylist = { staff: { id: "st1", name: "Gülşah" }, serviceDetails: svc };
  assert.equal(withAnyAvailable([owner]).length, 1, "one person: no 'any' entry");
  const listed = withAnyAvailable([owner, stylist]);
  assert.equal(listed.length, 3);
  assert.equal(listed[0].staff.id, ANY_AVAILABLE_ID);
  assert.deepEqual(listed[0].staff.pool.map((p) => p.id), ["biz", "st1"]);
  // Different price: not interchangeable, no 'any'.
  assert.equal(withAnyAvailable([owner, { ...stylist, serviceDetails: { ...svc, price: 50 } }]).length, 2);
});

test("H1: the public team keeps the owner; the dialog books a real person; schedules respect the mode", () => {
  const route = read("src/app/api/businesses/route.ts");
  assert.match(route, /\[\.\.\.ownerEntry, \.\.\.listedStaff\]/);
  assert.match(route, /ownerTakesAppointments\(/);
  assert.match(route, /hours: effectiveStaffHours\(staffExtra\) \?\? \[\]/);
  // The owner is shown by first name only.
  assert.match(route, /resolveOwnerName\(/);
  assert.match(route, /\.firstName;/);
  const modal = read("src/components/BookingModal.tsx");
  assert.match(modal, /staffId: String\(bookedWith\.id\)/);
  assert.doesNotMatch(modal, /staffId: String\(staff\.id\),\n\s+staffName: staff\.name,\n\s+serviceId/);
  assert.match(read("src/lib/staffScheduleServer.ts"), /effectiveStaffHours<DayHours>/);
  assert.match(read("src/app/api/account/business-settings/route.ts"), /"ownerTakesAppointments"/);
  assert.match(read("src/app/api/invite-staff/route.ts"), /prefill\.hoursMode = body\.hoursMode === 'custom' \? 'custom' : 'business'/);
});

// ---------------------------------------------------------------------------
// H2 hours validation
// ---------------------------------------------------------------------------
test("H2: closing must be after opening on open days, for business and staff hours", async () => {
  const { hoursProblems } = await import("../src/lib/hoursValidation.ts");
  assert.deepEqual(hoursProblems([{ day: "Friday", open: "18:00", close: "09:00", isClosed: false }], "isClosed"), [{ day: "Friday", reason: "order" }]);
  assert.deepEqual(hoursProblems([{ day: "Friday", open: "09:00", close: "09:00" }], "isClosed"), [{ day: "Friday", reason: "order" }]);
  assert.deepEqual(hoursProblems([{ day: "Friday", open: "18:00", close: "09:00", isClosed: true }], "isClosed"), [], "closed days are ignored");
  assert.deepEqual(hoursProblems([{ day: "Friday", open: "9am", close: "17:00" }], "isClosed"), [{ day: "Friday", reason: "format" }]);
  assert.deepEqual(hoursProblems([{ day: "Monday", open: "09:00", close: "23:59" }], "isClosed"), []);
  assert.deepEqual(hoursProblems([{ day: "Monday", open: "18:00", close: "09:00", isWorking: true }], "isWorking"), [{ day: "Monday", reason: "order" }]);
  assert.deepEqual(hoursProblems([{ day: "Monday", open: "18:00", close: "09:00", isWorking: false }], "isWorking"), []);
  // The booking engine has no overnight ranges, which is why they are refused.
  assert.match(read("src/lib/availability.ts"), /closeMinutes <= openMinutes/);
  for (const rel of ["src/app/api/account/business-profile/route.ts", "src/app/api/staff/route.ts", "src/app/api/staff/self/route.ts", "src/app/api/invite-staff/route.ts"]) {
    assert.match(read(rel), /hoursProblems\(/, rel);
    assert.match(read(rel), /code: ["']hours_invalid["']/, rel);
  }
  assert.match(read("src/components/BusinessProfileEditor.tsx"), /hoursProblems\(profile\.hours, "isClosed"\)/);
  assert.match(read("src/components/StaffProfileEditor.tsx"), /hoursProblems\(formData\.hours, "isWorking"\)/);
});

// ---------------------------------------------------------------------------
// H3 outcomes only from the start time, with confirmation
// ---------------------------------------------------------------------------
test("H3: Completed and No-show are refused before the appointment starts", async () => {
  const { outcomeAllowedNow } = await import("../src/lib/bookingRules.ts");
  const now = Date.parse("2026-11-29T12:00:00Z");
  const future = now + 2 * 24 * 60 * 60 * 1000;
  assert.equal(outcomeAllowedNow("completed", future, now), false);
  assert.equal(outcomeAllowedNow("no_show", future, now), false);
  assert.equal(outcomeAllowedNow("completed", now, now), true, "allowed from the start time");
  assert.equal(outcomeAllowedNow("completed", now - 1, now), true);
  assert.equal(outcomeAllowedNow("cancelled", future, now), true);
  assert.equal(outcomeAllowedNow("completed", "nonsense", now), false);
  const route = read("src/app/api/bookings/route.ts");
  const guard = route.indexOf("if (!outcomeAllowedNow(status, booking.start_ms))");
  const write = route.indexOf('.update({ status, ...(status === "cancelled"');
  const loyalty = route.indexOf("award_loyalty_points");
  assert.ok(guard > 0 && guard < write && write < loyalty, "the guard runs before the status write and the loyalty award");
  assert.match(read("src/app/api/reviews/route.ts"), /\.lte\("start_ms", Date\.now\(\)\)/);
  const calendar = read("src/components/BookingCalendar.tsx");
  assert.match(calendar, /<ConfirmDialog/);
  assert.match(calendar, /onClick=\{\(\) => askStatusChange\("completed"\)\}/);
  assert.match(calendar, /onClick=\{\(\) => askStatusChange\("cancelled"\)\}/);
  assert.match(calendar, /disabled=\{saving \|\| outcomeTooEarly\}/);
});

// ---------------------------------------------------------------------------
// H5 service price / duration
// ---------------------------------------------------------------------------
test("H5: bad prices and lengths are refused, not coerced; 0 only when marked free", async () => {
  const v = await import("../src/lib/serviceValidation.ts");
  assert.equal(v.servicePriceProblem(-500, false), "invalid");
  assert.equal(v.servicePriceProblem(0, false), "zero");
  assert.equal(v.servicePriceProblem(0, true), null);
  assert.equal(v.servicePriceProblem(3550, false), null);
  assert.equal(v.servicePriceProblem(35.5, false), "invalid", "minor units must be whole");
  assert.equal(v.servicePriceProblem(undefined, false), "invalid");
  assert.equal(v.serviceDurationProblem(0), "invalid");
  assert.equal(v.serviceDurationProblem(4), "invalid");
  assert.equal(v.serviceDurationProblem(5), null);
  assert.equal(v.serviceDurationProblem(721), "invalid");
  assert.equal(v.serviceDurationProblem(null), "invalid");
  assert.equal(v.priceInputToMinor("35.50"), 3550);
  assert.equal(v.priceInputToMinor("35,5"), 3550);
  assert.ok(Number.isNaN(v.priceInputToMinor("-5")));
  assert.ok(Number.isNaN(v.priceInputToMinor("")));
  assert.ok(Number.isNaN(v.priceInputToMinor("1.234")));
  const route = read("src/app/api/services/route.ts");
  assert.match(route, /serviceValueErrors\(body, t, \{ price: true, duration: true \}\)/, "POST checks both");
  assert.match(route, /code: "service_invalid"/);
  assert.match(read("src/components/ServiceCatalogue.tsx"), /servicePriceProblem\(priceMinor, draft\.free === true\)/);
  assert.match(read("src/lib/staffCatalogueSync.ts"), /free: priceMinor === 0/);
});

// ---------------------------------------------------------------------------
// H6 install prompt never covers actions or dialogs
// ---------------------------------------------------------------------------
test("H6: install prompt steps aside for dialogs, account screens, and shows at most weekly", () => {
  const src = read("src/components/InstallPrompt.tsx");
  // r27 added the confirm-email banner and "Is this you?" to the list.
  assert.match(src, /OVERLAY_SELECTOR = '\[role="dialog"\], \[aria-modal="true"\], \[data-sheet-open\], \.fixed\.inset-0, \[data-delight\][^']*'/);
  assert.match(src, /new MutationObserver\(schedule\)/);
  for (const path of ["/dashboard", "/customer/jobs/new", "/business/start", "/checkout", "/book", "/customer/onboarding"]) {
    assert.ok(src.includes(`"${path}"`), `${path} excluded`);
  }
  assert.match(src, /pathname === "\/customer" \|\|/);
  assert.match(src, /get\("tab"\) === "settings"/, "not on the settings tab with Delete my account");
  assert.match(src, /SHOW_EVERY_DAYS = 7/);
  assert.match(src, /writeStored\(SHOWN_KEY, String\(Date\.now\(\)\)\)/);
  // r27: on phones in the page flow (not fixed, so it covers nothing - fixed
  // to the top it sat over the header and the confirm-email banner); the
  // corner card from sm up, under dialogs.
  assert.match(src, /className="relative mx-3 mb-6 mt-2 sm:fixed[^"]*z-40/);
  assert.doesNotMatch(src, /z-\[60\]/);
});

// ---------------------------------------------------------------------------
// H7 / L13 offers wizard
// ---------------------------------------------------------------------------
test("H7: offers are locked up front on plans without them; errors are shown, never alert()ed", async () => {
  const plans = await import("../src/lib/plans.ts");
  assert.equal(plans.canCreateOffers("free"), false, "Bronze (free) has no offers");
  assert.equal(plans.firstPlanWithOffers(), "small");
  const { pricingModelForCountry } = await import("../src/lib/pricingModel.ts");
  assert.deepEqual(pricingModelForCountry("TR").planIds, ["free", "small", "big"], "Turkey: the same plans, so the same upgrade prompt");
  const src = read("src/components/OffersManager.tsx");
  assert.doesNotMatch(src, /\balert\(/, "no alert() anywhere in the offers tab");
  assert.match(src, /canCreateOffers\(String\(payload\?\.plan \|\| "free"\)\)/);
  assert.match(src, /offerAccess\?\.allowed === false \?/);
  assert.match(src, /offerAccess\?\.allowed === true && <p className="text-sm text-gray-500">\{t\("offers\.reviewNote"\)\}<\/p>/, "'included in your plan' only when it is");
  assert.match(src, /setWizardError\(error instanceof Error \? error\.message : t\("offers\.error\.saveFailed"\)\)/, "a 403 on Publish is shown in the wizard");
  assert.match(src, /if \(error\) \{ setWizardError\(error\); return; \}/, "L13: Continue with an empty price says why");
});

// ---------------------------------------------------------------------------
// H8 hidden test businesses
// ---------------------------------------------------------------------------
test("H8: only flagged records or a TEST/E2E/QA name prefix hide a business", async () => {
  const { isPublishedBusinessRow, isTestBusinessRow, publicHiddenReason } = await import("../src/lib/publicDataSafety.mjs");
  const row = (business_name, extra = {}) => ({ business_name, listing_status: "published", trust_state: "verified", extra });
  for (const name of ["Demo Hair", "Seed Beauty", "Test Salon", "Qamar Beauty", "Phase 2 Nails", "Fixture Lashes", "Güzellik QA Lab"]) {
    assert.equal(isPublishedBusinessRow(row(name), true), true, `${name} is a real name`);
  }
  for (const name of ["TEST QA Güzellik Salonu", "TEST", "E2E-1234", "QA: run 4", "[demo] Nails", "[TEST] Hair"]) {
    assert.equal(isPublishedBusinessRow(row(name), true), false, `${name} is a test record`);
  }
  // The seed / test-account scripts' explicit flag keeps "Demo Hair Studio" hidden.
  assert.equal(isPublishedBusinessRow(row("Demo Hair Studio", { isTestAccount: true }), true), false);
  assert.equal(isTestBusinessRow(row("Luxe", { isTest: true })), true);
  // Development keeps fixtures visible, as before.
  assert.equal(isPublishedBusinessRow(row("TEST Salon"), false), true);
  assert.equal(publicHiddenReason(row("TEST Salon"), true), "test");
  assert.equal(publicHiddenReason({ ...row("Luxe"), listing_status: "draft" }, true), "draft");
  assert.equal(publicHiddenReason(row("Luxe"), true), null);
  // Callers select `extra` so the flag can apply.
  assert.match(read("src/lib/bookingServer.ts"), /BOOKABLE_BUSINESS_COLUMNS = "[^"]*, extra"/);
  assert.match(read("src/app/api/businesses/route.ts"), /publicHiddenReason\(row\) === "test"/);
});

// ---------------------------------------------------------------------------
// H9 Turkish-aware search
// ---------------------------------------------------------------------------
test("H9: search folds Turkish letters, dotted/dotless i, case and accents", async () => {
  const { foldForSearch, searchIncludes, searchEquals } = await import("../src/lib/textSearch.ts");
  const name = "TEST QA1 Güzellik Salonu İstanbul Çiçeği";
  for (const query of ["güzellik", "guzellik", "GÜZELLİK", "GUZELLIK", "istanbul", "İSTANBUL", "ISTANBUL", "ıstanbul", "cicegi", "ÇİÇEĞİ", "salonu istanbul", "GUZELLIK istanbul", "istanbul guzellik"]) {
    assert.ok(searchIncludes(name, query), query);
  }
  assert.equal(foldForSearch("Işıl Şahin Öztürk"), "isil sahin ozturk");
  assert.equal(foldForSearch("Café  Crème"), "cafe creme");
  assert.ok(searchEquals("Istanbul", "İstanbul"));
  assert.ok(searchEquals("Izmir", "İzmir"));
  assert.ok(!searchIncludes(name, "ankara"));
  assert.ok(searchIncludes(name, "  "), "an empty query matches everything");
  assert.ok(!searchIncludes(name, "guzellik ankara"), "every word must match");
  assert.match(read("src/app/discover/page.tsx"), /searchIncludes\(\[business\.name, business\.city, business\.area, business\.borough, business\.primaryCategory, business\.otherCategory, \.\.\.business\.customCategories, \.\.\.business\.serviceCategories\]\.join\(" "\), businessText\)/);
  assert.match(read("src/components/ClientsManager.tsx"), /searchIncludes\(c\.name, searchTerm\)/);
});

// ---------------------------------------------------------------------------
// M1 / M2 / M11 phones, names, CRM source and renames
// ---------------------------------------------------------------------------
test("M1/M2/M11: one canonical phone form outside sign-up; trimmed names; manual source; renames follow", async () => {
  const { canonicalPhone } = await import("../src/lib/accountIdentity.ts");
  for (const typed of ["+44 7700 900456", "07700 900456", "+447700900456", "0044 7700 900456"]) {
    assert.equal(canonicalPhone(typed), "+447700900456", typed);
  }
  assert.equal(canonicalPhone("0532 123 45 67", "TR"), "+905321234567", "read in the business's country");
  const profile = read("src/components/ProfilePage.tsx");
  assert.match(profile, /canonicalPhone\(\/\^\(\\\+\|00\)\/\.test\(typed\) \? typed : securityPhone\.formattedPhone\(\)\)/);
  const clients = read("src/components/ClientsManager.tsx");
  assert.match(clients, /name: newClient\.name\.trim\(\)\.replace\(\/\\s\+\/g, " "\)/);
  assert.match(clients, /phone: canonicalPhone\(newClient\.phone, country\) \|\| newClient\.phone\.trim\(\)/);
  const route = read("src/app/api/bookings/route.ts");
  assert.match(route, /: contactPhone\(data\.customerPhone, /);
  assert.match(route, /syncClientContactFromBooking\(admin, booking as Record<string, unknown>/);
  const server = read("src/lib/clientsServer.ts");
  assert.match(server, /source: isCustomerCreated\(booking\) \? "Online" : "Manual"/);
});

// ---------------------------------------------------------------------------
// M3 what the business was asked for is shown publicly
// ---------------------------------------------------------------------------
test("M3: cancellation policy, deposits, languages, accessibility, qualifications and published email are shown", () => {
  const api = read("src/app/api/businesses/route.ts");
  assert.match(api, /policies: \{\r?\n\s+cancellation:/);
  assert.match(api, /qualificationsSummary: String\(extra\.qualificationsSummary/);
  assert.match(api, /email: extra\.publishEmail === true \?/, "email only when the owner ticked show publicly");
  const page = read("src/app/business/[id]/BusinessProfileClient.tsx");
  for (const key of ["profile.cancellationPolicy", "profile.depositPolicy", "profile.languages", "profile.accessibility", "profile.qualifications", "profile.emailLabel"]) {
    assert.ok(page.includes(`t("${key}")`), key);
  }
  // r54 E6: the custom text (customPolicy) plus the enforced notice line.
  assert.match(read("src/components/BookingModal.tsx"), /\{customPolicy\}<\/p>/, "readable where the customer agrees to it");
  for (const rel of ["src/app/business/[id]/BusinessProfileClient.tsx", "src/app/book/[businessId]/page.tsx", "src/app/embed/book/[businessId]/page.tsx"]) {
    assert.match(read(rel), /cancellationPolicy=\{/, rel);
  }
});

// ---------------------------------------------------------------------------
// M4 / M5 / M6
// ---------------------------------------------------------------------------
test("M4: reschedule says up front when the notice period rules it out", () => {
  // r51 (N1): the same number the server enforces (profile setting or set-up preset).
  assert.match(read("src/app/api/businesses/route.ts"), /noticeDays: cancellationNoticeDays\(extra\)/);
  const src = read("src/components/MyBookings.tsx");
  assert.match(src, /tooLateToMove = noticeDays > 0 && booking\.start - nowMs < noticeDays \* 24 \* 60 \* 60 \* 1000/);
  assert.match(src, /\{tooLateToMove \? \(/);
  // The server keeps the same rule.
  assert.match(read("src/app/api/bookings/route.ts"), /bookings\.noticeReschedule/);
});

test("M5: time off over booked appointments lists them and needs confirmation", () => {
  const route = read("src/app/api/staff/time-off/route.ts");
  const ask = route.indexOf('if (clashList.length > 0 && body.confirmOverlap !== true)');
  const insert = route.indexOf('.from("staff_time_off")\n      .insert(');
  assert.ok(ask > 0 && insert > ask, "asked before anything is saved");
  assert.match(route, /code: "bookings_overlap", existingBookings: clashList/);
  const ui = read("src/components/TimeOffManager.tsx");
  assert.match(ui, /result\.code === "bookings_overlap"/);
  assert.match(ui, /void submit\(true\)/);
});

test("M6: a discount code cannot be created with a past end date; the list shows expiry", () => {
  const route = read("src/app/api/promotions/route.ts");
  assert.match(route, /row\.expires_at !== null && !\(row\.expires_at > Date\.now\(\)\)/);
  assert.match(route, /code: "past_expiry"/);
  const ui = read("src/components/DiscountsManager.tsx");
  assert.match(ui, /t\("discountStatus\.expired"\)/);
  assert.match(ui, /t\("discount\.expiresOn"/);
  assert.doesNotMatch(ui, /\balert\(/);
});

// ---------------------------------------------------------------------------
// M7 / M9 / L3
// ---------------------------------------------------------------------------
test("M7: Download my data includes posted jobs and the quotes on them", () => {
  const src = read("src/app/api/account/export/route.ts");
  assert.match(src, /jobs: await rowsWhere\(admin, "job_posts", "customer_id", uid\)/);
  assert.match(src, /\.from\("job_bids"\)\.select\("\*"\)\.in\("job_id", jobIds\)/);
});

test("M9: review text is kept as typed; reviewers shown as nickname or first name + initial", async () => {
  const { publicReviewerName } = await import("../src/lib/reviewerName.ts");
  assert.equal(publicReviewerName("Çağla Öztürk-Şımşek"), "Çağla Ö.");
  assert.equal(publicReviewerName("Ayşe Nur İnce"), "Ayşe İ.");
  assert.equal(publicReviewerName("ipek ılgaz"), "ipek I.", "Turkish-aware capital of ı");
  assert.equal(publicReviewerName("Çağla Öztürk", "Çağlacım"), "Çağlacım");
  assert.equal(publicReviewerName("Mononym"), "Mononym");
  assert.equal(publicReviewerName(""), "");
  const section = read("src/components/ReviewsSection.tsx");
  assert.doesNotMatch(section, /sanitizeText\(comment/, "'service > expected' is no longer altered");
  assert.match(read("src/app/api/reviews/route.ts"), /publicReviewerName\(user\.profile\.displayName, user\.profile\.nickname\)/);
  const dash = read("src/app/customer/dashboard/page.tsx");
  assert.match(dash, /#reviews`\}/, "My Reviews links to the business's review form");
  assert.match(read("src/app/business/[id]/BusinessProfileClient.tsx"), /id="reviews"/);
});

test("L3: ?tab=profile opens settings; heading is sentence case", async () => {
  const dash = read("src/app/customer/dashboard/page.tsx");
  // r29: the tab list and this rule moved to src/lib/dashboardNav.ts (shared with the menu tests).
  assert.match(dash, /resolveCustomerTab\(searchParams\.get\("tab"\)\)/);
  const { resolveCustomerTab } = await import("../src/lib/dashboardNav.ts");
  assert.equal(resolveCustomerTab("profile"), "settings");
  assert.equal(resolveCustomerTab("nonsense"), "overview");
  assert.doesNotMatch(dash, /font-bold capitalize/);
  const { customerMessages } = await import("../src/lib/i18n/messages/customer.ts");
  assert.equal(customerMessages.en["dashboard.tab.settings"], "Profile and settings");
});

// ---------------------------------------------------------------------------
// Low items
// ---------------------------------------------------------------------------
test("L2/L4/L5/L6/L12/L14: copy and links say what actually happens", async () => {
  const { customerMessages } = await import("../src/lib/i18n/messages/customer.ts");
  assert.notEqual(customerMessages.en["delete.confirm"], "Delete item");
  assert.doesNotMatch(customerMessages.en["profile.phone.subtitle"], /only ever contact you by email/);
  assert.match(read("src/components/ProfilePage.tsx"), /setAccountDeleted\(true\)/);
  assert.match(read("src/app/api/staff-invites/route.ts"), /select\("business_name"\)\.eq\("id", row\.business_id\)/);
  assert.match(read("src/components/jobs/CustomerJobs.tsx"), /t\(open \? "jobs\.detail\.noBids" : "jobs\.detail\.noBidsClosed"\)/);
  const { jobsMessages } = await import("../src/lib/i18n/messages/jobs.ts");
  assert.doesNotMatch(jobsMessages.en["jobs.api.invalid.budget"], /whole amounts/);
  for (const rel of ["src/app/salons/page.tsx", "src/app/professionals/page.tsx", "src/app/services/page.tsx", "src/app/offers/page.tsx"]) {
    assert.match(read(rel), /secondaryHref="\/customer\?mode=register"/, rel);
  }
});

test("L8: WhatsApp only for mobile numbers; the map query does not repeat the postcode", async () => {
  const { whatsappChatUrl } = await import("../src/lib/whatsapp.ts");
  assert.equal(whatsappChatUrl("020 7946 0123", "x"), "", "UK landline: no WhatsApp");
  assert.equal(whatsappChatUrl("07700 900123", "x"), "https://wa.me/447700900123?text=x");
  assert.equal(whatsappChatUrl("0212 123 45 67", "x", "TR"), "", "Istanbul landline");
  assert.equal(whatsappChatUrl("0532 123 45 67", "x", "TR"), "https://wa.me/905321234567?text=x");
  assert.match(read("src/app/business/[id]/BusinessProfileClient.tsx"), /squash\(addr\)\.includes\(squash\(code\)\) \? addr/);
});

test("L9/L10/L15: calendar defaults, labels, postcode notice, shift badge, retention", () => {
  const cal = read("src/components/BookingCalendar.tsx");
  assert.match(cal, /openAddModal\(viewed < todayStr \? todayStr : viewed\)/);
  assert.match(cal, /aria-label=\{t\(view === "month" \? "calendar\.prevMonth"/);
  assert.match(read("src/components/ProfilePage.tsx"), /profile\.location\.postcodesCleared/);
  assert.match(read("src/app/staff/dashboard/page.tsx"), /shiftToday === "on" &&/);
  assert.match(read("src/components/GrowthChannels.tsx"), /b\.status !== "completed"/);
});
