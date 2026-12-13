/**
 * Throwaway TEST ACCOUNTS for manual QA.
 *
 *   node scripts/test-accounts.mjs [create]      create or repair all four
 *   node scripts/test-accounts.mjs status        report what actually exists
 *   node scripts/test-accounts.mjs reset         blank the ONBOARDING pair
 *   node scripts/test-accounts.mjs delete --yes  remove them entirely
 *
 * Two classes of account:
 *   populated  - filled in, with booking history, clients and a review. For
 *                exercising the app after onboarding.
 *   onboarding - blank. For walking the onboarding wizards repeatedly; `reset`
 *                returns them to exactly the state `create` produces.
 *
 * ---------------------------------------------------------------------------
 * WHY THIS IS A SCRIPT AND NOT AN API ROUTE
 *
 * It mints users whose email and phone are pre-confirmed, using the service-role
 * key. Anything under src/app/api/** is compiled into the production bundle and
 * is one bad guard away from being a live endpoint that does exactly that.
 * (The one exception is the reset route, which needs the same blanking logic at
 * runtime - hence the shared src/lib/testAccounts.shapes.mjs.)
 *
 * WHY IT CONFIRMS AT THE AUTH LEVEL RATHER THAN SETTING PROFILE FLAGS
 *
 * Setting profiles.email_verified / phone_verified by hand does NOT work:
 * /api/account/sync-verification unconditionally overwrites both columns from
 * auth.users every 20s from any dashboard, and bootstrap/bookings/booking-intent
 * read auth.users.phone_confirmed_at directly. Only createUser with
 * email_confirm/phone_confirm is durable.
 * ---------------------------------------------------------------------------
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  TEST_ACCOUNTS,
  testAccountPassword,
  TEST_SERVICE_IDS,
  TEST_BOOKING_IDS,
  TEST_CLIENT_IDS,
  TEST_REVIEW_ID,
  TERMS_VERSION,
  TEST_BATCH,
  blankProfileRow,
  CUSTOMER_OWNED_TABLES,
  GIFT_CARD_CUSTOMER_COLUMNS,
} from "../src/lib/testAccounts.shapes.mjs";

const EXPECTED_PROJECT_REF = process.env.TEST_SUPABASE_PROJECT_REF;
if (!EXPECTED_PROJECT_REF) throw new Error("Set TEST_SUPABASE_PROJECT_REF to a disposable test project.");
const DAY_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------

function fail(message) {
  console.error(`\n  ERROR  ${message}\n`);
  process.exit(1);
}

/** Same hand-parser as scripts/verify-supabase-data.ts, for consistency. */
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
  if (!serviceKey) fail("SUPABASE_SERVICE_ROLE_KEY is not set in .env.local. The admin API needs it.");

  const ref = /https:\/\/([a-z0-9]+)\.supabase\./.exec(url)?.[1];
  if (ref !== EXPECTED_PROJECT_REF && !force) {
    fail(
      `Refusing to run: NEXT_PUBLIC_SUPABASE_URL points at project "${ref ?? url}", not "${EXPECTED_PROJECT_REF}". ` +
        `Pass --force if this is deliberate.`
    );
  }

  return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** supabase-js has no getUserByEmail, so this pages through listUsers. */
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

