/**
 * Shared definitions for the four throwaway test accounts.
 *
 * Plain .mjs with no imports on purpose: it is loaded by BOTH
 *   - scripts/test-accounts.mjs, a bare node process with no bundler and no
 *     access to `server-only` modules or the `@/` alias, and
 *   - src/app/api/dev/reset-test-account/route.ts, inside Next.
 *
 * Keeping the blank shape here (rather than duplicating it) is what guarantees
 * "freshly created" and "freshly reset" are byte-identical states - which is the
 * entire point of the reset.
 */

export const TERMS_VERSION = "2026-07-15";
export const TEST_BATCH = "throwaway-2026-07";

/**
 * QA password comes from the environment, never from source control: this repo
 * is where every reviewer, contractor and CI log can see it, and these
 * accounts have at times existed on the live site. Scripts that need it fail
 * loudly when it is unset rather than falling back to anything guessable.
 */
export function testAccountPassword() {
  const password = process.env.TEST_ACCOUNTS_PASSWORD || "";
  if (!password) {
    throw new Error("Set TEST_ACCOUNTS_PASSWORD to manage QA accounts (never commit it).");
  }
  return password;
}

/**
 * Two classes of account:
 *   populated  - fully filled in, with booking history. For exercising the app.
 *   onboarding - blank. For walking the onboarding wizards, resettable.
 *
 * Emails are on IANA-reserved example.com (never registrable, no MX, so no mail
 * can escape). Phones are Ofcom's 07700 900xxx drama range, never allocated to
 * a real subscriber. Neither can receive a verification code, which is why all
 * four are created auth-level pre-confirmed and onboarding testing starts after
 * the OTP step.
 */
export const TEST_ACCOUNTS = [
  {
    label: "test-business",
    kind: "populated",
    role: "business",
    email: "test.business@example.com",
    phone: "+447700900001",
    displayName: "TEST Business Owner",
    nickname: "TESTBIZ",
    companyName: "TEST Turkan Test Salon Ltd",
  },
  {
    label: "test-customer",
    kind: "populated",
    role: "customer",
    email: "test.customer@example.com",
    phone: "+447700900002",
    displayName: "TEST Customer",
    nickname: "TESTCUST",
  },
  {
    label: "onboarding-business",
    kind: "onboarding",
    role: "business",
    email: "onboarding.business@example.com",
    phone: "+447700900003",
    displayName: "TEST Onboarding Business",
    nickname: "ONBIZ",
    companyName: "TEST Onboarding Salon Ltd",
  },
  {
    label: "onboarding-customer",
    kind: "onboarding",
    role: "customer",
    email: "onboarding.customer@example.com",
    phone: "+447700900004",
    displayName: "TEST Onboarding Customer",
    nickname: "ONCUST",
  },
];

export const ONBOARDING_EMAILS = TEST_ACCOUNTS.filter((a) => a.kind === "onboarding").map((a) => a.email);

/** Fixed uuids so upserts update rather than append on every re-run. */
export const TEST_SERVICE_IDS = [
  "aaaaaaaa-0000-4000-8000-000000000001",
  "aaaaaaaa-0000-4000-8000-000000000002",
];
export const TEST_BOOKING_IDS = [
  "bbbbbbbb-0000-4000-8000-000000000001",
  "bbbbbbbb-0000-4000-8000-000000000002",
  "bbbbbbbb-0000-4000-8000-000000000003",
  "bbbbbbbb-0000-4000-8000-000000000004",
  "bbbbbbbb-0000-4000-8000-000000000005",
];
export const TEST_CLIENT_IDS = [
  "cccccccc-0000-4000-8000-000000000001",
  "cccccccc-0000-4000-8000-000000000002",
  "cccccccc-0000-4000-8000-000000000003",
];
export const TEST_REVIEW_ID = "dddddddd-0000-4000-8000-000000000001";

/**
 * The blank profile an onboarding account must be in.
 *
 * NOTE: the profiles ROW IS KEPT, never deleted. /api/account/onboarding uses
 * `.update().eq("id", uid)`, and in PostgREST an UPDATE matching zero rows
 * returns SUCCESS with no error - so against a missing profile the whole wizard
 * would appear to save while writing nothing at all.
 */
export function blankProfileRow(account, uid) {
  return {
    id: uid,
    email: account.email,
    role: account.role,
    // Verification stays intact - it is not part of what onboarding collects,
    // and these contacts can never receive a real code anyway.
    phone_number: account.phone,
    email_verified: true,
    phone_verified: true,
    accepted_terms: true,

    // Everything onboarding is supposed to collect, cleared.
    display_name: null,
    nickname: null,
    avatar: null,
    date_of_birth: null,
    birthday_day: null,
    birthday_month: null,
    birthday_confirmed: false,
    age_verified_at: null,
    // NOT NULL with default '{}' - an empty object is the blank state, null
    // violates the constraint. Readers gate on `preferences?.services?.length`,
    // so {} behaves as "nothing chosen yet".
    recommendation_preferences: {},
    onboarding_completed: false,

    // Replaced wholesale, and deliberately WITHOUT an `onboarding` key:
    // src/app/customer/dashboard/page.tsx treats extra.onboarding.completed as
    // "done" and would skip the tester straight past the wizard.
    extra: {
      isTestAccount: true,
      testAccountLabel: account.label,
      testAccountKind: "onboarding",
      testAccountBatch: TEST_BATCH,
      createdAt: Date.now(),
    },
  };
}

/**
 * Tables holding customer-owned rows that do NOT cascade when a profile is
 * removed - they are `on delete set null`, so the row survives with its
 * plain-text name/email/phone columns still populated. A reset has to delete
 * these explicitly or the "blank" account keeps its history and its PII.
 *
 * Order matters: children before parents.
 */
export const CUSTOMER_OWNED_TABLES = [
  "bookings",
  "reviews",
  "loyalty_accounts",
  "orders",
  "vouchers",
  "waitlist",
  "promotion_redemptions",
];

/** gift_cards references a profile through TWO columns, easy to miss. */
export const GIFT_CARD_CUSTOMER_COLUMNS = ["purchaser_id", "owner_id"];
