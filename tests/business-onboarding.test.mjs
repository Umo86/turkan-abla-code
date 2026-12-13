import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  BUSINESS_ONBOARDING_SCHEMA_VERSION,
  BUSINESS_STEPS,
  SKIPPABLE_STEPS,
  applyPlan,
  mapLegacyStep,
  nextOnboardingState,
  planBusinessStep,
  resumeStep,
  stepFromParam,
  stepNumber,
  travelRadiusOptions,
  CATEGORY_GROUPS,
} from "../src/lib/businessOnboarding.ts";
import { cleanMobileWithCallingCode, callingCodeForCountry } from "../src/lib/businessFields.ts";
import { serviceCategories } from "../src/lib/constants.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const NOW = 1_764_000_000_000;
const profile = (country = "GB") => ({ country, displayName: "Ayşe Yılmaz", email: "ayse@example.com", phoneNumber: "+447911123456" });
const row = (overrides = {}) => ({
  business_name: "Ayşe Hair",
  matching_profile: { country: "GB", services: [], deliveryModes: ["physical"], serviceRadiusKm: 15 },
  extra: { businessKind: "salon" },
  settings: {},
  hours: [],
  listing_status: "draft",
  ...overrides,
});
const plan = (step, data, { business = row(), country = "GB", skip = false } = {}) =>
  planBusinessStep(step, data, skip, "owner-1", { business, profile: profile(country), now: NOW });

// ------------------------------------------------------------------ the contract

test("six named steps; where and hours can be skipped; schema version 2", () => {
  assert.equal(BUSINESS_ONBOARDING_SCHEMA_VERSION, 2);
  assert.deepEqual([...BUSINESS_STEPS], ["account", "business", "offer", "where", "hours", "payments"]);
  assert.deepEqual([...SKIPPABLE_STEPS], ["where", "hours"]);
  assert.equal(stepNumber("offer"), 3);
  assert.equal(stepFromParam("3"), "offer");
  assert.equal(stepFromParam("hours"), "hours");
  assert.equal(stepFromParam("6"), "payments");
  assert.equal(stepFromParam("9"), null);
  assert.equal(stepFromParam("<script>"), null);
});

test("every sign-up category chip is a real stored category, each exactly once", () => {
  const chips = CATEGORY_GROUPS.flatMap((group) => group.categories);
  assert.equal(new Set(chips).size, chips.length);
  assert.deepEqual([...chips].sort(), [...serviceCategories].sort());
});

test("a step that is not skippable cannot be skipped", () => {
  assert.equal(plan("business", {}, { skip: true }).ok, false);
  assert.equal(plan("offer", {}, { skip: true }).ok, false);
});

test("steps after 2 need the business row first", () => {
  const result = plan("offer", { categories: ["Nails"], audience: "everyone" }, { business: null });
  assert.equal(result.ok, false);
  assert.equal(result.code, "business_first");
});

// ------------------------------------------------------------------ step 2

test("step 2: name, kind and team size are required; 'Other' needs words", () => {
  const empty = plan("business", {}, { business: null });
  assert.deepEqual(empty.errors, { businessName: "required", businessKind: "required", teamSize: "required" });
  const other = plan("business", { businessName: "Studio", businessKind: "other", businessKindOther: "x", teamSize: "solo" }, { business: null });
  assert.deepEqual(other.errors, { businessKindOther: "too_short" });
  assert.equal(plan("business", { businessName: "A", businessKind: "salon", teamSize: "solo" }, { business: null }).errors.businessName, "too_short");
});

test("step 2 first save makes a DRAFT row with default hours and the sign-up country", () => {
  const result = plan("business", { businessName: "Ayşe Güzellik", businessKind: "home", teamSize: "solo" }, { business: null, country: "TR" });
  assert.equal(result.ok, true);
  const insert = result.plan.insert;
  assert.equal(insert.listing_status, "draft");
  assert.equal(insert.trust_state, "contact_pending");
  assert.equal(insert.matching_profile.country, "TR");
  assert.equal(insert.matching_profile.currency, "TRY");
  assert.equal(insert.hours.filter((day) => !day.isClosed).length, 6);
  assert.equal(result.plan.settings.soloOperator, true, "'Just me' replaces the old 'I work alone' task");
  assert.equal(result.plan.extra.publishAddress, false, "a home address is hidden by default");
  const salon = plan("business", { businessName: "Ayşe Hair", businessKind: "salon", teamSize: "small" }, { business: null });
  assert.equal(salon.plan.extra.publishAddress, true);
  assert.equal(salon.plan.settings.soloOperator, false);
});