async function listMarkedTestUsers(admin) {
  const found = [];
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listUsers failed: ${error.message}`);
    const users = data.users ?? [];
    found.push(...users.filter((user) => user.app_metadata?.test_account === true));
    if (users.length < 200) break;
  }
  return found;
}

function describePostgrestError(error, context) {
  const code = error.code ?? "";
  if (code === "42P01" || code === "PGRST205") {
    return `${context}: table missing. Migration 0001 may not be applied to this project.`;
  }
  if (code === "42703") {
    return `${context}: column does not exist - the live schema has drifted. ${error.message}`;
  }
  if (code === "23514") {
    return `${context}: CHECK constraint violated (${error.message}). If this is businesses.trust_state, migration 0007 has not been applied.`;
  }
  return `${context}: ${error.message}${error.details ? ` | ${error.details}` : ""}${error.hint ? ` | hint: ${error.hint}` : ""}`;
}

// ---------------------------------------------------------------------------
// Auth users
// ---------------------------------------------------------------------------

async function upsertAuthUser(admin, account) {
  const attributes = {
    email: account.email,
    password: testAccountPassword(),
    phone: account.phone,
    email_confirm: true,
    phone_confirm: true,
    user_metadata: {
      displayName: account.displayName,
      nickname: account.nickname,
      phoneNumber: account.phone,
      role: account.role,
      acceptedTerms: true,
      ...(account.companyName ? { companyName: account.companyName } : {}),
    },
    // Read by no application code EXCEPT the reset route's guard. Because
    // app_metadata is writable only with the service role, no real user can
    // ever carry test_account_kind - which is what makes the unauthenticated
    // reset endpoint safe.
    app_metadata: {
      test_account: true,
      test_account_label: account.label,
      test_account_kind: account.kind,
      test_account_batch: TEST_BATCH,
    },
  };

  const existing = await findUserByEmail(admin, account.email);
  if (existing) {
    const { data, error } = await admin.auth.admin.updateUserById(existing.id, attributes);
    if (error) throw new Error(`updateUserById(${account.email}) failed: ${error.message}`);
    return { user: data.user, repaired: true };
  }

  const { data, error } = await admin.auth.admin.createUser(attributes);
  if (!error) return { user: data.user, repaired: false };

  if (/already.*registered|email_exists/i.test(error.message)) {
    const raced = await findUserByEmail(admin, account.email);
    if (raced) {
      const { data: repaired, error: repairError } = await admin.auth.admin.updateUserById(raced.id, attributes);
      if (repairError) throw new Error(`updateUserById(${account.email}) failed: ${repairError.message}`);
      return { user: repaired.user, repaired: true };
    }
  }
  if (/phone.*(exists|taken|registered)/i.test(error.message)) {
    throw new Error(
      `Phone ${account.phone} is already attached to a different user. Free it or change the number - ` +
        `this script will not silently reassign a phone number.`
    );
  }
  throw new Error(`createUser(${account.email}) failed: ${error.message}`);
}

async function ensurePhoneConfirmed(admin, user, account) {
  if (user.phone_confirmed_at) return { confirmed: true, user };
  const { data, error } = await admin.auth.admin.updateUserById(user.id, { phone: account.phone, phone_confirm: true });
  if (error) return { confirmed: false, user, error: error.message };
  return { confirmed: Boolean(data.user?.phone_confirmed_at), user: data.user ?? user };
}

// ---------------------------------------------------------------------------
// Row shapes - populated accounts
// ---------------------------------------------------------------------------

function populatedProfileRow(account, uid, now) {
  const base = {
    id: uid,
    email: account.email,
    role: account.role,
    display_name: account.displayName,
    nickname: account.nickname,
    phone_number: account.phone,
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
    extra: {
      isTestAccount: true,
      testAccountLabel: account.label,
      testAccountKind: "populated",
      testAccountBatch: TEST_BATCH,
      createdAt: now,
      termsVersion: TERMS_VERSION,
      termsAcceptedAt: now,
      referralCode: uid.slice(0, 8).toUpperCase(),
      onboarding: {
        schemaVersion: 1,
        accountType: account.role,
        currentStep: 5,
        completedSteps: [1, 2, 3, 4, 5],
        completed: true,
        updatedAt: now,
      },
      onboardingCompletedAt: now,
    },
  };

  if (account.role === "customer") {
    base.recommendation_preferences = {
      schemaVersion: 1,
      services: ["Hair & Styling"],
      country: "GB",
      city: "London",
      postcode: "N1",
      latitude: 51.5362,
      longitude: -0.1033,
      radiusKm: 10,
      deliveryModes: ["physical"],
      timing: "flexible",
      preferredTimes: ["Morning"],
      budgetByCategory: { "Hair & Styling": { max: 15000, currency: "GBP" } },
      languages: ["English"],
      accessibility: [],
      practitionerPreference: "no_preference",
      sensitivePreferencesConsent: false,
    };
    base.extra.location = "London";
    base.extra.postcode = "N1";
    base.extra.interests = ["Hair & Styling"];
  } else {
    base.extra.ownerBirthdayDay = 1;
    base.extra.ownerBirthdayMonth = 1;
    base.extra.ownerAgeVerifiedAt = now;
  }
  return base;
}

const SERVICE_DEFS = [
  { id: TEST_SERVICE_IDS[0], name: "TEST Cut & Blow Dry", priceMajor: 45, minutes: 60 },
  { id: TEST_SERVICE_IDS[1], name: "TEST Balayage", priceMajor: 120, minutes: 120 },
];

function businessRow(account, uid) {
  return {
    id: uid,
    owner_id: uid,
    company_name: account.companyName,
    business_name: "TEST Salon (throwaway)",
    slug: "test-salon",
    business_phone: account.phone,
    borough: "Islington",
    listing_status: "published",
    // Valid under migration 0007's widened CHECK. Before 0007 only
    // pending|verified|rejected were allowed and every onboarding save failed.
    trust_state: "verified",
    plan_id: "free",
    rating_sum: 5,
    rating_count: 1,
    matching_profile: {
      schemaVersion: 1,
      country: "GB",
      city: "London",
      localArea: "Islington",
      postcode: "N1",
      latitude: 51.5362,
      longitude: -0.1033,
      serviceRadiusKm: 15,
      deliveryModes: ["physical"],
      currency: "GBP",
      timezone: "Europe/London",
      languages: ["English", "Türkçe"],
      accessibility: [],
      availability: { sameDay: true, evenings: true, weekends: true, maxAdvanceDays: 90 },
      services: SERVICE_DEFS.map((s) => ({
        id: s.id,
        name: s.name,
        category: "Hair & Styling",
        price: s.priceMajor,
        currency: "GBP",
        duration: s.minutes,
      })),
    },
    hours: [
      { day: "Monday", open: "09:00", close: "18:00", isClosed: false },
      { day: "Tuesday", open: "09:00", close: "18:00", isClosed: false },
      { day: "Wednesday", open: "09:00", close: "18:00", isClosed: false },
      { day: "Thursday", open: "09:00", close: "18:00", isClosed: false },
      { day: "Friday", open: "09:00", close: "18:00", isClosed: false },
      { day: "Saturday", open: "10:00", close: "16:00", isClosed: true },
      { day: "Sunday", open: "10:00", close: "16:00", isClosed: true },
    ],
    staff: [],
    // soloOperator + description + cover keep the account clear of the
    // mandatory Get Started gate, so it lands on the real dashboard for QA.
    logo: "/avatars/elegant_lady_logo.jpg",
    header_image: "/cat_hair_1783603331280.jpg",
    settings: { soloOperator: true },
    extra: {
      isTestAccount: true,
      testAccountLabel: account.label,
      businessEmail: account.email,
      publishEmail: false,
      publishPhone: false,
      publishAddress: false,
      description: "Throwaway QA salon for exercising the booking platform end to end.",
      primaryCategory: "Hair & Styling",
      secondaryCategories: [],
      legalName: account.companyName,
      legalStructure: "sole_trader",
      authorizedRepresentative: true,
      insuranceConfirmed: true,
    },
  };
}

function serviceRows(businessId) {
  const shared = {
    business_id: businessId,
    category: "Hair & Styling",
    currency: "GBP",
    delivery_modes: ["physical"],
    lead_time_hours: 24,
    active: true,
    staff_ids: [],
    // `source: onboarding` matters - /api/account/onboarding deletes exactly
    // these before reinserting, so a real onboarding run replaces them rather
    // than duplicating.
    extra: { source: "onboarding", schemaVersion: 1, isTestAccount: true },
  };
  return SERVICE_DEFS.map((s) => ({
    ...shared,
    id: s.id,
    name: s.name,
    duration_minutes: s.minutes,
    price_minor: s.priceMajor * 100,
  }));
}

/**
 * Five bookings spanning every status so each dashboard filter has data.
 *
 * Gotchas encoded here:
 *  - `created_at` is bigint NOT NULL with NO DEFAULT (epoch millis).
 *  - `price` is MAJOR units (45), unlike services.price_minor (4500) - see
 *    BookingCalendar.tsx, which renders `£{price}` directly.
 *  - status CHECK: booked|confirmed|completed|cancelled|no_show
 *  - channel CHECK: marketplace|widget|direct
 */
function bookingRows(businessUid, customerUid, customerAccount, now) {
  const at = (offsetDays, hour) => {
    const d = new Date(now + offsetDays * DAY_MS);
    d.setHours(hour, 0, 0, 0);
    return d;
  };
  const plan = [
    { offset: -21, hour: 11, status: "completed", service: 0 },
    { offset: -7, hour: 14, status: "completed", service: 1 },
    { offset: 5, hour: 10, status: "confirmed", service: 0 },
    { offset: -14, hour: 16, status: "cancelled", service: 0, reason: "Customer rescheduled" },
    { offset: -30, hour: 9, status: "no_show", service: 0 },
  ];

  return plan.map((entry, index) => {
    const start = at(entry.offset, entry.hour);
    const def = SERVICE_DEFS[entry.service];
    const end = new Date(start.getTime() + def.minutes * 60_000);
    return {
      id: TEST_BOOKING_IDS[index],
      business_id: businessUid,
      business_name: "TEST Salon (throwaway)",
      customer_id: customerUid,
      customer_name: customerAccount.displayName,
      customer_email: customerAccount.email,
      customer_phone: customerAccount.phone,
      staff_id: null,
      staff_name: "Any available professional",
      service_id: def.id,
      service_name: def.name,
      price: def.priceMajor,
      duration_mins: def.minutes,
      date_str: start.toISOString().slice(0, 10),
      time_str: `${String(start.getHours()).padStart(2, "0")}:00`,
      start_ms: start.getTime(),
      end_ms: end.getTime(),
      status: entry.status,
      channel: "marketplace",
      ...(entry.reason ? { cancellation_reason: entry.reason } : {}),
      created_at: start.getTime() - 3 * DAY_MS,
    };
  });
}

/** booking_slots is a shared-PK mirror: id has no default and MUST equal the booking id. */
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

/** clients uses a `data` jsonb column, NOT `extra`. */
function clientRows(businessUid, customerAccount, now) {
  const iso = (offset) => new Date(now + offset * DAY_MS).toISOString().slice(0, 10);
  return [
    {
      id: TEST_CLIENT_IDS[0],
      business_id: businessUid,
      name: customerAccount.displayName,
      email: customerAccount.email,
      phone: customerAccount.phone,
      status: "Active",
      last_visit: iso(-7),
      total_spent: 165,
      visit_count: 2,
      cancel_count: 1,
      no_show_count: 1,
      data: { isTestAccount: true },
    },
    {
      id: TEST_CLIENT_IDS[1],
      business_id: businessUid,
      name: "TEST Aylin Demir",
      email: "aylin.demir@example.com",
      phone: "+447700900010",
      status: "Active",
      last_visit: iso(-30),
      total_spent: 120,
      visit_count: 1,
      cancel_count: 0,
      no_show_count: 0,
      data: { isTestAccount: true },
    },
    {
      id: TEST_CLIENT_IDS[2],
      business_id: businessUid,
      name: "TEST Meryem Kaya",
      email: "meryem.kaya@example.com",
      phone: "+447700900011",
      status: "Active",
      last_visit: iso(-60),
      total_spent: 45,
      visit_count: 1,
      cancel_count: 0,
      no_show_count: 0,
      data: { isTestAccount: true },
    },
  ];
}

/** reviews: customer_id NOT NULL, UNIQUE(business_id, customer_id), created_at bigint no default. */
function reviewRow(businessUid, customerUid, customerAccount, now) {
  return {
    id: TEST_REVIEW_ID,
    business_id: businessUid,
    business_name: "TEST Salon (throwaway)",
    customer_id: customerUid,
    customer_name: customerAccount.displayName,
    rating: 5,
    comment: "TEST review - balayage came out exactly as discussed and the salon was spotless.",
    created_at: now - 6 * DAY_MS,
  };
}

// ---------------------------------------------------------------------------
// Reset (shared with /api/dev/reset-test-account)
// ---------------------------------------------------------------------------

/**
 * Returns an onboarding account to the exact state `create` produces.
 *
 * Business: deleting the businesses row cascades all 17 business-scoped tables.
 * Customer: only loyalty_accounts and reviews cascade off profiles - everything
 * else is `on delete set null` and would survive with its PII intact, so those
 * rows are deleted explicitly here.
 */
export async function blankAccount(admin, account, uid) {
  if (account.role === "business") {
    await admin.from("businesses").delete().eq("id", uid);
  } else {
    // booking_slots has no customer_id; it mirrors bookings on a shared PK.
    const { data: ownedBookings } = await admin.from("bookings").select("id").eq("customer_id", uid);
    const bookingIds = (ownedBookings ?? []).map((row) => row.id);
    if (bookingIds.length > 0) await admin.from("booking_slots").delete().in("id", bookingIds);

    for (const table of CUSTOMER_OWNED_TABLES) {
      const { error } = await admin.from(table).delete().eq("customer_id", uid);
      if (error && error.code !== "42P01" && error.code !== "PGRST205") {
        console.warn(`  reset: ${table} cleanup: ${error.message}`);
      }
    }
    for (const column of GIFT_CARD_CUSTOMER_COLUMNS) {
      await admin.from("gift_cards").delete().eq(column, uid);
    }

    // Sweep rows a PREVIOUS delete already orphaned: customer_id is now null but
    // the plain-text contact columns still hold this account's details.
    await admin.from("bookings").delete().eq("customer_email", account.email);
    await admin.from("vouchers").delete().eq("customer_email", account.email);
    await admin.from("waitlist").delete().eq("customer_phone", account.phone);
  }

  // The profiles row is UPDATED, never deleted - see blankProfileRow.
  const { error } = await admin.from("profiles").upsert(blankProfileRow(account, uid), { onConflict: "id" });
  if (error) throw new Error(describePostgrestError(error, "blank profile"));
}

// ---------------------------------------------------------------------------
// create
// ---------------------------------------------------------------------------

async function commandCreate(admin) {
  const now = Date.now();
  const uids = {};
  let partial = false;

  // Pass 1: auth users + profiles. Bookings and reviews need the customer's uid
  // while seeding the business, so every uid must exist before pass 2.
  for (const account of TEST_ACCOUNTS) {
    console.log(`\n  ${account.kind.toUpperCase().padEnd(10)} ${account.role.padEnd(8)} ${account.email}`);

    const { user, repaired } = await upsertAuthUser(admin, account);
    uids[account.label] = user.id;
    console.log(`    auth user      ${repaired ? "repaired" : "created"}  ${user.id}`);

    const phoneResult = await ensurePhoneConfirmed(admin, user, account);
    if (!phoneResult.confirmed) {
      console.error(
        `\n  ERROR  Could not set phone_confirmed_at for ${account.email}` +
          (phoneResult.error ? ` (${phoneResult.error})` : "") +
          `\n\n  Without it, bookings and payments reject this account with 403 and` +
          `\n  sync-verification resets profiles.phone_verified within 20s.` +
          `\n\n  Fix by hand in the Supabase SQL editor:\n` +
          `\n    update auth.users set phone_confirmed_at = now() where email = '${account.email}';\n`
      );
      process.exit(1);
    }

    if (account.kind === "onboarding") {
      // Identical code path to `reset`, so "created" and "reset" cannot diverge.
      await blankAccount(admin, account, user.id);
      console.log(`    profile row    blank (onboarding_completed=false, no extra.onboarding)`);
      continue;
    }

    const { error: profileError } = await admin
      .from("profiles")
      .upsert(populatedProfileRow(account, user.id, now), { onConflict: "id" });
    if (profileError) {
      console.error(`    ${describePostgrestError(profileError, "profiles upsert")}`);
      partial = true;
      continue;
    }
    console.log(`    profile row    populated (role=${account.role}, onboarding_completed=true)`);
  }

  // Pass 2: relational data for the populated pair.
  const bizAccount = TEST_ACCOUNTS.find((a) => a.label === "test-business");
  const custAccount = TEST_ACCOUNTS.find((a) => a.label === "test-customer");
  const bizUid = uids["test-business"];
  const custUid = uids["test-customer"];

  if (bizUid && custUid) {
    console.log(`\n  SEED DATA  for ${bizAccount.email}`);
    const steps = [
      ["businesses", () => admin.from("businesses").upsert(businessRow(bizAccount, bizUid), { onConflict: "id" })],
      ["services", () => admin.from("services").upsert(serviceRows(bizUid), { onConflict: "id" })],
    ];
    for (const [label, run] of steps) {
      const { error } = await run();
      if (error) {
        console.error(`    ${describePostgrestError(error, `${label} upsert`)}`);
        partial = true;
      } else {
        console.log(`    ${label.padEnd(14)} ok`);
      }
    }

    const bookings = bookingRows(bizUid, custUid, custAccount, now);
    const relational = [
      ["bookings", () => admin.from("bookings").upsert(bookings, { onConflict: "id" })],
      ["booking_slots", () => admin.from("booking_slots").upsert(bookingSlotRows(bookings), { onConflict: "id" })],
      ["clients", () => admin.from("clients").upsert(clientRows(bizUid, custAccount, now), { onConflict: "id" })],
      ["reviews", () => admin.from("reviews").upsert(reviewRow(bizUid, custUid, custAccount, now), { onConflict: "id" })],
    ];
    for (const [label, run] of relational) {
      const { error } = await run();
      if (error) {
        console.error(`    ${describePostgrestError(error, `${label} upsert`)}`);
        partial = true;
      } else {
        console.log(`    ${label.padEnd(14)} ok`);
      }
    }
  }

  console.log("\n  ------------------------------------------------------------");
  console.log("  Sign in with:\n");
  for (const account of TEST_ACCOUNTS) {
    const where = account.role === "business" ? "/business/login" : "/customer";
    console.log(`    ${account.kind.padEnd(10)} ${account.email}`);
    console.log(`               (password: $TEST_ACCOUNTS_PASSWORD)   ->  ${where}`);
  }
  console.log("\n  Blank the onboarding pair:  npm run test:accounts:reset");
  console.log("  Remove everything:          npm run test:accounts:delete -- --yes");
  console.log("  ------------------------------------------------------------\n");

  if (partial) {
    console.error("  Auth users exist but some data rows failed. See the errors above.\n");
    process.exit(2);
  }
}

// ---------------------------------------------------------------------------
// reset
// ---------------------------------------------------------------------------

async function commandReset(admin, kind) {
  const targets = TEST_ACCOUNTS.filter((account) => account.kind === kind);
  if (targets.length === 0) fail(`No accounts of kind "${kind}".`);

  console.log(`\n  Blanking ${targets.length} ${kind} account(s)...\n`);
  for (const account of targets) {
    const user = await findUserByEmail(admin, account.email);
    if (!user) {
      console.log(`    ${account.email}  MISSING - run \`npm run test:accounts\` first`);
      continue;
    }
    await blankAccount(admin, account, user.id);
    console.log(`    ${account.email}  reset`);
  }
  console.log("\n  Both wizards will now start from the beginning.\n");
}

