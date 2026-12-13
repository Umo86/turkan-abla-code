import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { describeChecklist, goLiveReadiness, decideGoLive, offeredCategories } from "../src/lib/setupChecklist.ts";
import { validateDetails, validateInsurance, validateExtras, validateHeard, detailsForOwner, legalDetailsComplete, photoDescriptionComplete, insurancePoliciesComplete } from "../src/lib/setupSections.ts";
import { validateLicence, licenceDetailsComplete, unreviewedRegulatedCategories, regulatedCategoriesIn, needsPrescriber, REGULATED_CATEGORIES } from "../src/lib/regulatedCategories.ts";
import { defaultOpeningHours, maskIdentifier } from "../src/lib/businessFields.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const NOW = 1_764_000_000_000;
const ids = (items) => items.map((item) => item.id);

const fresh = (country = "GB", extra = {}) => ({
  matching: { country, services: [] },
  extra: { onboardingVersion: 2, hoursConfirmedAt: NOW, ...extra },
  hours: defaultOpeningHours(),
  services: [],
  staffCount: 0,
});

const READY_EXTRA = {
  onboardingVersion: 2,
  whereConfirmedAt: NOW,
  hoursConfirmedAt: NOW,
  description: "Hair, colour and blow-dries in a calm studio in Islington.",
  legalStructure: "sole_trader",
  legalName: "Ayşe Yılmaz",
  rightToTradeConfirmedAt: NOW,
  insuranceConfirmed: true,
  policies: { cancellationPreset: "24h", cancellation: "" },
};
const ready = (country = "GB", extra = {}, more = {}) => ({
  matching: { country, services: [] },
  extra: { ...READY_EXTRA, ...extra },
  hours: defaultOpeningHours(),
  logo: "",
  headerImage: "/cat_hair_1783603331280.jpg",
  services: [{ category: "Hair Styling", price_minor: 3500, active: true }],
  staffCount: 0,
  ...more,
});

// ------------------------------------------------------------------ markets

test("UK and Europe: connecting Stripe is 'needed to take card payments', only when card was chosen, never to go live", () => {
  for (const country of ["GB", "DE"]) {
    for (const methods of ["card", "both"]) {
      const items = describeChecklist({ ...fresh(country), paymentMethods: methods });
      const payouts = items.find((item) => item.id === "payouts");
      assert.equal(payouts.requiredFor, "payments", `${country} ${methods}`);
    }
    for (const methods of ["cash", undefined, "nonsense"]) {
      const items = describeChecklist({ ...fresh(country), paymentMethods: methods });
      assert.ok(!ids(items).includes("payouts"), `${country} ${methods}: a cash-only business is not asked to connect Stripe`);
    }
    const items = describeChecklist(fresh(country));
    assert.ok(!ids(items).includes("membership"), country);
    assert.ok(ids(items).includes("plan"), "plans are shown in the dashboard, not at sign-up");
  }
});

test("Türkiye: the same plans, nothing paid to go live, no Stripe", () => {
  const items = describeChecklist({ ...fresh("TR"), paymentMethods: "both" });
  assert.ok(!ids(items).includes("membership"), "the membership is retired");
  assert.ok(!ids(items).includes("payouts"), "no Stripe accounts for Turkish businesses");
  assert.ok(ids(items).includes("plan"), "Turkey sees the same plans");
});

test("the needed-to-go-live items, in order, for a fresh UK business", () => {
  const live = describeChecklist(fresh("GB")).filter((item) => item.requiredFor === "live");
  assert.deepEqual(ids(live), ["services", "hours", "where", "photo", "details", "insurance"]);
  assert.equal(live.find((item) => item.id === "hours").done, true, "step 5 not skipped: hours done");
});

test("hours skipped at sign-up must be confirmed; old-wizard businesses count their existing hours", () => {
  const skipped = describeChecklist(fresh("GB", { hoursConfirmedAt: null, hoursSkippedAt: NOW }));
  assert.equal(skipped.find((item) => item.id === "hours").done, false);
  const legacy = describeChecklist({ matching: { country: "GB", city: "London" }, extra: { businessAddress: "1 High St" }, hours: defaultOpeningHours(), services: [], staffCount: 0 });
  assert.equal(legacy.find((item) => item.id === "hours").done, true);
  assert.equal(legacy.find((item) => item.id === "where").done, true);
  const closed = describeChecklist({ ...fresh("GB"), hours: defaultOpeningHours().map((day) => ({ ...day, isClosed: true })) });
  assert.equal(closed.find((item) => item.id === "hours").done, false, "every day closed is never done");
});

