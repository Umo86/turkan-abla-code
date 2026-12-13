/**
 * DEMO BUSINESSES for full-platform QA.
 *
 *   node scripts/seed-demo-businesses.mjs [create]   create or repair everything
 *   node scripts/seed-demo-businesses.mjs status     report what exists
 *   node scripts/seed-demo-businesses.mjs delete --yes  remove it all
 *
 * Two fully-populated businesses in two different categories, so every surface
 * of the platform has real-looking data to exercise:
 *
 *   Demo Hair Studio (Islington, N1)      - Hair Styling / Hair Color
 *     owner + 2 staff, 4 services (staff-assigned), 4 products, shipping,
 *     bookings in every status, clients, a review.
 *   Demo Glow Aesthetics (Hackney, E2)    - Facials & Skin / Nails
 *     same shape, different team and catalogue.
 *
 * Staff are REAL auth users (role=staff, profiles.extra.businessId) so the
 * staff dashboard and the public team list both work; services carry
 * staff_ids so "which professional offers what" is testable end-to-end.
 * Every booking, client record and review is linked to the fake customer
 * demo customer. Use a dedicated testing inbox to inspect emails.
 *
 * Same rules as test-accounts.mjs: business/staff emails are on example.com
 * (no MX, mail cannot escape), phones are Ofcom drama-range, everyone is
 * auth-level pre-confirmed via the service role, and app_metadata
 * test_account markers let cleanup find everything.
 *
 * business_seats rows (what /api/staff lists) are written best-effort: the
 * table arrives with migration 0010, so until 0008-0014 are applied the seat
 * insert is skipped with a warning - re-run this script after migrating.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";

const EXPECTED_PROJECT_REF = process.env.TEST_SUPABASE_PROJECT_REF;
if (!EXPECTED_PROJECT_REF) throw new Error("Set TEST_SUPABASE_PROJECT_REF to a disposable test project.");
const DAY_MS = 24 * 60 * 60 * 1000;
// Env-supplied, never committed: see testAccountPassword() in testAccounts.shapes.mjs.
const PASSWORD = process.env.TEST_ACCOUNTS_PASSWORD || "";
if (!PASSWORD) {
  console.error("Set TEST_ACCOUNTS_PASSWORD to seed demo businesses (never commit it).");
  process.exit(1);
}
const BATCH = "demo-businesses-2026-08";
const TERMS_VERSION = "2026-07-15";

// Demo data uses an undeliverable address unless an explicit test inbox is supplied.
const DEMO_CUSTOMER = {
  label: "demo-customer",
  email: process.env.DEMO_CUSTOMER_EMAIL || "customer@example.invalid",
  phone: "+447700900321",
  displayName: "Demo Customer",
  nickname: "Demo",
};

// ---------------------------------------------------------------------------
// Fixtures. Fixed uuids so re-runs repair rather than duplicate.
// ---------------------------------------------------------------------------

const HAIR = {
  label: "demo-hair",
  slug: "demo-hair-studio",
  businessName: "Demo Hair Studio",
  companyName: "Demo Hair Studio Ltd",
  primaryCategory: "Hair Styling",
  secondaryCategories: ["Hair Color"],
  headerImage: "/cat_hair_1783603331280.jpg",
  description:
    "Boutique hair studio in Islington specialising in precision cuts, dimensional colour and event styling. Demo listing for QA.",
  address: "12 Upper Street, Islington, London N1 0PQ",
  borough: "Islington",
  city: "London",
  localArea: "Islington",
  postcode: "N1",
  latitude: 51.5362,
  longitude: -0.1033,
  owner: {
    label: "demo-hair-owner",
    email: "demo.hair.owner@example.com",
    phone: "+447700900020",
    displayName: "Demo Hair Owner",
    nickname: "HAIROWNER",
  },
  staff: [
    {
      label: "demo-hair-stylist",
      email: "demo.hair.stylist@example.com",
      phone: "+447700900021",
      displayName: "Elif Yilmaz",
      nickname: "ELIF",
      roleTitle: "Senior Stylist",
      bio: "Ten years of precision cutting and finishing. Loves a dramatic restyle.",
    },
    {
      label: "demo-hair-colourist",
      email: "demo.hair.colourist@example.com",
      phone: "+447700900022",
      displayName: "Deniz Acar",
      nickname: "DENIZ",
      roleTitle: "Colour Specialist",
      bio: "Balayage and corrective colour specialist. Trained in London and Istanbul.",
    },
  ],
  // staffIndex refers into the staff array above; null = any professional.
  services: [
    { id: "aaaa1111-0000-4000-8000-000000000001", name: "Cut & Blow Dry", priceMajor: 45, minutes: 60, category: "Hair Styling", staffIndex: [0] },
    { id: "aaaa1111-0000-4000-8000-000000000002", name: "Full Head Colour", priceMajor: 95, minutes: 120, category: "Hair Color", staffIndex: [1] },
    { id: "aaaa1111-0000-4000-8000-000000000003", name: "Balayage & Toner", priceMajor: 140, minutes: 150, category: "Hair Color", staffIndex: [1] },
    { id: "aaaa1111-0000-4000-8000-000000000004", name: "Bridal Hair & Updo", priceMajor: 85, minutes: 90, category: "Hair Styling", staffIndex: [] },
  ],
  products: [
    { id: "aaaa2222-0000-4000-8000-000000000001", kind: "physical", name: "Silk Repair Shampoo 250ml", sku: "DHS-SHAM-250", priceMajor: 18, stock: 24, description: "Sulphate-free bond-repair shampoo for coloured hair." },
    { id: "aaaa2222-0000-4000-8000-000000000002", kind: "physical", name: "Argan Gloss Hair Oil 50ml", sku: "DHS-OIL-050", priceMajor: 22, stock: 15, description: "Lightweight finishing oil for shine without weight." },
    { id: "aaaa2222-0000-4000-8000-000000000003", kind: "physical", name: "Heat Protect Spray 200ml", sku: "DHS-HEAT-200", priceMajor: 14, stock: 30, description: "Thermal protection up to 230C, with UV filter." },
    { id: "aaaa2222-0000-4000-8000-000000000004", kind: "gift_card", name: "Demo Hair Studio Gift Card", sku: "DHS-GIFT-050", priceMajor: 50, stock: 0, description: "Digital gift card redeemable against any service." },
  ],
  clientIds: ["aaaa3333-0000-4000-8000-000000000001", "aaaa3333-0000-4000-8000-000000000002", "aaaa3333-0000-4000-8000-000000000003"],
  bookingIds: [
    "aaaa4444-0000-4000-8000-000000000001",
    "aaaa4444-0000-4000-8000-000000000002",
    "aaaa4444-0000-4000-8000-000000000003",
    "aaaa4444-0000-4000-8000-000000000004",
    "aaaa4444-0000-4000-8000-000000000005",
    "aaaa4444-0000-4000-8000-000000000006",
  ],
  seatIds: ["aaaa5555-0000-4000-8000-000000000001", "aaaa5555-0000-4000-8000-000000000002"],
  reviewId: "aaaa6666-0000-4000-8000-000000000001",
  review: { rating: 5, comment: "Deniz took my box-dye disaster to a soft balayage in one sitting. Booking and reminders all worked flawlessly." },
  extraClients: [
    { name: "Demo Ayse Celik", email: "ayse.celik@example.com", phone: "+447700900030", lastVisitDays: -12, totalSpent: 140, visits: 1 },
    { name: "Demo Fatma Aydin", email: "fatma.aydin@example.com", phone: "+447700900031", lastVisitDays: -45, totalSpent: 90, visits: 2 },
  ],
};

const GLOW = {
  label: "demo-glow",
  slug: "demo-glow-aesthetics",
  businessName: "Demo Glow Aesthetics",
  companyName: "Demo Glow Aesthetics Ltd",
  primaryCategory: "Facials & Skin",
  secondaryCategories: ["Nails"],
  headerImage: "/cat_aesthetics_1783603369394.jpg",
  description:
    "Skin clinic and nail bar in Hackney offering results-driven facials, microneedling and meticulous gel work. Demo listing for QA.",
  address: "48 Broadway Market, Hackney, London E8 4QJ",
  borough: "Hackney",
  city: "London",
  localArea: "Hackney",
  postcode: "E8",
  latitude: 51.5365,
  longitude: -0.0616,
  owner: {
    label: "demo-glow-owner",
    email: "demo.glow.owner@example.com",
    phone: "+447700900023",
    displayName: "Demo Glow Owner",
    nickname: "GLOWOWNER",
  },
  staff: [
    {
      label: "demo-glow-aesthetician",
      email: "demo.glow.aesthetician@example.com",
      phone: "+447700900024",
      displayName: "Selin Kaya",
      nickname: "SELIN",
      roleTitle: "Senior Aesthetician",
      bio: "Level 4 aesthetician focused on skin health over quick fixes.",
    },
    {
      label: "demo-glow-nailtech",
      email: "demo.glow.nailtech@example.com",
      phone: "+447700900025",
      displayName: "Maya Osman",
      nickname: "MAYA",
      roleTitle: "Nail Technician",
      bio: "Gel and BIAB specialist. Strong opinions about cuticle care.",
    },
  ],
  services: [
    { id: "bbbb1111-0000-4000-8000-000000000001", name: "Deep Cleansing Facial", priceMajor: 70, minutes: 60, category: "Facials & Skin", staffIndex: [0] },
    { id: "bbbb1111-0000-4000-8000-000000000002", name: "Microneedling Session", priceMajor: 120, minutes: 75, category: "Facials & Skin", staffIndex: [0] },
    { id: "bbbb1111-0000-4000-8000-000000000003", name: "Gel Manicure", priceMajor: 35, minutes: 45, category: "Nails", staffIndex: [1] },
    { id: "bbbb1111-0000-4000-8000-000000000004", name: "Luxury Spa Pedicure", priceMajor: 45, minutes: 60, category: "Nails", staffIndex: [1] },
  ],
  products: [
    { id: "bbbb2222-0000-4000-8000-000000000001", kind: "physical", name: "Vitamin C Brightening Serum 30ml", sku: "DGA-VITC-030", priceMajor: 38, stock: 18, description: "15% stabilised vitamin C with ferulic acid." },
    { id: "bbbb2222-0000-4000-8000-000000000002", kind: "physical", name: "SPF50 Daily Defence Cream 50ml", sku: "DGA-SPF50-050", priceMajor: 24, stock: 25, description: "Broad-spectrum daily SPF that sits well under makeup." },
    { id: "bbbb2222-0000-4000-8000-000000000003", kind: "physical", name: "Cuticle Care Kit", sku: "DGA-CUTI-KIT", priceMajor: 12, stock: 40, description: "Oil, pusher and file - Maya's at-home maintenance kit." },
    { id: "bbbb2222-0000-4000-8000-000000000004", kind: "gift_card", name: "Demo Glow Gift Card", sku: "DGA-GIFT-050", priceMajor: 50, stock: 0, description: "Digital gift card redeemable against any treatment." },
  ],
  clientIds: ["bbbb3333-0000-4000-8000-000000000001", "bbbb3333-0000-4000-8000-000000000002", "bbbb3333-0000-4000-8000-000000000003"],
  bookingIds: [
    "bbbb4444-0000-4000-8000-000000000001",
    "bbbb4444-0000-4000-8000-000000000002",
    "bbbb4444-0000-4000-8000-000000000003",
    "bbbb4444-0000-4000-8000-000000000004",
    "bbbb4444-0000-4000-8000-000000000005",
    "bbbb4444-0000-4000-8000-000000000006",
  ],
  seatIds: ["bbbb5555-0000-4000-8000-000000000001", "bbbb5555-0000-4000-8000-000000000002"],
  reviewId: "bbbb6666-0000-4000-8000-000000000001",
  review: { rating: 4, comment: "Lovely facial with Selin and my gels have lasted three weeks. Would love evening slots on Fridays." },
  extraClients: [
    { name: "Demo Zeynep Arslan", email: "zeynep.arslan@example.com", phone: "+447700900032", lastVisitDays: -8, totalSpent: 105, visits: 2 },
    { name: "Demo Leyla Sahin", email: "leyla.sahin@example.com", phone: "+447700900033", lastVisitDays: -20, totalSpent: 70, visits: 1 },
  ],
};

const BUSINESSES = [HAIR, GLOW];

const BUSINESS_HOURS = [
  { day: "Monday", open: "09:00", close: "18:00", isClosed: false },
  { day: "Tuesday", open: "09:00", close: "18:00", isClosed: false },
  { day: "Wednesday", open: "09:00", close: "20:00", isClosed: false },
  { day: "Thursday", open: "09:00", close: "20:00", isClosed: false },
  { day: "Friday", open: "09:00", close: "18:00", isClosed: false },
  { day: "Saturday", open: "10:00", close: "16:00", isClosed: false },
  { day: "Sunday", open: "10:00", close: "16:00", isClosed: true },
];

/** Staff hours use isWorking (staff dashboard shape), not isClosed. */
const STAFF_HOURS = [
  { day: "Monday", open: "09:00", close: "18:00", isWorking: true },
  { day: "Tuesday", open: "09:00", close: "18:00", isWorking: true },
  { day: "Wednesday", open: "09:00", close: "20:00", isWorking: true },
  { day: "Thursday", open: "09:00", close: "20:00", isWorking: true },
  { day: "Friday", open: "09:00", close: "18:00", isWorking: true },
  { day: "Saturday", open: "10:00", close: "16:00", isWorking: true },
  { day: "Sunday", open: "00:00", close: "00:00", isWorking: false },
];