// ---------------------------------------------------------------------------
// status
// ---------------------------------------------------------------------------

async function commandStatus(admin) {
  let allGood = true;

  for (const account of TEST_ACCOUNTS) {
    console.log(`\n  ${account.kind.toUpperCase().padEnd(10)} ${account.role.padEnd(8)} ${account.email}`);
    const user = await findUserByEmail(admin, account.email);
    if (!user) {
      console.log("    auth user      MISSING");
      allGood = false;
      continue;
    }

    const emailOk = Boolean(user.email_confirmed_at);
    const phoneOk = Boolean(user.phone_confirmed_at);
    console.log(`    auth user      ${user.id}`);
    console.log(`    confirmed      email=${emailOk ? "yes" : "NO"}  phone=${phoneOk ? "yes" : "NO"}`);
    console.log(`    kind marker    ${user.app_metadata?.test_account_kind ?? "MISSING"}`);
    if (!emailOk || !phoneOk || user.app_metadata?.test_account_kind !== account.kind) allGood = false;

    const { data: profile, error } = await admin
      .from("profiles")
      .select("role, onboarding_completed, display_name, recommendation_preferences, extra")
      .eq("id", user.id)
      .maybeSingle();
    if (error || !profile) {
      console.log(`    profile        ${error ? describePostgrestError(error, "read") : "MISSING"}`);
      allGood = false;
      continue;
    }

    if (account.kind === "onboarding") {
      // Assert the INVERSE. A status that cannot detect a dirty onboarding
      // account is useless for a repeat-testing workflow.
      // recommendation_preferences is NOT NULL, so blank is {} - and `!{}` is
      // false. Check for emptiness, not falsiness.
      const prefs = profile.recommendation_preferences;
      const noPrefs = !prefs || Object.keys(prefs).length === 0;
      const clean =
        profile.onboarding_completed === false &&
        !profile.display_name &&
        noPrefs &&
        !profile.extra?.onboarding;
      console.log(`    state          ${clean ? "BLANK - ready for onboarding" : "DIRTY - run npm run test:accounts:reset"}`);
      if (account.role === "business") {
        const { data: biz } = await admin.from("businesses").select("id").eq("id", user.id).maybeSingle();
        console.log(`    business row   ${biz ? "PRESENT (should be absent)" : "absent - correct"}`);
        if (biz) allGood = false;
      }
      if (!clean) allGood = false;
      continue;
    }

    console.log(`    profile        role=${profile.role}, onboarding_completed=${profile.onboarding_completed}`);
    if (profile.role !== account.role || profile.onboarding_completed !== true) allGood = false;

    if (account.role === "business") {
      const { data: biz } = await admin.from("businesses").select("business_name, listing_status, trust_state").eq("id", user.id).maybeSingle();
      console.log(`    business       ${biz ? `${biz.business_name} (${biz.listing_status}, ${biz.trust_state})` : "MISSING"}`);
      if (!biz) allGood = false;

      for (const [table, min] of [["services", 2], ["bookings", 5], ["clients", 3], ["reviews", 1]]) {
        const { count } = await admin.from(table).select("id", { count: "exact", head: true }).eq("business_id", user.id);
        const actual = count ?? 0;
        console.log(`    ${table.padEnd(14)} ${actual}${actual >= min ? "" : `  <- expected at least ${min}`}`);
        if (actual < min) allGood = false;
      }
    } else {
      const { count } = await admin.from("bookings").select("id", { count: "exact", head: true }).eq("customer_id", user.id);
      console.log(`    bookings       ${count ?? 0}`);
    }
  }

  console.log(`\n  ${allGood ? "All four test accounts are healthy." : "Something is off - see above."}\n`);
  return allGood;
}

