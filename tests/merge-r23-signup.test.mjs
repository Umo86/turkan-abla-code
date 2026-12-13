// Merge of review/site-fixes (business sign-up rebuild, r22) into r23/qa-fixes:
// the places where the two branches had to agree on ONE rule.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { cleanInstagram, cleanOpeningHours, defaultOpeningHours } from "../src/lib/businessFields.ts";
import { normalizeSocialLink } from "../src/lib/socialLinks.ts";
import { hoursProblems } from "../src/lib/hoursValidation.ts";
import { instagramForForm, validateExtras } from "../src/lib/setupSections.ts";
import { describeChecklist, hasPricedService } from "../src/lib/setupChecklist.ts";
import { isBookable } from "../src/lib/businessSetup.ts";
import { isOfferableService } from "../src/lib/serviceValidation.ts";
import { ownerTakesAppointments } from "../src/lib/bookableTeam.ts";
import { planBusinessStep } from "../src/lib/businessOnboarding.ts";
import { chosenPrimaryCategory } from "../src/lib/businessCategory.ts";
import { publicHiddenReason } from "../src/lib/publicDataSafety.mjs";
import { creditReferrerOnce } from "../src/lib/referralCredit.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const NOW = 1_764_000_000_000;

// --------------------------------------------------------------- Instagram

test("Instagram: checklist and profile editor store the same canonical link", () => {
  for (const typed of ["@salon.london", "salon.london", "instagram.com/salon.london", "https://m.instagram.com/salon.london/?hl=tr"]) {
    const editor = normalizeSocialLink("Instagram", typed);
    const checklist = validateExtras({ instagram: typed, website: "" }, {}, NOW);
    assert.equal(editor.ok, true);
    assert.equal(checklist.ok, true);
    assert.equal(editor.url, "https://www.instagram.com/salon.london/", typed);
    assert.equal(checklist.extra.socials[0].url, editor.url, typed);
    assert.equal(cleanInstagram(typed).value, editor.url);
  }
  // The checklist form reads Instagram back from the socials list the editor edits.
  assert.equal(instagramForForm([{ platform: "Instagram", url: "https://www.instagram.com/salon.london/" }]), "@salon.london");
  assert.equal(instagramForForm([]), "");
  // Replacing it in the checklist keeps the other links, one Instagram entry.
  const again = validateExtras({ instagram: "@new_name", website: "" }, { socials: [{ platform: "Instagram", url: "https://www.instagram.com/old/" }, { platform: "TikTok", url: "https://www.tiktok.com/@x" }] }, NOW);
  assert.deepEqual(again.extra.socials.map((s) => s.url), ["https://www.instagram.com/new_name/", "https://www.tiktok.com/@x"]);
});

