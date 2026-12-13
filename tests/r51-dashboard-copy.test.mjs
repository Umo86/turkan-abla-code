// r51 live walk-through (EN/TR): dashboard titles, plan names, locked offers,
// placeholders, team count, client labels, deposits for cash-only, Orders tab,
// change-email box, step label, ?lang= in the address.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dashboardMessages } from "../src/lib/i18n/messages/dashboard.ts";
import { businessAuthMessages } from "../src/lib/i18n/messages/businessAuth.ts";
import { peopleMessages } from "../src/lib/i18n/messages/people.ts";
import { catalogueMessages } from "../src/lib/i18n/messages/catalogue.ts";
import { businessOnboardingMessages } from "../src/lib/i18n/messages/businessOnboarding.ts";
import { paymentMethodsMessages } from "../src/lib/i18n/messages/paymentMethods.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("1: dashboards have their own tab titles in both languages", () => {
  assert.equal(dashboardMessages.en["meta.dashboardTitle"], "Dashboard | Turkan Abla");
  assert.equal(dashboardMessages.tr["meta.dashboardTitle"], "Panel | Turkan Abla");
  assert.ok(businessAuthMessages.tr["meta.staffTitle"].endsWith("| Turkan Abla"));
  assert.match(read("src/app/dashboard/layout.tsx"), /title: t\("meta\.dashboardTitle"\)/);
  assert.match(read("src/app/staff/dashboard/layout.tsx"), /title: t\("meta\.staffTitle"\)/);
});

test("2/3: locked offers name the plan in the reader's language and hide the empty table", () => {
  const src = read("src/components/OffersManager.tsx");
  assert.match(src, /upgradeName: target \? planName\(target, locale\) : null/);
  assert.ok(!/PLANS\[target\]\.name/.test(src));
  assert.match(src, /!\(offerAccess\?\.allowed === false && specialOffers\.length === 0\)/);
  for (const [file, dict] of Object.entries({ dashboard: dashboardMessages, catalogue: catalogueMessages, people: peopleMessages })) {
    for (const [key, value] of Object.entries(dict.tr)) {
      const text = typeof value === "string" ? value : Object.values(value).join(" ");
      assert.ok(!/\b(Silver|Gold|Bronze)\b/.test(text), `${file} tr ${key}: use Gümüş/Altın/Bronz`);
    }
  }
});

test("4: the discount code example follows the page language", () => {
  assert.match(read("src/components/DiscountsManager.tsx"), /placeholder=\{locale === "tr" \? "HOSGELDIN10" : "WELCOME10"\}/);
});

test("5: team places count the owner; a solo owner provides the service", () => {
  assert.match(read("src/components/StaffManager.tsx"), /t\("staff\.placesUsed", \{ used: staff\.length \+ 1, limit: staffAllowance \}\)/);
  assert.match(peopleMessages.en["staff.placesUsed"], /including you/);
  assert.match(catalogueMessages.en["service.staff.none"], /you provide this service yourself/);
  assert.match(catalogueMessages.tr["service.staff.none"], /bu hizmeti siz veriyorsunuz/);
});

test("6: clients added by hand read naturally", () => {
  assert.equal(peopleMessages.tr["clients.addModal.title"], "Müşteri ekle");
  assert.equal(peopleMessages.tr["clients.source.walkIn"], "Elle eklendi");
  assert.equal(peopleMessages.en["clients.source.walkIn"], "Added by you");
});

test("7: a cash-only business is not offered a card deposit", () => {
  const src = read("src/components/ServiceCatalogue.tsx");
  assert.match(src, /cardsAccepted === false && draft\.deposit\.type === "none"/);
  assert.match(src, /\(cardsAccepted !== false \|\| draft\.deposit\.type !== "none"\)/);
  assert.ok(catalogueMessages.tr["service.deposit.needsCards"]);
});

test("8: Orders sidebar tab is hidden without the shop unless there are past orders", () => {
  const page = read("src/app/dashboard/page.tsx");
  assert.match(page, /hasPastOrders: hasPastOrders === true/);
});

test("10/11: change-email box closes after sending; step label matches the heading", () => {
  assert.match(read("src/components/business-onboarding/StepCode.tsx"), /shownEmail\.current = email;\s*setEditing\(false\);/);
  assert.equal(businessOnboardingMessages.tr["wiz.step.payments"], paymentMethodsMessages.tr["pm.title"].replace(/\?$/, ""));
});

test("12: ?lang= in the address wins over the stored language and is stored", () => {
  const proxy = read("src/proxy.ts");
  assert.match(proxy, /request\.cookies\.set\(LOCALE_COOKIE, lang\)/);
  assert.match(proxy, /res\.cookies\.set\(LOCALE_COOKIE, lang, \{ path: "\/", maxAge: LOCALE_COOKIE_MAX_AGE, sameSite: "lax" \}\)/);
  assert.ok(!/return NextResponse\.next\(\);/.test(proxy), "every pass-through forwards the (possibly rewritten) cookies");
});