// ---------------------------------------------------------------------------
// delete
// ---------------------------------------------------------------------------

async function commandDelete(admin, { yes, allTestAccounts, kind }) {
  const marked = await listMarkedTestUsers(admin);
  const pool = kind ? TEST_ACCOUNTS.filter((a) => a.kind === kind) : TEST_ACCOUNTS;
  const knownEmails = new Set(pool.map((account) => account.email.toLowerCase()));

  // Both the marker AND a known email by default, so a typo cannot widen the
  // blast radius.
  const candidates = allTestAccounts
    ? marked
    : marked.filter((user) => knownEmails.has((user.email ?? "").toLowerCase()));

  if (candidates.length === 0) {
    console.log("\n  No matching test accounts found. Nothing to do.\n");
    return;
  }

  console.log("\n  About to permanently delete:\n");
  for (const user of candidates) {
    console.log(`    ${user.email}  ${user.id}  (${user.app_metadata?.test_account_label ?? "unlabelled"})`);
  }
  console.log("\n  Everything cascading from these users goes too.\n");

  if (!yes) {
    console.log("  Nothing deleted. Re-run with --yes to confirm.\n");
    return;
  }

  let deleted = 0;
  for (const user of candidates) {
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error && !/not found/i.test(error.message)) {
      console.error(`    FAILED ${user.email}: ${error.message}`);
      continue;
    }
    deleted += 1;
    console.log(`    deleted ${user.email}`);
  }

  const sweep = async (table) => {
    const { data, error } = await admin.from(table).delete().filter("extra->>isTestAccount", "eq", "true").select("id");
    if (error) {
      console.error(`    orphan sweep on ${table} failed: ${error.message}`);
      return 0;
    }
    return (data ?? []).length;
  };
  const orphanProfiles = await sweep("profiles");
  const orphanBusinesses = await sweep("businesses");

  console.log(`\n  Deleted ${deleted} auth user(s).`);
  console.log(
    orphanProfiles || orphanBusinesses
      ? `  Swept ${orphanProfiles} orphan profile(s) and ${orphanBusinesses} orphan business(es).`
      : "  FK cascade removed all dependent rows (0 orphans)."
  );
  console.log("");
}