test("a save never sets listing status, trust state or country on an existing row", () => {
  const steps = [
    ["business", { businessName: "Ayşe Hair", businessKind: "salon", teamSize: "solo" }],
    ["offer", { categories: ["Nails"], audience: "everyone" }],
    ["where", { addressLine: "Moda Caddesi 1", city: "İstanbul", localArea: "Kadıköy" }],
    ["hours", { hours: [{ day: "Monday", open: "09:00", close: "17:00", isClosed: false }] }],
  ];
  for (const [step, data] of steps) {
    const result = plan(step, data, { business: row({ listing_status: "published", matching_profile: { country: "TR", services: [] } }) });
    assert.equal(result.ok, true, step);
    const update = applyPlan(row({ matching_profile: { country: "TR", services: [] } }), result.plan);
    assert.equal(result.plan.insert, null);
    assert.ok(!("listing_status" in update), `${step} must not touch listing_status`);
    assert.ok(!("trust_state" in update), `${step} must not touch trust_state`);
    if (update.matching_profile) assert.equal(update.matching_profile.country, "TR", `${step} keeps the stored country`);
  }
});

test("a submitted country is ignored, so TR -> GB (or back) is impossible through onboarding", () => {
  const result = plan("where", { country: "GB", matchingProfile: { country: "GB" }, city: "İstanbul", localArea: "Kadıköy", addressLine: "Moda Cad. 1" }, {
    business: row({ matching_profile: { country: "TR", services: [] }, extra: { businessKind: "salon" } }),
  });
  assert.equal(result.ok, true);
  assert.equal(applyPlan(row({ matching_profile: { country: "TR" } }), result.plan).matching_profile.country, "TR");
});

// ------------------------------------------------------------------ step 3

test("step 3: at least one real category, who you serve, 'Other' text", () => {
  assert.deepEqual(plan("offer", {}).errors, { categories: "required", audience: "required" });
  assert.deepEqual(plan("offer", { categories: ["Not a category"], audience: "everyone" }).errors, { categories: "required" });
  assert.deepEqual(plan("offer", { categories: ["Other"], audience: "everyone" }).errors, { otherCategory: "too_short" });
  assert.deepEqual(plan("offer", { categories: ["Nails"], audience: "children" }).errors, { audience: "required" });
});

test("step 3 keeps real services and adds a placeholder per new category", () => {
  const business = row({ matching_profile: { country: "GB", deliveryModes: ["physical"], services: [{ category: "Hair Styling", name: "Cut", price: 30 }] } });
  const result = plan("offer", { categories: ["Hair Styling", "Lashes & Brows", "Botox & Fillers"], audience: "women_only" }, { business });
  const services = result.plan.matching.services;
  assert.equal(services.filter((service) => service.placeholder !== true).length, 1, "the priced service stays");
  assert.deepEqual(services.filter((service) => service.placeholder).map((service) => service.category), ["Lashes & Brows", "Botox & Fillers"]);
  assert.deepEqual(result.plan.extra.signupCategories, ["Hair Styling", "Lashes & Brows", "Botox & Fillers"]);
  assert.equal(result.plan.matching.audience, "women_only");
  assert.equal(result.plan.extra.primaryCategory, "Hair Styling");
});

// ------------------------------------------------------------------ step 4

test("step 4 UK premises: postcode required and UK-shaped; stored formatted", () => {
  assert.deepEqual(plan("where", {}).errors, { city: "required", addressLine: "required", postcode: "required" });
  assert.equal(plan("where", { postcode: "ZZZ 999", addressLine: "1 High St", city: "London" }).errors.postcode, "invalid_postcode");
  const ok = plan("where", { postcode: "n1 9gu", addressLine: "1 High St", city: "London" });
  assert.equal(ok.plan.matching.postcode, "N1 9GU");
  assert.deepEqual(ok.plan.matching.deliveryModes, ["physical"]);
  assert.equal(ok.plan.extra.publishAddress, true, "a salon's address is shown unless 'only my area' is ticked");
  assert.equal(ok.plan.extra.whereConfirmedAt, NOW);
});

test("step 4 Europe uses the country's postcode format", () => {
  const business = row({ matching_profile: { country: "DE", services: [] } });
  assert.equal(plan("where", { postcode: "N1 9GU", addressLine: "Hauptstr. 1", city: "Berlin" }, { business, country: "DE" }).errors.postcode, "invalid_postcode");
  assert.equal(plan("where", { postcode: "10115", addressLine: "Hauptstr. 1", city: "Berlin" }, { business, country: "DE" }).ok, true);
});