// ---------------------------------------------------------------------------
// Environment (same hand-parser as test-accounts.mjs)
// ---------------------------------------------------------------------------

function fail(message) {
  console.error(`\n  ERROR  ${message}\n`);
  process.exit(1);
}

function readEnvLocal() {
  const path = join(process.cwd(), ".env.local");
  let contents;
  try {
    contents = readFileSync(path, "utf8");
  } catch {
    fail(`Could not read ${path}. This script needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.`);
  }
  return Object.fromEntries(
    contents
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#") && line.includes("="))
      .map((line) => {
        const idx = line.indexOf("=");
        return [line.slice(0, idx).trim(), line.slice(idx + 1).trim()];
      })
  );
}

function buildAdminClient(env, force) {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url) fail("NEXT_PUBLIC_SUPABASE_URL is not set in .env.local.");
  if (!serviceKey) fail("SUPABASE_SERVICE_ROLE_KEY is not set in .env.local.");
  const ref = /https:\/\/([a-z0-9]+)\.supabase\./.exec(url)?.[1];
  if (ref !== EXPECTED_PROJECT_REF && !force) {
    fail(`Refusing to run: NEXT_PUBLIC_SUPABASE_URL points at "${ref ?? url}", not "${EXPECTED_PROJECT_REF}". Pass --force if deliberate.`);
  }
  return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