test("a £0 service does not count", () => {
  const items = describeChecklist({ ...fresh("GB"), services: [{ price_minor: 0, active: true }] });
  assert.equal(items.find((item) => item.id === "services").done, false);
});

test("team is offered only when step 2 said 2 or more; gift cards only with the shop", () => {
  assert.ok(!ids(describeChecklist(fresh("GB", { teamSize: "solo" }))).includes("team"));
  assert.ok(ids(describeChecklist(fresh("GB", { teamSize: "small" }))).includes("team"));
  assert.ok(!ids(describeChecklist({ ...fresh("GB"), storeIncluded: false })).includes("giftcards"));
  assert.ok(ids(describeChecklist({ ...fresh("GB"), storeIncluded: true })).includes("giftcards"));
});

test("only optional items can be dismissed", () => {
  const items = describeChecklist(fresh("GB"), ["services", "insurance", "heard", "plan"]);
  assert.equal(items.find((item) => item.id === "services").dismissed, false);
  assert.equal(items.find((item) => item.id === "insurance").dismissed, false);
  assert.equal(items.find((item) => item.id === "heard").dismissed, true);
});

// ------------------------------------------------------------------ go live

test("not live until every needed item is done; then Go live publishes", () => {
  const partly = describeChecklist(fresh("GB"));
  const readiness = goLiveReadiness(partly);
  assert.equal(readiness.ready, false);
  assert.deepEqual(readiness.missing, ["services", "where", "photo", "details", "insurance"]);
  assert.deepEqual(decideGoLive({ listing_status: "draft" }, partly), { kind: "not_ready", missing: readiness.missing });
  const done = describeChecklist(ready("GB"));
  assert.equal(goLiveReadiness(done).ready, true);
  assert.deepEqual(decideGoLive({ listing_status: "draft", trust_state: "contact_pending" }, done), { kind: "publish" });
});

test("Türkiye goes live on Bronze like everywhere else - no fee needed", () => {
  const items = describeChecklist(ready("TR", { legalStructure: "sole_trader", taxNumber: "1234567890", taxOffice: "Kadıköy" }));
  assert.equal(goLiveReadiness(items).ready, true);
});

test("payouts never block going live (UK), even for a card-only business", () => {
  assert.equal(goLiveReadiness(describeChecklist(ready("GB", {}, { payoutsReady: false, paymentMethods: "card" }))).ready, true);
});

test("suspended or rejected is never published by the owner; published is left alone", () => {
  const done = describeChecklist(ready("GB"));
  assert.equal(decideGoLive({ listing_status: "suspended" }, done).kind, "blocked");
  assert.equal(decideGoLive({ listing_status: "draft", trust_state: "rejected" }, done).kind, "blocked");
  assert.equal(decideGoLive({ listing_status: "published", trust_state: "verified" }, done).kind, "already_live");
});

test("no webhook publishes a listing any more (the Turkey membership is retired)", () => {
  const server = read("src/lib/subscriptionsServer.ts");
  assert.doesNotMatch(server, /membershipMayPublish|listing_status: "published"/);
});

test("go-live route re-checks on the server and reports real public visibility", () => {
  const route = read("src/app/api/account/go-live/route.ts");
  assert.match(route, /loadSetupSnapshot\(user\.uid\)/);
  assert.match(route, /\.eq\("listing_status", "draft"\)/);
  assert.match(route, /publiclyVisible\(after\)/);
  const server = read("src/lib/businessSetupServer.ts");
  assert.match(server, /isPublishedBusinessRow\(row\)/, "the public API's own visibility rule");
});

test("nothing but Go live (and admins) publishes a listing", () => {
  for (const file of ["src/lib/businessOnboarding.ts", "src/lib/businessOnboardingServer.ts", "src/app/api/account/business-setup/route.ts", "src/app/api/services/route.ts", "src/app/api/account/business-profile/route.ts", "src/lib/subscriptionsServer.ts", "src/app/api/account/payment-methods/route.ts"]) {
    assert.doesNotMatch(read(file), /listing_status:\s*"published"/, file);
  }
});

// ------------------------------------------------------------------ higher-risk treatments