test("step 4 Türkiye: il, ilçe and açık adres; no postcode needed", () => {
  const business = row({ matching_profile: { country: "TR", services: [] } });
  assert.deepEqual(plan("where", {}, { business, country: "TR" }).errors, { city: "required", addressLine: "required", localArea: "required" });
  const ok = plan("where", { city: "İstanbul", localArea: "Kadıköy", addressLine: "Moda Caddesi No: 1" }, { business, country: "TR" });
  assert.equal(ok.ok, true);
  assert.equal(ok.plan.matching.postcode, "");
});

test("step 4 home-based: exact address hidden by default", () => {
  const business = row({ extra: { businessKind: "home" } });
  const hidden = plan("where", { postcode: "N1 9GU", addressLine: "1 High St", city: "London" }, { business });
  assert.equal(hidden.plan.extra.publishAddress, false);
  const shown = plan("where", { postcode: "N1 9GU", addressLine: "1 High St", city: "London", showOnlyArea: false }, { business });
  assert.equal(shown.plan.extra.publishAddress, true);
});

test("step 4 mobile: base town and a radius from the list; postcode list optional and checked", () => {
  const business = row({ extra: { businessKind: "mobile" }, matching_profile: { country: "GB", services: [], deliveryModes: ["mobile"] } });
  assert.deepEqual(plan("where", {}, { business }).errors, { travelRadiusKm: "invalid_radius", baseTown: "required" });
  const miles10 = travelRadiusOptions("GB").find((option) => option.label === 10).km;
  const ok = plan("where", { baseTown: "Hackney", travelRadiusKm: miles10, travelPostcodes: ["e8", "N1"] }, { business });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.plan.matching.deliveryModes, ["mobile"]);
  assert.equal(ok.plan.matching.serviceRadiusKm, 16);
  assert.deepEqual(ok.plan.matching.serviceArea.postcodes, ["E8", "N1"]);
  assert.equal(ok.plan.extra.publishAddress, false);
  assert.equal(plan("where", { baseTown: "Hackney", travelRadiusKm: miles10, travelPostcodes: ["!!JUNK!!"] }, { business }).errors.travelPostcodes, "invalid_district");
  // km outside the UK.
  assert.deepEqual(travelRadiusOptions("TR").map((option) => option.label), travelRadiusOptions("TR").map((option) => option.km));
});

test("step 4 'I also travel to customers' adds the mobile mode to premises", () => {
  const result = plan("where", { postcode: "N1 9GU", addressLine: "1 High St", city: "London", travelsToo: true, travelRadiusKm: 8 });
  assert.deepEqual(result.plan.matching.deliveryModes, ["physical", "mobile"]);
  assert.equal(result.plan.matching.serviceArea.city, "London");
});

test("step 4 skip records the skip and writes nothing else", () => {
  const result = plan("where", {}, { skip: true });
  assert.equal(result.ok, true);
  assert.deepEqual(result.plan.extra, { whereSkippedAt: NOW });
  assert.deepEqual(result.plan.matching, {});
});

// ------------------------------------------------------------------ step 5

test("step 5: hours checked; skip keeps the pre-filled hours", () => {
  const closed = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((day) => ({ day, open: "09:00", close: "18:00", isClosed: true }));
  assert.deepEqual(plan("hours", { hours: closed }).errors, { hours: "no_open_day" });
  const ok = plan("hours", { hours: [{ day: "Tuesday", open: "10:00", close: "19:00", isClosed: false }] });
  assert.equal(ok.plan.columns.hours.length, 7);
  assert.equal(ok.plan.extra.hoursConfirmedAt, NOW);
  const skipped = plan("hours", {}, { skip: true, business: row({ hours: [] }) });
  assert.equal(skipped.plan.columns.hours.filter((day) => !day.isClosed).length, 6, "a row with no hours gets the defaults");
  const skippedWithHours = plan("hours", {}, { skip: true, business: row({ hours: [{ day: "Monday", open: "09:00", close: "17:00", isClosed: false }] }) });
  assert.ok(!("hours" in skippedWithHours.plan.columns), "existing hours are never overwritten by a skip");
});

// ------------------------------------------------------------------ resume

