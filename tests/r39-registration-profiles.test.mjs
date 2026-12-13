// r39 (owner brief, 5 Dec 2026): registration fields, step transitions,
// business celebrations, the public profile, the private customer profile
// salons see ("salon card"), illustrated avatars, and inline images.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  CUSTOMER_CARD_KEYS,
  LATE_CANCEL_WINDOW_MS,
  SALON_NOTES_MAX,
  buildCustomerCard,
  cardAvatar,
  cardDisplayName,
  cleanSalonNotes,
  isLateCancellation,
  loadCardForBusiness,
  loadOwnCard,
  salonRecord,
} from "../src/lib/customerCard.ts";
import { MAX_AVATAR_DATA_URL_CHARS, isAllowedAvatar } from "../src/lib/avatars.ts";
import { publicServiceArea } from "../src/lib/publicServiceArea.ts";
import { languageDisplayName } from "../src/lib/languageNames.ts";
import { planBusinessStep } from "../src/lib/businessOnboarding.ts";
import { MAX_STORED_IMAGE_CHARS, listImageUrl } from "../src/lib/businessImages.ts";
import { profilesMessages } from "../src/lib/i18n/messages/profiles.ts";
import { businessOnboardingMessages } from "../src/lib/i18n/messages/businessOnboarding.ts";
import { apiMessages } from "../src/lib/i18n/messages/api.ts";
import { UNVERIFIED_CAPABILITIES } from "../src/lib/verifyLater.ts";

import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
const read = (rel) => readFileSync(join(root, rel), "utf8");

const SALON = "11111111-1111-4111-8111-111111111111";
const OTHER_SALON = "22222222-2222-4222-8222-222222222222";
const NO_BOOKING_SALON = "33333333-3333-4333-8333-333333333333";
const CUSTOMER = "44444444-4444-4444-8444-444444444444";
const STRANGER = "55555555-5555-4555-8555-555555555555";

// Private values that must never reach a card.
const SECRET_PHONE = "+447911123456";
const SECRET_EMAIL = "secret.person@example.com";
const SECRET_DOB = "1990-04-17";
const SECRET_ADDRESS = "12 Hidden Road";

const customerProfile = {
  id: CUSTOMER,
  role: "customer",
  email: SECRET_EMAIL,
  phone_number: SECRET_PHONE,
  date_of_birth: SECRET_DOB,
  display_name: "Ayşe Kaya",
  nickname: "Ayşo",
  avatar: "/avatars/woman-3.svg",
  created_at: "2026-03-02T10:00:00Z",
  stripe_customer_id: "cus_secret",
  recommendation_preferences: { postcode: "E8 3DL", city: "London" },
  extra: { firstName: "Ayşe", lastName: "kaya", locale: "tr", salonNotes: "I prefer quiet appointments.", address: SECRET_ADDRESS, marketing: { email: true } },
};

const bookings = [
  { business_id: SALON, customer_id: CUSTOMER, business_name: "Salon One", status: "completed", start_ms: 1, extra: {} },
  { business_id: SALON, customer_id: CUSTOMER, business_name: "Salon One", status: "completed", start_ms: 2, extra: {} },
  { business_id: SALON, customer_id: CUSTOMER, business_name: "Salon One", status: "no_show", start_ms: 3, extra: {} },
  { business_id: SALON, customer_id: CUSTOMER, business_name: "Salon One", status: "cancelled", start_ms: 4, extra: { lateCancel: true, cancelledBy: "customer" } },
  { business_id: SALON, customer_id: CUSTOMER, business_name: "Salon One", status: "cancelled", start_ms: 5, extra: { lateCancel: false, cancelledBy: "business" } },
  // Another salon: must never be counted for SALON.
  { business_id: OTHER_SALON, customer_id: CUSTOMER, business_name: "Salon Two", status: "completed", start_ms: 9, extra: {} },
  { business_id: OTHER_SALON, customer_id: CUSTOMER, business_name: "Salon Two", status: "no_show", start_ms: 8, extra: {} },
  { business_id: OTHER_SALON, customer_id: CUSTOMER, business_name: "Salon Two", status: "cancelled", start_ms: 7, extra: { lateCancel: true } },
];