test("higher-risk treatments: one list; licence item and details needed before they go live", () => {
  assert.deepEqual(Object.keys(REGULATED_CATEGORIES).sort(), ["Aesthetics", "Botox & Fillers", "Laser Hair Removal", "Piercing", "Tattoo", "Teeth Whitening"]);
  assert.deepEqual(regulatedCategoriesIn(["Nails", "Tattoo", "Tattoo"]), ["Tattoo"]);
  assert.equal(needsPrescriber(["Tattoo"]), false);
  assert.equal(needsPrescriber(["Botox & Fillers"]), true);
  const withBotox = ready("GB", { signupCategories: ["Hair Styling", "Botox & Fillers"] });
  const items = describeChecklist(withBotox);
  assert.equal(items.find((item) => item.id === "licence").requiredFor, "live");
  assert.deepEqual(goLiveReadiness(items).missing, ["licence"]);
  const licensed = describeChecklist(ready("GB", { signupCategories: ["Botox & Fillers"], licence: { authorityName: "Hackney Council", licenceNumber: "ST-1234", prescriberName: "Dr A Doe", prescriberRegistration: "GMC 1234567" } }));
  assert.equal(goLiveReadiness(licensed).ready, true);
  assert.ok(!ids(describeChecklist(ready("GB"))).includes("licence"), "no item without a higher-risk category");
});

test("licence form: fields required; prescriber for injectables; a change clears the review", () => {
  assert.deepEqual(validateLicence({}, ["Tattoo"], {}, NOW).errors, { authorityName: "required", licenceNumber: "required" });
  assert.deepEqual(validateLicence({ authorityName: "Hackney", licenceNumber: "ST-1" }, ["Botox & Fillers"], {}, NOW).errors, { prescriberName: "required", prescriberRegistration: "required" });
  const reviewed = { authorityName: "Hackney", licenceNumber: "ST-1", reviewedAt: NOW - 10, reviewedBy: "admin" };
  const same = validateLicence({ authorityName: "Hackney", licenceNumber: "ST-1" }, ["Tattoo"], reviewed, NOW);
  assert.equal(same.value.reviewedAt, NOW - 10, "unchanged details keep the review");
  const changed = validateLicence({ authorityName: "Hackney", licenceNumber: "ST-2" }, ["Tattoo"], reviewed, NOW);
  assert.equal(changed.value.reviewedAt, null, "changed details need a new review");
  assert.equal(licenceDetailsComplete(changed.value, ["Tattoo"]), true);
});

test("the public 'licence not yet checked' note: every regulated category until reviewed", () => {
  assert.deepEqual(unreviewedRegulatedCategories(["Tattoo", "Nails"], { authorityName: "x", licenceNumber: "1" }), ["Tattoo"]);
  assert.deepEqual(unreviewedRegulatedCategories(["Tattoo"], { reviewedAt: NOW }), []);
  assert.deepEqual(unreviewedRegulatedCategories(["Nails"], {}), []);
});

// ------------------------------------------------------------------ section rules

test("details: UK limited company needs a valid company number; sole trader does not", () => {
  const base = { legalName: "Ayşe Hair Ltd", rightToTrade: true };
  assert.deepEqual(validateDetails({ ...base, legalStructure: "limited_company" }, "GB", {}, NOW).errors, { registrationNumber: "required" });
  assert.deepEqual(validateDetails({ ...base, legalStructure: "llp", registrationNumber: "!!!" }, "GB", {}, NOW).errors, { registrationNumber: "invalid_company_number" });
  const ok = validateDetails({ ...base, legalStructure: "limited_company", registrationNumber: "sc 123456" }, "GB", {}, NOW);
  assert.equal(ok.extra.registrationNumber, "SC123456");
  assert.equal(ok.extra.rightToTradeConfirmedAt, NOW);
  assert.equal(validateDetails({ ...base, legalStructure: "sole_trader" }, "GB", {}, NOW).ok, true);
  assert.deepEqual(validateDetails({ legalStructure: "sole_trader", legalName: "A B" }, "GB", {}, NOW).errors, { rightToTrade: "required" });
  assert.deepEqual(validateDetails({ ...base, legalStructure: "sole_trader", vatRegistered: true, vatNumber: "x" }, "GB", {}, NOW).errors, { vatNumber: "invalid_vat" });
});