test("version-1 accounts (old six-step wizard) resume at the nearest new step", () => {
  assert.equal(mapLegacyStep(1), "business");
  assert.equal(mapLegacyStep(3), "business");
  assert.equal(mapLegacyStep(4), "offer");
  assert.equal(mapLegacyStep(5), "hours");
  assert.equal(mapLegacyStep(6), "hours");
  assert.equal(resumeStep({ onboarding: { schemaVersion: 1, currentStep: 4 }, hasBusinessRow: true }), "offer");
  assert.equal(resumeStep({ onboarding: { schemaVersion: 1, currentStep: 6 }, hasBusinessRow: true }), "hours");
  // No business row yet: always step 2.
  assert.equal(resumeStep({ onboarding: { schemaVersion: 1, currentStep: 5 }, hasBusinessRow: false }), "business");
  // Finished accounts are done; an account without the 18+ check is asked first.
  assert.equal(resumeStep({ onboarding: {}, onboardingCompleted: true }), "done");
  assert.equal(resumeStep({ onboarding: { schemaVersion: 1, currentStep: 4 }, hasBusinessRow: true, needsAge: true }), "account");
});

test("version-2 accounts resume at the first step not saved or skipped", () => {
  const afterBusiness = nextOnboardingState({}, "business", false, NOW);
  assert.equal(afterBusiness.schemaVersion, 2);
  assert.equal(afterBusiness.stepName, "offer");
  assert.deepEqual(afterBusiness.completedStepNames, ["account", "business"]);
  assert.equal(resumeStep({ onboarding: afterBusiness, hasBusinessRow: true }), "offer");
  const afterWhereSkip = nextOnboardingState(nextOnboardingState(afterBusiness, "offer", false, NOW), "where", true, NOW);
  assert.deepEqual(afterWhereSkip.skippedStepNames, ["where"]);
  assert.equal(resumeStep({ onboarding: afterWhereSkip, hasBusinessRow: true }), "hours");
  const afterHours = nextOnboardingState(afterWhereSkip, "hours", true, NOW);
  assert.equal(afterHours.completed, false, "how customers pay is still to answer");
  assert.equal(afterHours.stepName, "payments");
  assert.equal(resumeStep({ onboarding: afterHours, hasBusinessRow: true }), "payments");
  const done = nextOnboardingState(afterHours, "payments", false, NOW);
  assert.equal(done.completed, true);
});

test("a v1 account's progress carries into v2 on its first v2 save", () => {
  const state = nextOnboardingState({ schemaVersion: 1, currentStep: 5, completedSteps: [1, 2, 3, 4] }, "hours", false, NOW);
  assert.deepEqual(state.completedStepNames, ["account", "business", "offer", "where", "hours"]);
  assert.equal(state.completed, false);
  assert.equal(state.stepName, "payments", "then asked how customers pay");
});

// ------------------------------------------------------------------ mobile number

test("the mobile is read against the calling code chosen beside it - never a guessed GB", () => {
  assert.deepEqual(cleanMobileWithCallingCode("0532 123 45 67", "+90"), { ok: true, value: "+905321234567" });
  assert.deepEqual(cleanMobileWithCallingCode("0532 123 45 67", "+44"), { ok: false, error: "invalid_phone" }, "a Turkish national number is not a UK one");
  assert.deepEqual(cleanMobileWithCallingCode("07911 123456", "+90"), { ok: false, error: "invalid_phone" });
  assert.deepEqual(cleanMobileWithCallingCode("+905321234567", "+44"), { ok: false, error: "invalid_phone" }, "a +90 number typed under +44 is refused");
  assert.deepEqual(cleanMobileWithCallingCode("07911 123456", "+44"), { ok: true, value: "+447911123456" });
  assert.deepEqual(cleanMobileWithCallingCode("020 7946 0000", "+44"), { ok: false, error: "invalid_phone" }, "a landline is not a mobile");
  assert.deepEqual(cleanMobileWithCallingCode("0151 1234567", "+49"), { ok: true, value: "+491511234567" });
  assert.deepEqual(cleanMobileWithCallingCode("07911 123456", ""), { ok: false, error: "invalid_phone" }, "no code, no guess");
  assert.deepEqual(cleanMobileWithCallingCode("07911 123456", "+999"), { ok: false, error: "invalid_phone" });
  assert.deepEqual(cleanMobileWithCallingCode("", "+44"), { ok: false, error: "required" });
  assert.equal(callingCodeForCountry("TR"), "+90");
  assert.equal(callingCodeForCountry("FR"), "+33");
});

test("bootstrap reads a business mobile with the stated calling code and keeps the first country", () => {
  const source = read("src/app/api/account/bootstrap/route.ts");
  assert.match(source, /cleanMobileWithCallingCode\(typedPhone, typeof body\.phoneCallingCode === "string" \? body\.phoneCallingCode : callingCodeForCountry\(businessCountry\), false\)/);
  assert.match(source, /isBusiness && businessCountry && !existing\.country \? \{ country: businessCountry \}/);
  // Required for a new business account, checked AFTER the age gate so a
  // refused applicant is always cleaned up first.
  const ageGate = source.indexOf("forgetRefusedApplicant(admin, user.uid, request, refused, ");
  const phoneRequired = source.indexOf('code: typedPhone ? "invalid_phone" : "phone_required"');
  assert.ok(ageGate > 0 && phoneRequired > ageGate);
});