/** A tiny stand-in for the admin client: from().select().eq()...maybeSingle(), with REAL column projection. */
function fakeDb(tables) {
  const reads = [];
  return {
    reads,
    from(table) {
      return {
        select(columns) {
          const cols = columns.split(",").map((c) => c.trim());
          const filters = [];
          const run = () => {
            reads.push({ table, columns: cols, filters: [...filters] });
            const rows = (tables[table] ?? []).filter((row) => filters.every(([c, v]) => row[c] === v));
            return rows.map((row) => Object.fromEntries(cols.map((c) => [c, row[c]])));
          };
          const query = {
            eq(column, value) { filters.push([column, value]); return query; },
            maybeSingle() { return Promise.resolve({ data: run()[0] ?? null, error: null }); },
            then(resolve, reject) { return Promise.resolve({ data: run(), error: null }).then(resolve, reject); },
          };
          return query;
        },
      };
    },
  };
}

const db = () => fakeDb({ profiles: [customerProfile, { id: STRANGER, role: "business", display_name: "Owner Person", extra: {} }], bookings });

// ---------------------------------------------------------------------------
// The salon card: who may see it
// ---------------------------------------------------------------------------

test("salon card: a business with NO booking with the customer gets nothing (-> 404)", async () => {
  assert.equal(await loadCardForBusiness(db(), NO_BOOKING_SALON, CUSTOMER), null);
  // ...and it never even read her profile row.
  const fake = db();
  await loadCardForBusiness(fake, NO_BOOKING_SALON, CUSTOMER);
  assert.equal(fake.reads.some((r) => r.table === "profiles"), false);
});

test("salon card: bad ids and non-customer accounts get nothing", async () => {
  assert.equal(await loadCardForBusiness(db(), "not-a-uuid", CUSTOMER), null);
  assert.equal(await loadCardForBusiness(db(), SALON, "x"), null);
  // A booking that points at a business account (not a customer) has no card.
  const fake = fakeDb({ profiles: [{ id: STRANGER, role: "business", extra: {} }], bookings: [{ business_id: SALON, customer_id: STRANGER, status: "completed", extra: {} }] });
  assert.equal(await loadCardForBusiness(fake, SALON, STRANGER), null);
});

test("salon card: a booked salon sees only its own history, and only whitelisted fields", async () => {
  const fake = db();
  const card = await loadCardForBusiness(fake, SALON, CUSTOMER);
  assert.ok(card);
  assert.deepEqual(Object.keys(card).sort(), [...CUSTOMER_CARD_KEYS].sort());
  assert.equal(card.firstName, "Ayşe");
  assert.equal(card.lastInitial, "K");
  assert.equal(cardDisplayName(card), "Ayşe K.");
  assert.equal(card.avatar, "/avatars/woman.jpg"); // r44: a legacy illustration renders as the Woman preset
  assert.equal(card.memberSince, "2026-03-02");
  assert.equal(card.preferredLanguage, "tr");
  assert.equal(card.notes, "I prefer quiet appointments.");
  // SALON only: 2 visits, 1 no-show, 1 late (the business's own cancel does not count).
  assert.deepEqual(card.record, { visits: 2, noShows: 1, lateCancellations: 1 });
  const other = await loadCardForBusiness(db(), OTHER_SALON, CUSTOMER);
  assert.deepEqual(other.record, { visits: 1, noShows: 1, lateCancellations: 1 });

  // Nothing private anywhere in it.
  const json = JSON.stringify(card);
  for (const secret of [SECRET_PHONE, SECRET_EMAIL, SECRET_DOB, SECRET_ADDRESS, "cus_secret", "Salon Two", "E8 3DL", "Ayşo", "kaya"]) {
    assert.equal(json.includes(secret), false, `card leaked ${secret}`);
  }
  // The profile read never asked for the private columns.
  const profileRead = fake.reads.find((r) => r.table === "profiles");
  for (const column of ["email", "phone_number", "date_of_birth", "recommendation_preferences", "stripe_customer_id", "nickname"]) {
    assert.equal(profileRead.columns.includes(column), false, `profiles.${column} must not be read`);
  }
  // And the bookings read was scoped to this salon AND this customer.
  const bookingRead = fake.reads.find((r) => r.table === "bookings");
  assert.deepEqual(bookingRead.filters, [["business_id", SALON], ["customer_id", CUSTOMER]]);
  assert.equal(bookingRead.columns.some((c) => /email|phone|notes/.test(c)), false);
});