test("details in Türkiye: vergi no + vergi dairesi; MERSİS for companies; TCKN only for a sole trader", () => {
  const base = { legalName: "Ayşe Yılmaz", rightToTrade: true, taxOffice: "Kadıköy" };
  const tckn = validateDetails({ ...base, legalStructure: "sole_trader", taxNumber: "10000000146" }, "TR", {}, NOW);
  assert.equal(tckn.ok, true);
  assert.equal(tckn.extra.taxNumberIsTckn, true);
  assert.deepEqual(validateDetails({ ...base, legalStructure: "limited_company", taxNumber: "10000000146" }, "TR", {}, NOW).errors, { taxNumber: "invalid_tax_number", mersis: "required" });
  assert.equal(validateDetails({ ...base, legalStructure: "limited_company", taxNumber: "1234567890", mersis: "0123456789012345" }, "TR", {}, NOW).ok, true);
  // Left blank: the number on record is kept (the form only ever shows it masked).
  const kept = validateDetails({ ...base, legalStructure: "sole_trader", taxNumber: "" }, "TR", { taxNumber: "10000000146", taxNumberIsTckn: true }, NOW);
  assert.equal(kept.extra.taxNumber, "10000000146");
  assert.equal(legalDetailsComplete({ ...kept.extra }, "TR"), true);
});

test("the owner's browser only ever gets the tax number masked", () => {
  const view = detailsForOwner({ taxNumber: "10000000146", taxNumberIsTckn: true }, maskIdentifier);
  assert.equal(view.taxNumberMasked, "••••••••146");
  assert.ok(!JSON.stringify(view).includes("10000000146"));
  const route = read("src/app/api/account/business-setup/route.ts");
  assert.match(route, /taxNumber: extra\.taxNumber \? "set" : ""/);
  assert.doesNotMatch(route, /console\./, "nothing sent to the checklist is logged");
});

test("insurance: self-declaration, optional future expiry, cancellation preset or 20+ characters", () => {
  assert.deepEqual(validateInsurance({}, {}, "2026-11-29", NOW).errors, { insuranceConfirmed: "required", cancellationPreset: "required" });
  assert.deepEqual(validateInsurance({ insuranceConfirmed: true, cancellationPreset: "custom", cancellationText: "short" }, {}, "2026-11-29", NOW).errors, { cancellationText: "too_short" });
  assert.deepEqual(validateInsurance({ insuranceConfirmed: true, cancellationPreset: "24h", insuranceExpiresOn: "2020-01-01" }, {}, "2026-11-29", NOW).errors, { insuranceExpiresOn: "invalid_date" });
  const ok = validateInsurance({ insuranceConfirmed: true, cancellationPreset: "48h" }, {}, "2026-11-29", NOW);
  assert.equal(insurancePoliciesComplete(ok.extra), true);
  assert.equal(insurancePoliciesComplete({ insuranceConfirmed: true, policies: { cancellation: "Twenty-four hours notice or the deposit is kept." } }), true, "old-wizard free text counts");
});

test("photo: 40+ character description and a cover or logo", () => {
  assert.equal(photoDescriptionComplete({ description: "short", headerImage: "/x.jpg" }), false);
  assert.equal(photoDescriptionComplete({ description: READY_EXTRA.description, headerImage: "" }), false);
  assert.equal(photoDescriptionComplete({ description: READY_EXTRA.description, logo: "data:image/png;base64,AA==" }), true);
});

test("extras and heard-about: validated, Instagram into the public socials list", () => {
  assert.deepEqual(validateExtras({ instagram: "not a handle!", website: "nope" }, {}, NOW).errors, { instagram: "invalid_instagram", website: "invalid_website" });
  const ok = validateExtras({ instagram: "@salon.ayse", website: "salon.co.uk", languages: ["English", "Turkish"], accessibility: ["Parking", "Children welcome", "Fake"], paymentMethods: ["cash", "crypto"] }, { socials: [{ platform: "Instagram", url: "old" }, { platform: "TikTok", url: "t" }] }, NOW);
  assert.equal(ok.extra.socials[0].url, "https://www.instagram.com/salon.ayse/");
  assert.equal(ok.extra.socials.length, 2);
  assert.deepEqual(ok.matching.accessibility, ["Parking", "Children welcome"]);
  assert.deepEqual(ok.extra.paymentMethodsToday, ["cash"]);
  assert.deepEqual(validateHeard({}, "ABCDEFGH", NOW).errors, { heardAbout: "required" });
  assert.deepEqual(validateHeard({ heardAbout: "friend", referralCode: "abcdefgh" }, "ABCDEFGH", NOW).errors, { referralCode: "invalid_registration" }, "not your own code");
  assert.equal(validateHeard({ heardAbout: "friend", referralCode: "zz12zz34" }, "ABCDEFGH", NOW).referralCode, "ZZ12ZZ34");
});

test("categories offered = sign-up picks + listed + real services", () => {
  assert.deepEqual(offeredCategories({ extra: { signupCategories: ["Tattoo"] }, matching: { services: [{ category: "Nails" }] }, services: [{ category: "Piercing" }] }).sort(), ["Nails", "Piercing", "Tattoo"]);
});