// ------------------------------------------------------------------ age recovery

test("an under-18 refusal shows the date back and allows ONE correction per tab", () => {
  const helper = read("src/lib/ageRefusal.ts");
  assert.match(helper, /export function canCorrectAgeRefusal/);
  assert.match(helper, /export function startAgeCorrection/);
  const account = read("src/components/business-onboarding/StepAccount.tsx");
  assert.match(account, /acc\.under18\.entered/);
  assert.match(account, /ageRefusal\.canCorrect &&/);
  const dict = read("src/lib/i18n/messages/validation.ts");
  assert.match(dict, /"age\.under18": "You are under 18 and cannot register\./, "the owner's wording stays the first sentence");
});

// ------------------------------------------------------------------ routes and links

test("/business/login is sign-in only; registration links go to /business/start", () => {
  const config = read("next.config.ts");
  assert.match(config, /source: "\/business\/login", has: \[\{ type: "query", key: "mode", value: "register" \}\][^\n]*destination: "\/business\/start"/);
  assert.match(config, /source: "\/business\/login", has: \[\{ type: "query", key: "onboarding" \}\][^\n]*destination: "\/business\/start"/);
  const login = read("src/app/business/login/page.tsx");
  assert.doesNotMatch(login, /registerBusinessWithSupabase|\/api\/account\/onboarding|\/api\/account\/bootstrap/);
  assert.match(read("src/proxy.ts"), /"\/business\/start"/, "the coming-soon gate must let sign-up through");
  for (const file of ["src/components/Navbar.tsx", "src/components/Footer.tsx", "src/app/page.tsx", "src/app/pricing/page.tsx", "src/app/business/page.tsx"]) {
    assert.doesNotMatch(read(file), /business\/login\?mode=register/, file);
  }
});

test("old-wizard accounts that never chose a country are asked once on step 1; everyone else is locked", async () => {
  const { countryConfirmed } = await import("../src/lib/businessOnboarding.ts");
  // New sign-ups chose it on step 1 (bootstrap stored it).
  assert.equal(countryConfirmed({ profileExtra: { country: "TR" } }), true);
  // Old wizard: chosen on its step 4.
  assert.equal(countryConfirmed({ profileExtra: { onboarding: { schemaVersion: 1, currentStep: 5 } } }), true);
  assert.equal(countryConfirmed({ profileExtra: { onboarding: { schemaVersion: 1, currentStep: 4, completedSteps: [1, 2, 3, 4] } } }), true);
  // Old wizard before step 4: the row only has the "GB" default.
  assert.equal(countryConfirmed({ profileExtra: { onboarding: { schemaVersion: 1, currentStep: 3 } } }), false);
  assert.equal(resumeStep({ onboarding: { schemaVersion: 1, currentStep: 3 }, hasBusinessRow: true, needsCountry: true }), "account");
  // Finished or already confirmed: locked.
  assert.equal(countryConfirmed({ profileExtra: {}, onboardingCompleted: true }), true);
  assert.equal(countryConfirmed({ profileExtra: { countryConfirmedAt: 1 } }), true);
  const server = read("src/lib/businessOnboardingServer.ts");
  assert.match(server, /if \(needsCountry\) \{\s*if \(step !== "account"\)/);
  assert.match(server, /profilePatch\.countryConfirmedAt = now/);
});

test("quick setup defers only location and hours and resumes at payment options", () => {
  const start = nextOnboardingState(null, "business", false, NOW);
  const fast = nextOnboardingState(start, "offer", false, NOW, true);
  assert.deepEqual(fast.skippedStepNames, ["where", "hours"]);
  assert.equal(fast.completed, false);
  assert.equal(fast.stepName, "payments");
  assert.equal(resumeStep({ onboarding: fast, hasBusinessRow: true }), "payments");
  assert.equal(nextOnboardingState(fast, "payments", false, NOW).completed, true);
  assert.equal(nextOnboardingState(start, "offer", false, NOW).stepName, "where");
  const edited = nextOnboardingState(fast, "where", false, NOW);
  assert.deepEqual(nextOnboardingState(edited, "offer", false, NOW, true).skippedStepNames, ["hours"]);
  assert.equal(nextOnboardingState(start, "payments", false, NOW, true).completed, false);
});