test("salon card: even rows from another salon passed in by mistake are not counted", () => {
  assert.deepEqual(salonRecord(bookings, SALON), { visits: 2, noShows: 1, lateCancellations: 1 });
  assert.deepEqual(salonRecord(bookings, ""), { visits: 0, noShows: 0, lateCancellations: 0 });
  const card = buildCustomerCard(customerProfile, bookings, SALON);
  assert.equal(card.record.visits, 2);
});

test("salon card: her own preview is the card a chosen salon gets, with her salons listed", async () => {
  const own = await loadOwnCard(db(), CUSTOMER, null);
  assert.deepEqual(own.salons.map((s) => s.id), [OTHER_SALON, SALON]); // most recent first
  assert.equal(own.businessId, OTHER_SALON);
  const chosen = await loadOwnCard(db(), CUSTOMER, SALON);
  assert.deepEqual(chosen.card, await loadCardForBusiness(db(), SALON, CUSTOMER));
  // A business she never booked with cannot be chosen.
  const refused = await loadOwnCard(db(), CUSTOMER, NO_BOOKING_SALON);
  assert.equal(refused.businessId, OTHER_SALON);
  // No bookings: an empty record, still no private fields.
  const empty = await loadOwnCard(fakeDb({ profiles: [customerProfile], bookings: [] }), CUSTOMER, null);
  assert.deepEqual(empty.card.record, { visits: 0, noShows: 0, lateCancellations: 0 });
  assert.deepEqual(empty.salons, []);
  assert.equal(JSON.stringify(empty).includes(SECRET_PHONE), false);
});