// ---------------------------------------------------------------------------

async function main() {
  const args = process.argv.slice(2);
  const flags = args.filter((arg) => arg.startsWith("--"));
  const flagSet = new Set(flags);
  const kindFlag = flags.find((f) => f.startsWith("--kind="))?.split("=")[1];
  const command = args.find((arg) => !arg.startsWith("--")) ?? "create";

  const env = readEnvLocal();
  const admin = buildAdminClient(env, flagSet.has("--force"));

  switch (command) {
    case "create":
      await commandCreate(admin);
      break;
    case "reset":
      // Defaults to onboarding so this can never wipe the populated pair.
      await commandReset(admin, kindFlag || "onboarding");
      break;
    case "status": {
      const healthy = await commandStatus(admin);
      if (!healthy) process.exit(1);
      break;
    }
    case "delete":
      await commandDelete(admin, {
        yes: flagSet.has("--yes"),
        allTestAccounts: flagSet.has("--all-test-accounts"),
        kind: kindFlag,
      });
      break;
    default:
      fail(`Unknown command "${command}". Use: create | reset | status | delete`);
  }
}

// Only run as a CLI, so the reset route can import blankAccount without this
// firing.
if (process.argv[1] && process.argv[1].endsWith("test-accounts.mjs")) {
  main().catch((error) => {
    console.error(`\n  ERROR  ${error instanceof Error ? error.message : error}\n`);
    process.exit(1);
  });
}