// ---------------------------------------------------------------------------
// Auth helpers
// ---------------------------------------------------------------------------

async function findUserByEmail(admin, email) {
  const target = email.toLowerCase();
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listUsers failed: ${error.message}`);
    const match = (data.users ?? []).find((user) => (user.email ?? "").toLowerCase() === target);
    if (match) return match;
    if ((data.users ?? []).length < 200) return null;
  }
  return null;
}

async function upsertAuthUser(admin, person, role, companyName) {
  // Never hijack a real account: repairing an existing user resets their
  // password to the shared demo one, so only rows this script (or the QA
  // account script) minted - marked via service-role-only app_metadata - may
  // be updated in place.
  const existingUser = await findUserByEmail(admin, person.email);
  if (existingUser && existingUser.app_metadata?.test_account !== true) {
    throw new Error(
      `${person.email} already exists and is NOT a test account - refusing to overwrite it. ` +
        `Delete it in the Supabase dashboard first if it really is disposable.`
    );
  }

  const attributes = {
    email: person.email,
    password: PASSWORD,
    phone: person.phone,
    email_confirm: true,
    phone_confirm: true,
    user_metadata: {
      displayName: person.displayName,
      nickname: person.nickname,
      phoneNumber: person.phone,
      role,
      acceptedTerms: true,
      ...(companyName ? { companyName } : {}),
    },
    app_metadata: {
      test_account: true,
      test_account_label: person.label,
      test_account_kind: "demo",
      test_account_batch: BATCH,
    },
  };

  if (existingUser) {
    const { data, error } = await admin.auth.admin.updateUserById(existingUser.id, attributes);
    if (error) throw new Error(`updateUserById(${person.email}) failed: ${error.message}`);
    return { user: data.user, repaired: true };
  }
  const { data, error } = await admin.auth.admin.createUser(attributes);
  if (error) throw new Error(`createUser(${person.email}) failed: ${error.message}`);
  return { user: data.user, repaired: false };
}

// ---------------------------------------------------------------------------
// Row shapes
// ---------------------------------------------------------------------------

function demoCustomerProfileRow(uid, now) {
  return {
    id: uid,
    email: DEMO_CUSTOMER.email,
    role: "customer",
    display_name: DEMO_CUSTOMER.displayName,
    nickname: DEMO_CUSTOMER.nickname,
    phone_number: DEMO_CUSTOMER.phone,
    onboarding_completed: true,
    accepted_terms: true,
    email_verified: true,
    email_verified_at: now,
    phone_verified: true,
    phone_verified_at: now,
    date_of_birth: "1990-01-01",
    birthday_day: 1,
    birthday_month: 1,
    birthday_confirmed: true,
    age_verified_at: now,
    // Preferences span both demo categories so the recommendations feed can
    // surface either business.
    recommendation_preferences: {
      schemaVersion: 1,
      services: ["Hair Styling", "Facials & Skin"],
      country: "GB",
      city: "London",
      postcode: "N1",
      latitude: 51.5362,
      longitude: -0.1033,
      radiusKm: 12,
      deliveryModes: ["physical"],
      timing: "flexible",
      preferredTimes: ["Morning", "Evenings"],
      budgetByCategory: {
        "Hair Styling": { max: 20000, currency: "GBP" },
        "Facials & Skin": { max: 15000, currency: "GBP" },
      },
      languages: ["English"],
      accessibility: [],
      practitionerPreference: "no_preference",
      sensitivePreferencesConsent: false,
    },
    extra: {
      isTestAccount: true,
      testAccountLabel: DEMO_CUSTOMER.label,
      testAccountKind: "demo",
      testAccountBatch: BATCH,
      createdAt: now,
      termsVersion: TERMS_VERSION,
      termsAcceptedAt: now,
      referralCode: uid.slice(0, 8).toUpperCase(),
      location: "London",
      postcode: "N1",
      interests: ["Hair Styling", "Facials & Skin"],
      onboarding: {
        schemaVersion: 1,
        accountType: "customer",
        currentStep: 5,
        completedSteps: [1, 2, 3, 4, 5],
        completed: true,
        updatedAt: now,
      },
      onboardingCompletedAt: now,
    },
  };
}

function ownerProfileRow(biz, uid, now) {
  return {
    id: uid,
    email: biz.owner.email,
    role: "business",
    display_name: biz.owner.displayName,
    nickname: biz.owner.nickname,
    phone_number: biz.owner.phone,
    onboarding_completed: true,
    accepted_terms: true,
    email_verified: true,
    email_verified_at: now,
    phone_verified: true,
    phone_verified_at: now,
    date_of_birth: "1988-05-05",
    birthday_day: 5,
    birthday_month: 5,
    birthday_confirmed: true,
    age_verified_at: now,
    extra: {
      isTestAccount: true,
      testAccountLabel: biz.owner.label,
      testAccountKind: "demo",
      testAccountBatch: BATCH,
      createdAt: now,
      termsVersion: TERMS_VERSION,
      termsAcceptedAt: now,
      referralCode: uid.slice(0, 8).toUpperCase(),
      ownerBirthdayDay: 5,
      ownerBirthdayMonth: 5,
      ownerAgeVerifiedAt: now,
      onboarding: {
        schemaVersion: 1,
        accountType: "business",
        currentStep: 5,
        completedSteps: [1, 2, 3, 4, 5],
        completed: true,
        updatedAt: now,
      },
      onboardingCompletedAt: now,
    },
  };
}

function staffProfileRow(biz, person, uid, businessUid, services, now) {
  // extra.services is the staff dashboard's own editable list: major-unit
  // price + duration, mirroring the central catalogue rows assigned to them.
  const assigned = services
    .filter((svc) => svc.staffIndex.length === 0 || svc.staffIndex.some((i) => biz.staff[i].label === person.label))
    .map((svc) => ({ id: svc.id, name: svc.name, price: svc.priceMajor, duration: svc.minutes }));
  return {
    id: uid,
    email: person.email,
    role: "staff",
    display_name: person.displayName,
    nickname: person.nickname,
    phone_number: person.phone,
    onboarding_completed: true,
    accepted_terms: true,
    email_verified: true,
    email_verified_at: now,
    phone_verified: true,
    phone_verified_at: now,
    extra: {
      isTestAccount: true,
      testAccountLabel: person.label,
      testAccountKind: "demo",
      testAccountBatch: BATCH,
      createdAt: now,
      termsVersion: TERMS_VERSION,
      termsAcceptedAt: now,
      businessId: businessUid,
      roleTitle: person.roleTitle,
      bio: person.bio,
      hideFromProfile: false,
      services: assigned,
      hours: STAFF_HOURS,
    },
  };
}

function businessRow(biz, uid, now) {
  return {
    id: uid,
    owner_id: uid,
    company_name: biz.companyName,
    business_name: biz.businessName,
    slug: biz.slug,
    business_phone: biz.owner.phone,
    borough: biz.borough,
    listing_status: "published",
    trust_state: "verified",
    plan_id: "free",
    // A cover + logo keep the demo owners clear of the mandatory Get Started
    // gate (profile step needs description AND logo-or-cover).
    logo: "/avatars/elegant_lady_logo.jpg",
    header_image: biz.headerImage,
    rating_sum: biz.review.rating,
    rating_count: 1,
    matching_profile: {
      schemaVersion: 1,
      country: "GB",
      city: biz.city,
      localArea: biz.localArea,
      postcode: biz.postcode,
      latitude: biz.latitude,
      longitude: biz.longitude,
      serviceRadiusKm: 15,
      deliveryModes: ["physical"],
      currency: "GBP",
      timezone: "Europe/London",
      languages: ["English", "Türkçe"],
      accessibility: ["Step-free access"],
      availability: { sameDay: true, evenings: true, weekends: true, maxAdvanceDays: 90 },
      services: biz.services.map((svc) => ({
        id: svc.id,
        name: svc.name,
        category: svc.category,
        price: svc.priceMajor,
        currency: "GBP",
        duration: svc.minutes,
      })),
    },
    hours: BUSINESS_HOURS,
    staff: [],
    settings: {},
    extra: {
      isTestAccount: true,
      testAccountLabel: biz.label,
      testAccountBatch: BATCH,
      createdAt: now,
      businessEmail: biz.owner.email,
      publishEmail: true,
      publishPhone: true,
      publishAddress: true,
      businessAddress: biz.address,
      description: biz.description,
      primaryCategory: biz.primaryCategory,
      secondaryCategories: biz.secondaryCategories,
      categories: [biz.primaryCategory, ...biz.secondaryCategories],
      legalName: biz.companyName,
      legalStructure: "limited_company",
      registrationNumber: "12345678",
      authorizedRepresentative: true,
      insuranceConfirmed: true,
      defaultDepositTerms: { type: "percent", value: 20 },
      rescheduleDaysAllowed: 2,
    },
  };
}

function serviceRows(biz, businessUid, staffUids) {
  return biz.services.map((svc) => ({
    id: svc.id,
    business_id: businessUid,
    category: svc.category,
    name: svc.name,
    duration_minutes: svc.minutes,
    price_minor: svc.priceMajor * 100,
    currency: "GBP",
    delivery_modes: ["physical"],
    lead_time_hours: 24,
    active: true,
    staff_ids: svc.staffIndex.map((i) => staffUids[i]),
    extra: { schemaVersion: 1, isTestAccount: true, testAccountBatch: BATCH },
  }));
}

function productRows(biz, businessUid) {
  return biz.products.map((product) => ({
    id: product.id,
    business_id: businessUid,
    kind: product.kind,
    name: product.name,
    description: product.description,
    sku: product.sku,
    price_minor: product.priceMajor * 100,
    currency: "GBP",
    stock: product.kind === "gift_card" ? 2_147_483_647 : product.stock,
    stock_reserved: 0,
    images: [],
    active: true,
    fulfillment_modes: product.kind === "gift_card" ? ["digital"] : ["collection", "shipping"],
    extra: { isTestAccount: true, testAccountBatch: BATCH },
  }));
}

function shippingRow(businessUid) {
  return {
    business_id: businessUid,
    currency: "GBP",
    collection_enabled: true,
    shipping_enabled: true,
    supported_countries: ["GB"],
    flat_rate_minor: 399,
    free_shipping_threshold_minor: 5000,
    extra: { isTestAccount: true, testAccountBatch: BATCH },
  };
}

/**
 * Six bookings per business: history for the dashboards' filters, plus two
 * FUTURE appointments (one per staff member) so the calendar has upcoming
 * work and public availability shows genuinely busy slots.
 * price is MAJOR units; created_at is bigint epoch millis with no default.
 */
function bookingRows(biz, businessUid, staffUids, customerUid, now) {
  const at = (offsetDays, hour, minute = 0) => {
    const d = new Date(now + offsetDays * DAY_MS);
    d.setHours(hour, minute, 0, 0);
    return d;
  };
  const plan = [
    { offset: -28, hour: 11, status: "completed", service: 0 },
    { offset: -10, hour: 14, status: "completed", service: 1 },
    { offset: 3, hour: 10, status: "confirmed", service: 0 },
    { offset: 4, hour: 14, status: "booked", service: 2 },
    { offset: -14, hour: 16, status: "cancelled", service: 3, reason: "Customer rescheduled" },
    { offset: -35, hour: 9, status: "no_show", service: 0 },
  ];
  return plan.map((entry, index) => {
    const svc = biz.services[entry.service];
    const start = at(entry.offset, entry.hour);
    const end = new Date(start.getTime() + svc.minutes * 60_000);
    // The performer must be someone the service is actually scoped to
    // (services.staff_ids drives the public booking flow); an unscoped
    // service ("any professional") goes to the first staff member.
    const staffIdx = svc.staffIndex[0] ?? 0;
    const staffUid = staffUids[staffIdx];
    const staffName = biz.staff[staffIdx].displayName;
    return {
      id: biz.bookingIds[index],
      business_id: businessUid,
      business_name: biz.businessName,
      customer_id: customerUid,
      customer_name: DEMO_CUSTOMER.displayName,
      customer_email: DEMO_CUSTOMER.email,
      customer_phone: DEMO_CUSTOMER.phone,
      staff_id: staffUid,
      staff_name: staffName,
      service_id: svc.id,
      service_name: svc.name,
      price: svc.priceMajor,
      duration_mins: svc.minutes,
      date_str: start.toISOString().slice(0, 10),
      time_str: `${String(start.getHours()).padStart(2, "0")}:${String(start.getMinutes()).padStart(2, "0")}`,
      start_ms: start.getTime(),
      end_ms: end.getTime(),
      status: entry.status,
      channel: "marketplace",
      ...(entry.reason ? { cancellation_reason: entry.reason } : {}),
      created_at: start.getTime() - 3 * DAY_MS,
    };
  });
}

function bookingSlotRows(bookings) {
  return bookings.map((booking) => ({
    id: booking.id,
    business_id: booking.business_id,
    staff_id: booking.staff_id,
    date_str: booking.date_str,
    start_ms: booking.start_ms,
    end_ms: booking.end_ms,
    status: booking.status,
  }));
}

function clientRows(biz, businessUid, now) {
  const iso = (offset) => new Date(now + offset * DAY_MS).toISOString().slice(0, 10);
  const totalFromBookings = biz.services[0].priceMajor + biz.services[1].priceMajor;
  return [
    {
      id: biz.clientIds[0],
      business_id: businessUid,
      name: DEMO_CUSTOMER.displayName,
      email: DEMO_CUSTOMER.email,
      phone: DEMO_CUSTOMER.phone,
      status: "Active",
      last_visit: iso(-10),
      total_spent: totalFromBookings,
      visit_count: 2,
      cancel_count: 1,
      no_show_count: 1,
      data: { isTestAccount: true, testAccountBatch: BATCH },
    },
    ...biz.extraClients.map((client, index) => ({
      id: biz.clientIds[index + 1],
      business_id: businessUid,
      name: client.name,
      email: client.email,
      phone: client.phone,
      status: "Active",
      last_visit: iso(client.lastVisitDays),
      total_spent: client.totalSpent,
      visit_count: client.visits,
      cancel_count: 0,
      no_show_count: 0,
      data: { isTestAccount: true, testAccountBatch: BATCH },
    })),
  ];
}

function reviewRow(biz, businessUid, customerUid, now) {
  return {
    id: biz.reviewId,
    business_id: businessUid,
    business_name: biz.businessName,
    customer_id: customerUid,
    customer_name: DEMO_CUSTOMER.displayName,
    rating: biz.review.rating,
    comment: biz.review.comment,
    created_at: now - 9 * DAY_MS,
  };
}

function seatRows(biz, businessUid, staffUids, now) {
  return staffUids.map((staffUid, index) => ({
    id: biz.seatIds[index],
    business_id: businessUid,
    staff_profile_id: staffUid,
    status: "active",
    activated_at: new Date(now).toISOString(),
  }));
}

function describePostgrestError(error, context) {
  const code = error.code ?? "";
  if (code === "42P01" || code === "PGRST205") return `${context}: table missing (unapplied migration?).`;
  if (code === "42703") return `${context}: column does not exist. ${error.message}`;
  return `${context}: ${error.message}${error.details ? ` | ${error.details}` : ""}`;
}

// ---------------------------------------------------------------------------
// create
// ---------------------------------------------------------------------------

async function commandCreate(admin) {
  const now = Date.now();
  let partial = false;

  // The fake customer all demo bookings/clients/reviews are linked to.
  const { user: customer, repaired: customerRepaired } = await upsertAuthUser(admin, DEMO_CUSTOMER, "customer");
  console.log(`\n  DEMO CUSTOMER  ${customerRepaired ? "repaired" : "created"}  ${DEMO_CUSTOMER.email} (${DEMO_CUSTOMER.displayName})`);
  const { error: customerProfileError } = await admin
    .from("profiles")
    .upsert(demoCustomerProfileRow(customer.id, now), { onConflict: "id" });
  if (customerProfileError) {
    console.error(`    profile          FAILED - ${describePostgrestError(customerProfileError, "customer profile")}`);
    partial = true;
  } else {
    console.log(`    profile          ok (customer, onboarding complete)`);
  }

  for (const biz of BUSINESSES) {
    console.log(`\n  ${biz.businessName}  (${biz.primaryCategory}${biz.secondaryCategories.length ? " + " + biz.secondaryCategories.join(", ") : ""})`);

    const { user: ownerUser, repaired } = await upsertAuthUser(admin, biz.owner, "business", biz.companyName);
    const businessUid = ownerUser.id;
    console.log(`    owner auth       ${repaired ? "repaired" : "created"}  ${biz.owner.email}`);

    const staffUids = [];
    for (const person of biz.staff) {
      const { user: staffUser, repaired: staffRepaired } = await upsertAuthUser(admin, person, "staff");
      staffUids.push(staffUser.id);
      console.log(`    staff auth       ${staffRepaired ? "repaired" : "created"}  ${person.email} (${person.roleTitle})`);
    }

    const bookings = bookingRows(biz, businessUid, staffUids, customer.id, now);
    const steps = [
      ["owner profile", () => admin.from("profiles").upsert(ownerProfileRow(biz, businessUid, now), { onConflict: "id" })],
      ...biz.staff.map((person, i) => [
        `staff profile ${i + 1}`,
        () => admin.from("profiles").upsert(staffProfileRow(biz, person, staffUids[i], businessUid, biz.services, now), { onConflict: "id" }),
      ]),
      ["business", () => admin.from("businesses").upsert(businessRow(biz, businessUid, now), { onConflict: "id" })],
      ["services", () => admin.from("services").upsert(serviceRows(biz, businessUid, staffUids), { onConflict: "id" })],
      ["products", () => admin.from("products").upsert(productRows(biz, businessUid), { onConflict: "id" })],
      ["shipping", () => admin.from("shipping_settings").upsert(shippingRow(businessUid), { onConflict: "business_id" })],
      ["bookings", () => admin.from("bookings").upsert(bookings, { onConflict: "id" })],
      ["booking_slots", () => admin.from("booking_slots").upsert(bookingSlotRows(bookings), { onConflict: "id" })],
      ["clients", () => admin.from("clients").upsert(clientRows(biz, businessUid, now), { onConflict: "id" })],
      ["review", () => admin.from("reviews").upsert(reviewRow(biz, businessUid, customer.id, now), { onConflict: "id" })],
    ];
    for (const [label, run] of steps) {
      const { error } = await run();
      if (error) {
        console.error(`    ${label.padEnd(16)} FAILED - ${describePostgrestError(error, label)}`);
        partial = true;
      } else {
        console.log(`    ${label.padEnd(16)} ok`);
      }
    }

    // Best-effort: business_seats arrives with migration 0010. Without it the
    // dashboard Team tab 500s anyway; re-run this script after migrating.
    const { error: seatError } = await admin.from("business_seats").upsert(seatRows(biz, businessUid, staffUids, now), { onConflict: "id" });
    if (seatError) {
      const missing = seatError.code === "42P01" || seatError.code === "PGRST205";
      console.warn(
        `    seats            ${missing ? "SKIPPED - business_seats table missing (apply migration 0010, then re-run this script)" : `FAILED - ${seatError.message}`}`
      );
      if (!missing) partial = true;
    } else {
      console.log(`    seats            ok (${staffUids.length} active)`);
    }
  }

  console.log("\n  ------------------------------------------------------------");
  console.log(`  All demo sign-ins use the password: ${PASSWORD}\n`);
  for (const biz of BUSINESSES) {
    console.log(`    ${biz.businessName}`);
    console.log(`      owner   ${biz.owner.email}   ->  /business/login`);
    for (const person of biz.staff) {
      console.log(`      staff   ${person.email}   ->  /business/login (Staff Login tab)`);
    }
  }
  console.log(`\n    customer  ${DEMO_CUSTOMER.email}  ->  /customer  (all demo bookings belong to this account)`);
  console.log("\n  Public pages:  /business/demo-hair-studio  and  /business/demo-glow-aesthetics");
  console.log("  Remove everything:  node scripts/seed-demo-businesses.mjs delete --yes");
  console.log("  ------------------------------------------------------------\n");

  if (partial) {
    console.error("  Some rows failed to seed. See the errors above.\n");
    process.exit(2);
  }
}

// ---------------------------------------------------------------------------
// status
// ---------------------------------------------------------------------------

async function commandStatus(admin) {
  let allGood = true;

  const customer = await findUserByEmail(admin, DEMO_CUSTOMER.email);
  if (customer) {
    const { data: customerProfile } = await admin.from("profiles").select("role, onboarding_completed").eq("id", customer.id).maybeSingle();
    const { count: bookingCount } = await admin.from("bookings").select("id", { count: "exact", head: true }).eq("customer_id", customer.id);
    console.log(`\n  Demo customer   ${DEMO_CUSTOMER.email}  role=${customerProfile?.role ?? "?"}  bookings=${bookingCount ?? 0}`);
    if (customerProfile?.role !== "customer") allGood = false;
  } else {
    console.log(`\n  Demo customer   ${DEMO_CUSTOMER.email}  MISSING`);
    allGood = false;
  }

  for (const biz of BUSINESSES) {
    console.log(`\n  ${biz.businessName}`);
    const owner = await findUserByEmail(admin, biz.owner.email);
    if (!owner) {
      console.log("    owner auth      MISSING");
      allGood = false;
      continue;
    }
    console.log(`    owner auth      ${owner.id}`);
    const { data: bizRow } = await admin.from("businesses").select("business_name, listing_status, trust_state, slug").eq("id", owner.id).maybeSingle();
    console.log(`    business        ${bizRow ? `${bizRow.business_name} (${bizRow.listing_status}, ${bizRow.trust_state}, /${bizRow.slug})` : "MISSING"}`);
    if (!bizRow) allGood = false;

    for (const person of biz.staff) {
      const staffUser = await findUserByEmail(admin, person.email);
      if (!staffUser) {
        console.log(`    staff           ${person.email} MISSING`);
        allGood = false;
        continue;
      }
      const { data: staffProfile } = await admin.from("profiles").select("role, extra").eq("id", staffUser.id).maybeSingle();
      const linked = staffProfile?.extra?.businessId === owner.id;
      console.log(`    staff           ${person.email}  role=${staffProfile?.role ?? "?"}  linked=${linked ? "yes" : "NO"}`);
      if (staffProfile?.role !== "staff" || !linked) allGood = false;
    }

    for (const [table, min] of [["services", 4], ["products", 4], ["bookings", 6], ["clients", 3], ["reviews", 1]]) {
      const { count } = await admin.from(table).select("id", { count: "exact", head: true }).eq("business_id", owner.id);
      const actual = count ?? 0;
      console.log(`    ${table.padEnd(15)} ${actual}${actual >= min ? "" : `  <- expected at least ${min}`}`);
      if (actual < min) allGood = false;
    }

    const { count: seatCount, error: seatError } = await admin
      .from("business_seats")
      .select("id", { count: "exact", head: true })
      .eq("business_id", owner.id);
    console.log(`    seats           ${seatError ? "table missing (migration 0010 not applied)" : seatCount ?? 0}`);
  }
  console.log(`\n  ${allGood ? "Both demo businesses are healthy." : "Something is off - see above."}\n`);
  return allGood;
}

// ---------------------------------------------------------------------------
// delete
// ---------------------------------------------------------------------------

async function commandDelete(admin, yes) {
  // Businesses first (cascades bookings/reviews), demo customer last.
  const emails = [...BUSINESSES.flatMap((biz) => [biz.owner.email, ...biz.staff.map((p) => p.email)]), DEMO_CUSTOMER.email];
  console.log("\n  About to permanently delete:\n");
  for (const email of emails) console.log(`    ${email}`);
  console.log("\n  Business rows cascade all their services/products/bookings/clients/reviews.\n");
  if (!yes) {
    console.log("  Nothing deleted. Re-run with --yes to confirm.\n");
    return;
  }
  for (const email of emails) {
    const user = await findUserByEmail(admin, email);
    if (!user) {
      console.log(`    ${email}  already absent`);
      continue;
    }
    // Deleting the auth user cascades profiles -> businesses -> the 17
    // business-scoped tables. Bookings/reviews reference the customer too but
    // hang off business_id, so they cascade with the business row.
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error && !/not found/i.test(error.message)) {
      console.error(`    FAILED ${email}: ${error.message}`);
      continue;
    }
    console.log(`    deleted ${email}`);
  }
  console.log("");
}

// ---------------------------------------------------------------------------

async function main() {
  const args = process.argv.slice(2);
  const flagSet = new Set(args.filter((arg) => arg.startsWith("--")));
  const command = args.find((arg) => !arg.startsWith("--")) ?? "create";
  const env = readEnvLocal();
  const admin = buildAdminClient(env, flagSet.has("--force"));

  switch (command) {
    case "create":
      await commandCreate(admin);
      break;
    case "status": {
      const healthy = await commandStatus(admin);
      if (!healthy) process.exit(1);
      break;
    }
    case "delete":
      await commandDelete(admin, flagSet.has("--yes"));
      break;
    default:
      fail(`Unknown command "${command}". Use: create | status | delete`);
  }
}

main().catch((error) => {
  console.error(`\n  ERROR  ${error instanceof Error ? error.message : error}\n`);
  process.exit(1);
});