test("late cancellation: by the customer, under 24 h; a business cancel never counts", () => {
  const start = 1_800_000_000_000;
  assert.equal(LATE_CANCEL_WINDOW_MS, 24 * 60 * 60 * 1000);
  assert.equal(isLateCancellation({ cancelledBy: "customer", startMs: start, cancelledAtMs: start - 2 * 60 * 60 * 1000 }), true);
  assert.equal(isLateCancellation({ cancelledBy: "customer", startMs: start, cancelledAtMs: start - 25 * 60 * 60 * 1000 }), false);
  assert.equal(isLateCancellation({ cancelledBy: "business", startMs: start, cancelledAtMs: start - 60 * 1000 }), false);
  const route = read("src/app/api/bookings/route.ts");
  assert.match(route, /cancelledBy: byCustomer \? "customer" : "business"/);
  assert.match(route, /lateCancel: isLateCancellation\(/);
});

test("notes: plain text, no markup, capped; empty deletes", () => {
  assert.deepEqual(cleanSalonNotes("  Hello <b>there</b> {x}  "), { ok: true, value: "Hello bthere/b x" });
  assert.deepEqual(cleanSalonNotes(""), { ok: true, value: "" });
  assert.deepEqual(cleanSalonNotes(null), { ok: true, value: "" });
  assert.equal(cleanSalonNotes("a".repeat(SALON_NOTES_MAX)).ok, true);
  assert.deepEqual(cleanSalonNotes("a".repeat(SALON_NOTES_MAX + 1)), { ok: false, error: "too_long" });
  assert.deepEqual(cleanSalonNotes(42), { ok: false, error: "invalid" });
  const route = read("src/app/api/account/salon-card/route.ts");
  assert.match(route, /delete extra\.salonNotes;/);
  assert.match(route, /user\.role !== "customer"/);
});

test("card picture: presets and small photos only - never a large inline blob", () => {
  assert.equal(cardAvatar("default_t"), "");
  assert.equal(cardAvatar("woman-2"), "/avatars/woman.jpg"); // r44: legacy slot -> current preset
  assert.equal(cardAvatar(`data:image/jpeg;base64,${"A".repeat(1000)}`).startsWith("data:image/jpeg"), true);
  assert.equal(cardAvatar(`data:image/jpeg;base64,${"A".repeat(MAX_AVATAR_DATA_URL_CHARS)}`), "");
  assert.equal(cardAvatar("javascript:alert(1)"), "");
  assert.equal(cardAvatar("data:image/svg+xml;base64,PHN2Zz4="), "");
});

test("customer-card API: business only, 404 without a booking, never cached or indexed", () => {
  const route = read("src/app/api/business/customer-card/route.ts");
  assert.match(route, /user\.role !== "business"/);
  assert.match(route, /status: 403/);
  assert.match(route, /if \(!card\) \{\s*return NextResponse\.json\(\{ error: t\("customerCard\.notFound"\) \}, \{ status: 404/);
  assert.match(route, /"Cache-Control": "private, no-store"/);
  assert.match(route, /"X-Robots-Tag": "noindex, nofollow"/);
  // The business id is the signed-in owner's own id - never from the request.
  assert.match(route, /loadCustomerCardForBusiness\(getSupabaseAdmin\(\), user\.uid, customerId\)/);
  // Unverified accounts: blocked; her own preview / notes: allowed.
  const caps = (method, path) => UNVERIFIED_CAPABILITIES.find((row) => row.method === method && row.path === path)?.access;
  assert.equal(caps("GET", "/api/business/customer-card"), "block");
  assert.equal(caps("GET", "/api/account/salon-card"), "allow");
  assert.equal(caps("PATCH", "/api/account/salon-card"), "allow");
  // Not public: no page, no sitemap entry.
  assert.equal(read("src/app/sitemap.ts").includes("customer-card"), false);
});

test("migration 0065: the card function is floored, scoped and idempotent; profiles stay self-read", () => {
  const file = "supabase/migrations/0065_customer_salon_card.sql";
  assert.ok(existsSync(join(root, file)));
  const sql = read(file);
  assert.match(sql, /create or replace function public\.salon_customer_card\(p_customer uuid\)/);
  assert.match(sql, /security definer\s+set search_path = public, pg_temp/);
  assert.match(sql, /and \(select public\.token_fresh\(\)\)/);
  assert.match(sql, /b\.customer_id = p_customer\s+and b\.business_id = \(select auth\.uid\(\)\)/);
  assert.match(sql, /p\.role = 'customer'/);
  assert.match(sql, /revoke all on function public\.salon_customer_card\(uuid\) from public;/);
  assert.match(sql, /grant execute on function public\.salon_customer_card\(uuid\) to authenticated/);
  assert.match(sql, /create index if not exists bookings_business_customer_idx/);
  // Every count is over the CALLER's business only.
  assert.equal((sql.match(/b\.business_id = \(select auth\.uid\(\)\)/g) || []).length, 4);
  // No private column is ever selected; no new policy opens profiles.
  const body = sql.slice(sql.indexOf("as $$"), sql.indexOf("$$;"));
  for (const column of ["phone_number", "date_of_birth", "p.email", "recommendation_preferences", "stripe_customer_id"]) {
    assert.equal(body.includes(column), false, `0065 selects ${column}`);
  }
  assert.doesNotMatch(sql, /create policy[^;]*on public\.profiles/i);
  assert.match(sql, /raise exception '0065: public\.token_fresh\(\) is missing/);
});

// ---------------------------------------------------------------------------
// Avatars
// ---------------------------------------------------------------------------

// r44 replaced the twelve illustrations with three presets: see
// tests/r44-avatars.test.mjs for the set and the legacy mapping.
test("avatars: what may be stored", () => {
  assert.equal(isAllowedAvatar("default_t"), true);
  assert.equal(isAllowedAvatar("/avatars/woman-1.svg"), true);
  assert.equal(isAllowedAvatar("/woman_avatar.jpg"), true); // legacy preset
  assert.equal(isAllowedAvatar(`data:image/jpeg;base64,${"A".repeat(5000)}`), true);
  assert.equal(isAllowedAvatar(`data:image/jpeg;base64,${"A".repeat(MAX_AVATAR_DATA_URL_CHARS + 1)}`), false);
  assert.equal(isAllowedAvatar("data:image/svg+xml;base64,PHN2Zz4="), false);
  assert.equal(isAllowedAvatar("javascript:alert(1)"), false);
  assert.equal(isAllowedAvatar("//evil.example/x.png"), false);
  for (const route of ["src/app/api/account/profile/route.ts", "src/app/api/account/onboarding/route.ts"]) {
    const src = read(route);
    assert.match(src, /!isAllowedAvatar\(/, route);
    assert.doesNotMatch(src, /avatar\.slice\(0, 2_?000_?000\)/, `${route} no longer truncates pictures`);
  }
  for (const route of ["src/app/api/staff/route.ts", "src/app/api/staff/self/route.ts"]) assert.match(read(route), /isAllowedAvatar\(body\.avatar\)/, route);
  // One picker for customers and staff.
  for (const file of ["src/components/ProfilePage.tsx", "src/app/customer/onboarding/page.tsx", "src/components/StaffProfileEditor.tsx"]) {
    assert.match(read(file), /<AvatarPicker /, file);
  }
  const picker = read("src/components/profile/AvatarPicker.tsx");
  assert.match(picker, /downscaleImage\(file, 512\)/);
  assert.match(picker, /aria-pressed=/);
  assert.match(picker, /h-\[88px\] w-\[88px\]/); // r44: 88px round targets
});

// ---------------------------------------------------------------------------
// Inline images
// ---------------------------------------------------------------------------

test("images: the public detail payload and share tag carry logo URLs, never data: URLs", () => {
  const api = read("src/app/api/businesses/route.ts");
  assert.match(api, /\.\.\.\(preview \? \{\} : \{ logo: listImageUrl\(row\.logo, businessId, "logo"\), headerImage: listImageUrl\(row\.header_image, businessId, "header"\) \}\)/);
  const layout = read("src/app/business/[id]/layout.tsx");
  assert.match(layout, /listImageUrl\(row\.header_image, String\(row\.id\), "header"\) \|\| listImageUrl\(row\.logo, String\(row\.id\), "logo"\)/);
  assert.doesNotMatch(layout, /String\(row\.header_image \|\| row\.logo/);
  const big = `data:image/png;base64,${"A".repeat(1_200_000)}`;
  assert.ok(listImageUrl(big, SALON, "logo").startsWith(`/api/businesses/${SALON}/logo?v=`));
  const logoRoute = read("src/app/api/businesses/[id]/logo/route.ts");
  assert.match(logoRoute, /ETag: etag/);
  assert.match(logoRoute, /status: 304/);
});

test("images: uploads are resized first, and an oversized new logo is refused", () => {
  assert.equal(MAX_STORED_IMAGE_CHARS, 400_000);
  const route = read("src/app/api/account/business-profile/route.ts");
  assert.match(route, /logo\.length > MAX_STORED_IMAGE_CHARS/);
  assert.match(route, /t\("account\.imageTooLarge"\)/);
  assert.doesNotMatch(route, /text\(body\.logo, 2_000_000\)/);
  for (const file of ["src/components/BusinessProfileEditor.tsx", "src/app/dashboard/page.tsx", "src/components/crm/BrandingEditor.tsx", "src/components/StaffManager.tsx"]) {
    const src = read(file);
    assert.match(src, /downscaleImage\(file, 512\)/, file);
  }
  assert.match(read("src/lib/imageResize.ts"), /ctx\.fillStyle = "#ffffff"/);
});

// ---------------------------------------------------------------------------
// Registration fields, transitions, celebrations, public profile
// ---------------------------------------------------------------------------

test("business sign-up: languages spoken are asked and saved (optional)", () => {
  const ctx = { business: { matching_profile: { country: "GB", services: [], deliveryModes: ["physical"], languages: ["English"] }, extra: {} }, profile: { country: "GB" }, now: 1 };
  const base = { categories: ["Nails"], audience: "everyone" };
  const withLanguages = planBusinessStep("offer", { ...base, languages: ["English", "Turkish", "Turkish", " "] }, false, "owner", ctx);
  assert.equal(withLanguages.ok, true);
  assert.deepEqual(withLanguages.plan.matching.languages, ["English", "Turkish"]);
  const none = planBusinessStep("offer", { ...base, languages: [] }, false, "owner", ctx);
  assert.deepEqual(none.plan.matching.languages, []);
  // An older client that does not send them leaves the stored list alone.
  const older = planBusinessStep("offer", base, false, "owner", ctx);
  assert.equal("languages" in older.plan.matching, false);
  const wizard = read("src/components/business-onboarding/BusinessStartWizard.tsx");
  assert.match(wizard, /audience: business\.audience, languages: business\.languages/);
  assert.match(read("src/components/business-onboarding/StepOffer.tsx"), /t\("offer\.languages\.legend"\)/);
});

test("checklist: the duplicate 'how customers pay you today' question is gone", () => {
  const forms = read("src/components/business-onboarding/SetupForms.tsx");
  assert.doesNotMatch(forms, /extras\.payments/);
  assert.doesNotMatch(forms, /paymentMethods: methods/);
});

test("customer onboarding: no nickname field; age and terms rules untouched", () => {
  const page = read("src/app/customer/onboarding/page.tsx");
  assert.doesNotMatch(page, /setNickname|nickname:|onboarding\.field\.nickname/);
  assert.match(page, /checkDobParts\(dobParts, CUSTOMER_MIN_AGE\)/);
});

test("transitions: both wizards animate the step body; reduced motion means no movement", () => {
  const transition = read("src/components/onboarding/StepTransition.tsx");
  assert.match(transition, /useReducedMotion\(\)/);
  assert.match(transition, /still \? 0 : 16 \* dir/);
  assert.match(transition, /mode="wait"/);
  assert.match(read("src/components/business-onboarding/BusinessStartWizard.tsx"), /<StepTransition stepKey=\{`\$\{step\}:\$\{view\}`\} index=\{index\}>/);
  assert.match(read("src/app/customer/onboarding/page.tsx"), /<StepTransition stepKey=\{step\}>/);
  // Focus goes to the NEW step's heading once it is in.
  assert.match(read("src/components/onboarding/OnboardingHeader.tsx"), /\[data-step-transition="\$\{current\}"\] h2/);
});

test("celebrations: in the page flow, clipped, never an overlay on buttons", () => {
  const celebration = read("src/components/delight/InlineCelebration.tsx");
  assert.doesNotMatch(celebration, /\bfixed\b/);
  assert.match(celebration, /overflow-hidden/);
  assert.match(celebration, /pointer-events-none absolute inset-0/);
  assert.match(celebration, /reduced \? \[\] : confettiPieces/);
  assert.match(celebration, /h-11 w-11/); // 44px close target
  const checklist = read("src/components/business-onboarding/SetupChecklist.tsx");
  // r52: the sign-up one renders only in the not-live branch, the live one
  // only in the live branch (and the welcome shows once).
  assert.match(checklist, /\{welcome && <InlineCelebration kind="signup"/);
  assert.match(checklist, /\{celebrateLive && <InlineCelebration kind="live"/);
  assert.match(checklist, /WELCOME_SEEN_KEY/);
});

test("public profile: where they work and how customers pay, from registration, without private details", () => {
  const mobile = publicServiceArea({ deliveryModes: ["physical", "mobile"], serviceRadiusKm: 16, serviceArea: { city: "Hackney", postcodes: [] } }, "GB");
  assert.deepEqual(mobile, { atSalon: true, travels: true, baseTown: "Hackney", radius: { value: 10, unit: "miles" }, areas: [] });
  const tr = publicServiceArea({ deliveryModes: ["mobile"], serviceRadiusKm: 25, serviceArea: { city: "Kadıköy" } }, "TR");
  assert.deepEqual(tr.radius, { value: 25, unit: "km" });
  const districts = publicServiceArea({ deliveryModes: ["mobile"], serviceArea: { postcodes: ["E8", "N16", "E8"] } }, "GB");
  assert.deepEqual(districts.areas, ["E8", "N16"]);
  assert.equal(districts.radius, null);
  // A salon only: no travel radius even though every row has a default one.
  assert.deepEqual(publicServiceArea({ deliveryModes: ["physical"], serviceRadiusKm: 15 }, "GB"), { atSalon: true, travels: false, baseTown: "", radius: null, areas: [] });
  assert.equal(publicServiceArea({}, "GB"), null);
  assert.equal(languageDisplayName("Turkish", "tr"), "Türkçe");
  assert.equal(languageDisplayName("Turkish", "en"), "Turkish");
  assert.equal(languageDisplayName("Laz", "tr"), "Laz");
  const page = read("src/app/business/[id]/BusinessProfileClient.tsx");
  assert.match(page, /data-public-where/);
  assert.match(page, /data-public-pay/);
  assert.match(page, /languageDisplayName\(language, locale\)/);
  // The public payload still gates contact details and never sends owner data.
  const api = read("src/app/api/businesses/route.ts");
  assert.match(api, /phone: extra\.publishPhone === true \?/);
  assert.match(api, /email: extra\.publishEmail === true \?/);
  assert.match(api, /businessAddress: extra\.publishAddress === true \?/);
  for (const field of ["date_of_birth", "ownerDateOfBirth", "insurance", "legalName"]) assert.equal(api.includes(field), false, `public API mentions ${field}`);
});

test("strings: every new key exists in English and Turkish, with the same placeholders", () => {
  const keys = (dict) => Object.keys(dict).sort();
  assert.deepEqual(keys(profilesMessages.en), keys(profilesMessages.tr));
  for (const key of ["card.notes.healthWarning", "card.preview.open", "card.settings.intro", "celebrate.live.title", "public.pay.card", "avatar.legend"]) {
    assert.ok(profilesMessages.en[key] && profilesMessages.tr[key], key);
    assert.notEqual(profilesMessages.en[key], profilesMessages.tr[key], `${key} is translated`);
  }
  for (const key of ["offer.languages.legend", "offer.languages.help"]) assert.ok(businessOnboardingMessages.tr[key], key);
  for (const key of ["account.imageTooLarge", "customerCard.notFound", "salonCard.notesTooLong"]) assert.ok(apiMessages.en[key] && apiMessages.tr[key], key);
  assert.match(profilesMessages.tr["card.notes.healthWarning"], /sağlık/);
});

// ---------------------------------------------------------------------------
// Independent check (pre go-live): fixes
// ---------------------------------------------------------------------------

test("images: a new logo gets a new URL (the CDN cannot keep showing the old one)", async () => {
  const { imageVersion } = await import("../src/lib/businessImages.ts");
  const a = listImageUrl("data:image/jpeg;base64,AAAA", SALON, "logo");
  const b = listImageUrl("data:image/jpeg;base64,BBBB", SALON, "logo");
  assert.notEqual(a, b);
  assert.equal(a, listImageUrl("data:image/jpeg;base64,AAAA", SALON, "logo"), "stable for the same image");
  assert.equal(imageVersion("data:image/jpeg;base64,AAAA"), imageVersion("data:image/jpeg;base64,AAAA"));
  // The route still reads ?kind=header with the version after it.
  assert.match(listImageUrl("data:image/jpeg;base64,AAAA", SALON, "header"), /\?kind=header&v=/);
  // https and site paths are untouched.
  assert.equal(listImageUrl("/hero.jpg", SALON, "logo"), "/hero.jpg");
});

test("images: the setup checklist photo form refuses an oversized logo instead of cutting it", () => {
  const route = read("src/app/api/account/business-setup/route.ts");
  assert.doesNotMatch(route, /data\.logo\.slice\(0, 2_000_000\)/);
  assert.match(route, /logo\.length > MAX_STORED_IMAGE_CHARS/);
  assert.match(route, /code: "image_too_large"/);
});

test("salon card: the customer's notes write is rate limited like other profile writes", () => {
  const route = read("src/app/api/account/salon-card/route.ts");
  const patch = route.slice(route.indexOf("export async function PATCH"));
  assert.match(patch, /await requireAppCheck\(request\)/);
  assert.match(patch, /enforceDurableRateLimit\(`salon-notes:\$\{user\.uid\}`/);
});