test("Instagram: the checklist form uses the shared normaliser, not its own cleaner", () => {
  const fields = read("src/lib/businessFields.ts");
  assert.match(fields, /normalizeSocialLink\("Instagram"/);
  const body = fields.slice(fields.indexOf("export function cleanInstagram"), fields.indexOf("export function cleanPostcode"));
  assert.doesNotMatch(body, /instagram\\?\.com/i, "no private Instagram URL parsing left in cleanInstagram");
});

// ------------------------------------------------------------ opening hours

test("hours: wizard step 5 / checklist and the profile editor refuse the same days", () => {
  const overnight = defaultOpeningHours().map((d) => (d.day === "Friday" ? { ...d, open: "18:00", close: "09:00" } : d));
  const wizard = cleanOpeningHours(overnight);
  assert.equal(wizard.ok, false);
  assert.deepEqual(Object.keys(wizard.errors), ["hours.Friday"]);
  assert.deepEqual(hoursProblems(overnight, "isClosed").map((p) => p.day), ["Friday"]);
  const equal = defaultOpeningHours().map((d) => (d.day === "Monday" ? { ...d, open: "09:00", close: "09:00" } : d));
  assert.equal(cleanOpeningHours(equal).ok, false);
  // Defaults (Mon-Sat 09:00-18:00) pass both.
  assert.equal(cleanOpeningHours(defaultOpeningHours()).ok, true);
  assert.equal(hoursProblems(defaultOpeningHours(), "isClosed").length, 0);
  // The checklist "Confirm your opening hours" goes through the same planner step.
  const business = { business_name: "Ayşe Hair", matching_profile: { country: "GB" }, extra: {}, settings: {}, hours: [] };
  const result = planBusinessStep("hours", { hours: overnight }, false, "owner-1", { business, profile: { country: "GB" }, now: NOW });
  assert.equal(result.ok, false);
  assert.equal(result.errors["hours.Friday"], "invalid_hours");
});

test("hours and socials: the profile route answers with the same `fields` shape as the checklist", () => {
  const route = read("src/app/api/account/business-profile/route.ts");
  assert.match(route, /code: "hours_invalid", fields/);
  assert.match(route, /code: "social_invalid", fields/);
  assert.match(route, /code: "invalid_fields", fields: fieldErrors/);
  const editor = read("src/components/BusinessProfileEditor.tsx");
  assert.match(editor, /result\.fields/);
  assert.match(editor, /cleanWebsite\(/);
});

// ----------------------------------------------------------- free services

test("go-live 'Add your first service': priced above 0, or explicitly marked free", () => {
  assert.equal(hasPricedService([{ price_minor: 0, active: true }]), false, "a legacy £0 row not marked free does not count");
  assert.equal(hasPricedService([{ price_minor: 0, active: true, free: true }]), true);
  assert.equal(hasPricedService([{ price_minor: 0, active: false, free: true }]), false);
  assert.equal(hasPricedService([{ price_minor: 2500, active: true }]), true);
  assert.equal(isOfferableService({ price_minor: 0, extra: { free: true } }), true);
  const hours = defaultOpeningHours();
  assert.equal(isBookable({ hours, services: [{ price_minor: 0, active: true, extra: { free: true } }] }), true);
  assert.equal(isBookable({ hours, services: [{ price_minor: 0, active: true }] }), false);
  const items = describeChecklist({ matching: { country: "GB" }, extra: {}, hours, services: [{ price_minor: 0, active: true, free: true }], staffCount: 0 });
  assert.equal(items.find((i) => i.id === "services").done, true);
  // The server snapshot passes the flag through (and nothing else of services.extra).
  assert.match(read("src/lib/businessSetupServer.ts"), /free: \(service\.extra as Record<string, unknown> \| null\)\?\.free === true/);
});

// --------------------------------------------------------------------- team

test("team: a solo operator is always bookable; the flags stay coherent", () => {
  assert.equal(ownerTakesAppointments({}), true);
  assert.equal(ownerTakesAppointments({ ownerTakesAppointments: false }), false);
  assert.equal(ownerTakesAppointments({ soloOperator: true, ownerTakesAppointments: false }), true);
  const business = { business_name: "Ayşe Hair", matching_profile: { country: "GB" }, extra: {}, settings: {}, hours: [] };
  const solo = planBusinessStep("business", { businessName: "Ayşe Hair", businessKind: "salon", teamSize: "solo" }, false, "owner-1", { business, profile: { country: "GB" }, now: NOW });
  assert.equal(solo.ok, true);
  assert.equal(solo.plan.settings.soloOperator, true);
  assert.equal(solo.plan.settings.ownerTakesAppointments, true);
  const settingsRoute = read("src/app/api/account/business-settings/route.ts");
  assert.match(settingsRoute, /if \(patch\.ownerTakesAppointments === false\) patch\.soloOperator = false;/);
  const card = read("src/components/business-onboarding/SetupChecklist.tsx");
  assert.match(card, /ownerTakesAppointments \? "item\.team\.detail" : "item\.team\.detailOwnerOff"/);
});

// --------------------------------------------------------- primary category

test("category: re-choosing sign-up categories drops an owner choice that is no longer offered", () => {
  const business = { business_name: "Ayşe Hair", matching_profile: { country: "GB", services: [] }, extra: { ownerPrimaryCategory: "Nails" }, settings: {}, hours: [] };
  const ctx = { business, profile: { country: "GB" }, now: NOW };
  const dropped = planBusinessStep("offer", { categories: ["Hair Styling"], audience: "everyone" }, false, "owner-1", ctx);
  assert.equal(dropped.plan.extra.ownerPrimaryCategory, null);
  assert.equal(chosenPrimaryCategory({ ...business.extra, ...dropped.plan.extra }), "Hair Styling");
  const kept = planBusinessStep("offer", { categories: ["Hair Styling", "Nails"], audience: "everyone" }, false, "owner-1", ctx);
  assert.equal("ownerPrimaryCategory" in kept.plan.extra, false);
  assert.equal(chosenPrimaryCategory({ ...business.extra, ...kept.plan.extra }), "Nails");
  // The catalogue sync keeps every other extra key (it spreads `extra`).
  assert.match(read("src/lib/servicesServer.ts"), /extra: \{\n\s+\.\.\.extra,/);
});

// ------------------------------------------------------------ visibility

test("go live: the owner is told when the page is hidden as a test listing", () => {
  const live = { listing_status: "published", trust_state: "evidence_pending", business_name: "TEST Salon", extra: {} };
  assert.equal(publicHiddenReason(live, true), "test");
  assert.equal(publicHiddenReason({ ...live, business_name: "Test Salon" }, true), null);
  assert.equal(publicHiddenReason({ ...live, listing_status: "draft", business_name: "Ayşe" }, true), "draft");
  for (const path of ["src/app/api/account/go-live/route.ts", "src/app/api/account/business-setup/route.ts"]) {
    assert.match(read(path), /hiddenReason/, path);
  }
  const card = read("src/components/business-onboarding/SetupChecklist.tsx");
  assert.match(card, /hiddenReason === "test" \? t\("card\.wentLiveHiddenTest"\)/);
  assert.match(card, /data\.hiddenReason === "test" \? t\("card\.liveHiddenTest"\)/);
});

// ------------------------------------------------------- referral credit

function fakeAdmin(profiles) {
  const rows = new Map(profiles.map((p) => [p.id, structuredClone(p)]));
  const jsonField = (row, path) => String((row.extra ?? {})[path.replace("extra->>", "")]);
  return {
    rows,
    from() {
      return {
        select() {
          return {
            eq: (_c, id) => ({ maybeSingle: async () => ({ data: rows.has(id) ? structuredClone(rows.get(id)) : null, error: null }) }),
            filter: (path, _op, value) => ({ limit: async (n) => ({ data: [...rows.values()].filter((r) => jsonField(r, path) === value).slice(0, n).map((r) => structuredClone(r)), error: null }) }),
          };
        },
        update(values) {
          return {
            eq(_c, id) {
              const apply = () => { if (rows.has(id)) rows.set(id, { ...rows.get(id), ...structuredClone(values) }); };
              return {
                filter: (path, _op, value) => ({
                  select: async () => {
                    const row = rows.get(id);
                    if (!row || jsonField(row, path) !== value) return { data: [], error: null };
                    apply();
                    return { data: [{ id }], error: null };
                  },
                }),
                then: (resolve) => { apply(); resolve({ data: null, error: null }); },
              };
            },
          };
        },
      };
    },
  };
}

test("referral entered in the checklist credits the referrer exactly once", async () => {
  const admin = fakeAdmin([
    { id: "new-biz", extra: { referralCode: "NEWBIZ01", referralRewardClaimed: false } },
    { id: "referrer", extra: { referralCode: "ABCD1234", referralsCount: 2 } },
  ]);
  assert.equal(await creditReferrerOnce(admin, "new-biz", "abcd1234"), true);
  assert.equal(admin.rows.get("referrer").extra.referralsCount, 3);
  assert.equal(admin.rows.get("new-biz").extra.referralRewardClaimed, true);
  // A second save (or a retry) credits nobody.
  assert.equal(await creditReferrerOnce(admin, "new-biz", "ABCD1234"), false);
  assert.equal(admin.rows.get("referrer").extra.referralsCount, 3);
});

test("referral: an unknown code or the business's own code credits nobody and leaves the claim open", async () => {
  const admin = fakeAdmin([{ id: "new-biz", extra: { referralCode: "NEWBIZ01", referralRewardClaimed: false } }]);
  assert.equal(await creditReferrerOnce(admin, "new-biz", "ZZZZ9999"), false);
  assert.equal(admin.rows.get("new-biz").extra.referralRewardClaimed, false);
  assert.equal(await creditReferrerOnce(admin, "new-biz", "NEWBIZ01"), false);
  assert.equal(await creditReferrerOnce(admin, "new-biz", ""), false);
});

test("referral: the checklist 'heard' section calls the one-shot credit after sign-up", () => {
  const route = read("src/app/api/account/business-setup/route.ts");
  assert.match(route, /user\.profile\.onboardingCompleted === true && user\.profile\.referralRewardClaimed !== true/);
  assert.match(route, /creditReferrerOnce\(/);
});
