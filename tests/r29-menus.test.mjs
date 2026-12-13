// r29: the menu structure - every tab id still reachable, plan/market rules,
// one label per destination, every menu link is a real route, EN/TR parity.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(`${ROOT}${path}`, "utf8");

const nav = await import("../src/lib/dashboardNav.ts");
const { pricingModelFor } = await import("../src/lib/pricingModel.ts");
const { commonMessages } = await import("../src/lib/i18n/messages/common.ts");
const { dashboardMessages } = await import("../src/lib/i18n/messages/dashboard.ts");
const { customerMessages } = await import("../src/lib/i18n/messages/customer.ts");
const { businessAuthMessages } = await import("../src/lib/i18n/messages/businessAuth.ts");

const {
  BUSINESS_TAB_IDS, BUSINESS_NAV, BUSINESS_PHONE_TABS, resolveBusinessTab, businessTabState, visibleBusinessNav,
  CUSTOMER_TAB_IDS, CUSTOMER_PHONE_TABS, resolveCustomerTab, STAFF_TAB_IDS, dashboardHrefForRole,
} = nav;

// The ids the dashboards had before r29. None may disappear.
const OLD_BUSINESS_IDS = ["overview", "calendar", "growth", "jobs", "business-services", "services", "products", "discounts", "offers", "clients", "staff", "timeoff", "orders", "vouchers", "profile", "payouts", "settings"];
// Added since: r57 "reviews" (the owner's reviews and replies).
const BUSINESS_IDS = [...OLD_BUSINESS_IDS, "reviews"];
const OLD_CUSTOMER_IDS = ["overview", "bookings", "jobs", "vouchers", "purchases", "reviews", "settings"];

const ctx = (country, plan, over = {}) => ({
  plan,
  planLoaded: true,
  pricing: country === null ? null : pricingModelFor(country),
  showPayouts: country !== null && country !== "TR",
  ownerRole: true,
  ...over,
});

// ---- every tab id still opens ------------------------------------------------

test("business: every old tab id is in the menu model exactly once, in one group", () => {
  assert.deepEqual([...BUSINESS_TAB_IDS].sort(), [...BUSINESS_IDS].sort());
  const listed = BUSINESS_NAV.flatMap((group) => group.items);
  assert.deepEqual([...listed].sort(), [...BUSINESS_IDS].sort(), "each id once");
  for (const id of BUSINESS_IDS) assert.equal(resolveBusinessTab(id), id, `?tab=${id}`);
  assert.equal(resolveBusinessTab("nonsense"), "overview");
  assert.equal(resolveBusinessTab(null), "overview");
  for (const id of BUSINESS_PHONE_TABS) assert.ok(listed.includes(id));
  assert.ok(BUSINESS_PHONE_TABS.length <= 4, "the bar has room for four plus More");
});

test("business: every tab id still renders content on the page, and the page seeds from ?tab=", () => {
  const page = read("src/app/dashboard/page.tsx");
  for (const id of BUSINESS_IDS) assert.match(page, new RegExp(`activeTab === "${id}"`), `${id} renders`);
  assert.match(page, /useState<TabId>\(\(\) => resolveBusinessTab\(initialTab\)\)/);
  // Icons for every id (a missing one would be a type error, but keep it visible).
  for (const id of BUSINESS_IDS) assert.match(page, new RegExp(`(^|\\s|")${id.replace("-", "\\-")}"?: `, "m"), `${id} icon`);
});

test("customer and staff: every old tab id still opens", () => {
  assert.deepEqual([...CUSTOMER_TAB_IDS].sort(), [...OLD_CUSTOMER_IDS].sort());
  for (const id of OLD_CUSTOMER_IDS) assert.equal(resolveCustomerTab(id), id);
  assert.equal(resolveCustomerTab("profile"), "settings");
  for (const id of CUSTOMER_PHONE_TABS) assert.ok(CUSTOMER_TAB_IDS.includes(id));
  const page = read("src/app/customer/dashboard/page.tsx");
  for (const id of OLD_CUSTOMER_IDS) assert.match(page, new RegExp(`id: "${id}", labelKey: "dashboard\\.tab\\.${id}"`), `${id} in the menu`);
  // "redeem" (vouchers and gift cards at the till) added with the 0066 audit fixes (L9).
  assert.deepEqual([...STAFF_TAB_IDS], ["calendar", "timeoff", "redeem", "profile", "settings"]);
});

test("every ?tab= link in the code names a tab that exists", () => {
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = `${dir}/${name}`;
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(name)) files.push(path);
    }
  };
  walk(`${ROOT}src`);
  let seen = 0;
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(/(\/customer)?\/dashboard\?tab=([a-z-]+)/g)) {
      seen += 1;
      const ids = match[1] ? CUSTOMER_TAB_IDS : BUSINESS_TAB_IDS;
      assert.ok(ids.includes(match[2]), `${file.slice(ROOT.length)}: ?tab=${match[2]}`);
    }
  }
  assert.ok(seen > 20, `found the links (${seen})`);
});

// ---- plan and market rules -----------------------------------------------------

test("Bronze UK: shop, special offers and customer jobs are LOCKED (shown once), the rest open", () => {
  const c = ctx("GB", "free");
  assert.equal(businessTabState("products", c), "locked");
  assert.equal(businessTabState("offers", c), "locked");
  assert.equal(businessTabState("jobs", c), "locked");
  for (const id of ["payouts", "vouchers", "clients", "reviews", "services", "settings"]) assert.equal(businessTabState(id, c), "open", id);
  // r51: no shop, no Orders tab - unless there are orders from before a downgrade.
  assert.equal(businessTabState("orders", c), "hidden");
  assert.equal(businessTabState("orders", { ...c, hasPastOrders: true }), "open");
  const items = visibleBusinessNav(c).flatMap((g) => g.items.map((i) => i.id));
  assert.equal(items.length, 17, "only Orders hidden on Bronze UK");
  assert.equal(new Set(items).size, items.length, "nothing twice");
});

test("Silver and Gold UK/EU: everything open", () => {
  for (const [country, plan] of [["GB", "small"], ["GB", "big"], ["FR", "small"]]) {
    for (const group of visibleBusinessNav(ctx(country, plan))) {
      for (const item of group.items) assert.equal(item.state, "open", `${country} ${plan} ${item.id}`);
    }
  }
});

test("Turkey: the same plans and upgrades as everywhere; no card-payment tabs (no Stripe there)", () => {
  const c = ctx("TR", "free");
  // Card payments do not exist in Turkey: no shop, orders, vouchers or payouts.
  for (const id of ["products", "orders", "vouchers", "payouts"]) assert.equal(businessTabState(id, c), "hidden", id);
  // The plans are the same, so Bronze sees the same locked offers and jobs.
  assert.equal(businessTabState("offers", c), "locked");
  assert.equal(businessTabState("jobs", c), "locked");
  const groups = visibleBusinessNav(c);
  assert.ok(!groups.some((g) => g.group === "sell") || groups.find((g) => g.group === "sell").items.length > 0, "no empty group");
  // Silver in Turkey quotes on jobs and runs offers.
  assert.equal(businessTabState("jobs", ctx("TR", "small")), "open");
  assert.equal(businessTabState("offers", ctx("TR", "small")), "open");
});

test("while the plan or country loads, nothing is shown locked (no lock flash on a Silver account)", () => {
  for (const c of [ctx(null, "free"), ctx("GB", "free", { planLoaded: false }), ctx("GB", "small", { planLoaded: false })]) {
    for (const group of visibleBusinessNav(c)) for (const item of group.items) assert.notEqual(item.state, "locked", item.id);
  }
  // Unknown country: what not every market has (Turkey takes no online
  // payments) waits for it, so a Turkey business never sees the Sales group
  // appear and then vanish. What every market has stays.
  for (const id of ["orders", "vouchers", "products", "payouts"]) assert.equal(businessTabState(id, ctx(null, "small", { showPayouts: false })), "hidden", id);
  for (const id of ["overview", "calendar", "services", "clients", "discounts", "settings"]) assert.equal(businessTabState(id, ctx(null, "free")), "open", id);
});

test("no item is shown while loading and then removed once the plan and country arrive", () => {
  const loading = [ctx(null, "free", { planLoaded: false, showPayouts: false }), ctx(null, "free", { showPayouts: false }), ctx("TR", "free", { planLoaded: false, showPayouts: false })];
  for (const [country, plan] of [["TR", "free"], ["TR", "small"], ["GB", "free"], ["GB", "small"], ["FR", "big"]]) {
    const final = new Set(visibleBusinessNav(ctx(country, plan)).flatMap((g) => g.items.map((i) => i.id)));
    for (const early of loading) {
      if (early.pricing && early.pricing.country !== pricingModelFor(country).country) continue;
      for (const group of visibleBusinessNav(early)) for (const item of group.items) assert.ok(final.has(item.id), `${country} ${plan}: ${item.id} shown while loading, then removed`);
    }
  }
});

test("the page uses the menu model in both the sidebar and the phone bar", () => {
  const page = read("src/app/dashboard/page.tsx");
  assert.equal((page.match(/visibleBusinessNav\(/g) || []).length, 1);
  assert.equal((page.match(/navGroups\.map\(/g) || []).length, 2, "sidebar + phone bar");
  assert.match(page, /primaryIds=\{\[\.\.\.BUSINESS_PHONE_TABS\]\}/);
  assert.match(page, /aria-label=\{t\("shell\.nav\.aria"\)\}/);
  assert.match(page, /aria-current=\{isActive \? "page" : undefined\}/);
  assert.match(page, /state === "locked"/);
  // The lock cards still render (the locked item leads somewhere useful).
  assert.match(page, /<ShopLockedCard access=\{shop\}/);
});

// ---- the phone bar -------------------------------------------------------------

test("phone bar: fixed row (no scroller), More is a focus-trapped dialog with Escape and focus return", () => {
  const bar = read("src/components/MobileTabBar.tsx");
  assert.doesNotMatch(bar, /overflow-x-auto/);
  assert.match(bar, /role="dialog"/);
  assert.match(bar, /aria-modal="true"/);
  assert.match(bar, /event\.key === "Escape"/);
  assert.match(bar, /event\.key !== "Tab"/);
  assert.match(bar, /moreRef\.current\?\.focus\(\)/);
  assert.match(bar, /min-h-\[56px\]/);
  assert.match(bar, /min-h-\[48px\]/);
  assert.match(bar, /h-11 w-11/, "44px close button");
  // The sheet's list is not a second landmark with the bar's name, and the
  // sheet sits above the cookie banner (z-[70]) that floats where it opens.
  assert.equal((bar.match(/aria-label=\{label\}/g) || []).length, 1, "only the bar is named by `label`");
  assert.match(bar, /<nav aria-labelledby=\{titleId\}/);
  const cookie = read("src/components/CookieBanner.tsx").match(/fixed[^"]*\bz-\[(\d+)\]/);
  const sheet = bar.match(/fixed inset-0 z-\[(\d+)\] md:hidden/);
  assert.ok(cookie && sheet && Number(sheet[1]) > Number(cookie[1]), `sheet z ${sheet?.[1]} above cookie banner z ${cookie?.[1]}`);
  for (const file of ["src/app/customer/dashboard/page.tsx", "src/app/staff/dashboard/page.tsx"]) {
    assert.match(read(file), /<MobileTabBar[\s\S]*groups=\{/, file);
    assert.match(read(file), /aria-current=\{[^}]*"page"/, `${file}: sidebar aria-current`);
  }
});

// ---- public navbar and footer ------------------------------------------------------

const routeExists = (href) => {
  const path = href.split("#")[0].split("?")[0];
  if (path === "/") return existsSync(`${ROOT}src/app/page.tsx`);
  return existsSync(`${ROOT}src/app${path}/page.tsx`);
};

const linksIn = (source) => {
  const out = [];
  for (const m of source.matchAll(/href(?:=|: )"([^"]+)"[^\n]*?(?:t\("([a-zA-Z.]+)"\)|key: "([a-zA-Z.]+)")/g)) out.push({ href: m[1], key: m[2] || m[3] });
  return out;
};

test("every navbar and footer destination is a real route", () => {
  for (const file of ["src/components/Navbar.tsx", "src/components/Footer.tsx"]) {
    const hrefs = [...read(file).matchAll(/href(?:=|: )"(\/[^"]*)"/g)].map((m) => m[1]);
    assert.ok(hrefs.length > 5, file);
    for (const href of hrefs) assert.ok(routeExists(href), `${file}: ${href}`);
  }
  for (const href of Object.values({ b: dashboardHrefForRole("business"), s: dashboardHrefForRole("staff"), c: dashboardHrefForRole("customer") })) {
    assert.ok(routeExists(href), href);
  }
});

test("one label per destination across the navbar and the footer", () => {
  const navbar = read("src/components/Navbar.tsx");
  const footer = read("src/components/Footer.tsx");
  const byHref = new Map();
  for (const { href, key } of [...linksIn(navbar), ...linksIn(footer)]) {
    if (!byHref.has(href)) byHref.set(href, new Set());
    byHref.get(href).add(key);
  }
  // Deliberate pairs: the logo/“Home” vs “For customers →” both reach "/";
  // /business is "For businesses" (pill) and "Business Software" (menu).
  const allowed = { "/": ["nav.home", "nav.homeAria", "nav.forCustomers"], "/business": ["nav.businessSoftware", "nav.forBusinesses"] };
  for (const [href, keys] of byHref) {
    if (allowed[href]) for (const key of keys) assert.ok(allowed[href].includes(key), `${href}: ${key}`);
    else assert.equal(keys.size, 1, `${href} has one label, got ${[...keys].join(", ")}`);
  }
  assert.deepEqual([...byHref.get("/business/login")], ["nav.businessSignIn"]);
  assert.deepEqual([...byHref.get("/customer")], ["action.signIn"]);
  assert.deepEqual([...byHref.get("/staff/login")], ["nav.teamSignIn"]);
  assert.deepEqual([...byHref.get("/help")], ["nav.help"]);
  // "For businesses" never points at the sign-in page again.
  assert.doesNotMatch(navbar + footer, /href="\/business\/login"[^\n]*nav\.forBusinesses/);
  // The customer /features page is not called "Features" (the business features page is).
  assert.doesNotMatch(navbar, /href: "\/features", key: "nav\.features"/);
});

test("navbar: help for both audiences, role-correct dashboard link, landmark and aria-current", () => {
  const navbar = read("src/components/Navbar.tsx");
  assert.match(navbar, /CUSTOMER_LINKS[^=]*= \[[\s\S]*?\{ href: "\/help", key: "nav\.help" \}/);
  assert.match(navbar, /BUSINESS_LINKS[^=]*= \[[\s\S]*?\{ href: "\/pricing"[\s\S]*?\{ href: "\/help", key: "nav\.help" \}/);
  assert.match(navbar, /aria-label=\{t\("nav\.mainAria"\)\}/);
  // 1024 px: with Gift Cards and Help in the row the customer navbar ran 3-16 px
  // off the right edge (measured); the centre row is tighter below xl.
  assert.match(navbar, /hidden lg:flex gap-3 xl:gap-6 [^"]*px-2 xl:px-6/);
  assert.match(navbar, /aria-current=\{current\(link\.href\)\}/);
  assert.doesNotMatch(navbar, /userRole === "business" \? "\/dashboard" : "\/customer\/dashboard"/);
  assert.equal(dashboardHrefForRole("business"), "/dashboard");
  assert.equal(dashboardHrefForRole("staff"), "/staff/dashboard");
  assert.equal(dashboardHrefForRole("customer"), "/customer/dashboard");
  // Role still loading: no link at all (it used to point a team member at the customer dashboard).
  assert.equal(dashboardHrefForRole(null), null);
  assert.equal(dashboardHrefForRole(undefined), null);
  assert.equal((navbar.match(/\{!hideDashboardLink && dashboardHref && \(/g) || []).length, 2, "desktop and drawer wait for the role");
});

test("navbar r43: sticky on every page, transparent only over the home photo, EN · TR as words, right-hand side fits from 1024 px", () => {
  // r30 measured the business site's right-hand buttons running off the edge
  // at 1024-1110 px; r43 keeps the tighter gaps below xl and turns the
  // language control into two short words (no flags), Sign in into a text link.
  const navbar = read("src/components/Navbar.tsx");
  const switcher = read("src/components/LanguageSwitcher.tsx");
  assert.match(navbar, /isHome \? "fixed top-0 inset-x-0" : "sticky top-0"/);
  assert.match(navbar, /h-\[60px\] lg:h-\[72px\]/);
  assert.match(navbar, /const overPhoto = isHome && !scrolled && !isOpen;/, "drawer open = dark text on white");
  assert.match(navbar, /window\.scrollY > 80/);
  assert.doesNotMatch(switcher, /<svg|Flag/, "no flags");
  assert.match(switcher, /\{ locale: "en", code: "EN" \}/);
  assert.match(navbar, /hidden lg:flex gap-3 xl:gap-4 items-center justify-end shrink-0/);
  assert.match(navbar, /hidden sm:inline lg:hidden xl:inline text-xs/);
  assert.match(navbar, /<Link href="\/" className="hidden min-\[1360px\]:inline-flex[^"]*">\{t\("nav\.forCustomers"\)\}/);
  assert.match(navbar, /className="lg:hidden flex items-center gap-1 ml-auto"/);
  // Sign in is hidden on the sign-in pages themselves.
  assert.match(navbar, /const SIGN_IN_PAGES = \["\/customer", "\/business\/login", "\/staff\/login"\];/);
});

test("r30: Help and Contact in every dashboard menu (sidebar and phone), same labels, every market", () => {
  const links = read("src/components/DashboardHelpLinks.tsx");
  assert.match(links, /\{ href: "\/help", key: "nav\.help", icon: CircleHelp \}/);
  assert.match(links, /\{ href: "\/contact", key: "footer\.contact", icon: Mail \}/);
  // No plan or country condition: a Turkey business sees the same two links.
  assert.doesNotMatch(links, /country|pricing|plan/i);
  for (const href of ["/help", "/contact"]) assert.ok(routeExists(href), href);
  const bar = read("src/components/MobileTabBar.tsx");
  assert.ok(bar.indexOf("data-sheet-links") > bar.indexOf("groups.map(("), "links come after every tab in the More sheet");
  assert.match(bar, /<Link\s+href=\{href\}\s+data-sheet-link/);
  for (const file of ["src/app/dashboard/page.tsx", "src/app/customer/dashboard/page.tsx", "src/app/staff/dashboard/page.tsx"]) {
    const page = read(file);
    assert.match(page, /<DashboardHelpLinks variant="sidebar"/, `${file}: desktop sidebar`);
    const aside = page.slice(page.indexOf("<aside"), page.indexOf("</aside>"));
    assert.match(aside, /<DashboardHelpLinks variant="sidebar"/, `${file}: inside the sidebar`);
    assert.ok(aside.indexOf("DashboardHelpLinks") < aside.lastIndexOf('t("nav.signOut")'), `${file}: above Sign out`);
  }
  for (const file of ["src/app/dashboard/page.tsx", "src/app/customer/dashboard/page.tsx"]) {
    const page = read(file);
    assert.match(page, /const helpLinks = useDashboardHelpLinks\(\);/);
    assert.match(page, /<MobileTabBar[\s\S]*?links=\{helpLinks\}[\s\S]*?\/>/, `${file}: phone More sheet`);
  }
  // Staff: four tabs, no More sheet - a link row under the page on phones.
  assert.match(read("src/app/staff/dashboard/page.tsx"), /<DashboardHelpLinks variant="row" className="[^"]*md:hidden"/);
});

test("r30: the business sidebar is reachable on laptops (44px items, visible scrollbar, fade while more below)", () => {
  // Measured at 1280x900 (Silver UK, 17 items): 363px of the list was hidden
  // under a hidden scrollbar; now 187px, with a scrollbar and a fade + arrow.
  const page = read("src/app/dashboard/page.tsx");
  const aside = page.slice(page.indexOf("<aside"), page.indexOf("</aside>"));
  assert.doesNotMatch(aside, /no-scrollbar/, "the list's scrollbar is visible");
  assert.match(aside, /<nav\s+ref=\{sidebarNavRef\}[\s\S]*?className="sidebar-scroll [^"]*overflow-y-auto/);
  // r30 check: ?tab=settings opened with "Plan and Settings" under the fade and
  // arrow (scrollIntoView stopped 8px short of the end). The list's scroll
  // padding equals the fade's height, so scrolled-to and focused items clear it.
  assert.match(aside, /className="sidebar-scroll [^"]*overflow-y-auto scroll-pb-14 /);
  assert.match(aside, /data-scroll-fade\s+className=\{`[^`]*\bh-14\b/);
  assert.match(read("src/app/globals.css"), /\.sidebar-scroll \{[^}]*scrollbar-width: thin/);
  assert.match(aside, /data-scroll-fade[\s\S]*?\$\{sidebarMoreBelow \? "opacity-100" : "opacity-0"\}/);
  assert.match(page, /setSidebarMoreBelow\(nav\.scrollTop \+ nav\.clientHeight < nav\.scrollHeight - 2\)/);
  assert.match(page, /new ResizeObserver\(update\)/);
  assert.match(page, /querySelector<HTMLElement>\('\[aria-current="page"\]'\)\?\.scrollIntoView\(\{ block: "nearest" \}\)/, "the open tab is scrolled into view");
  assert.doesNotMatch(aside, /space-y-0\.5|h-36/, "no gaps between items; compact header");
  assert.match(aside, /w-full min-h-\[44px\] text-left px-3 py-1\.5/, "44px targets kept");
  // The public profile link moved into the header (icon + accessible name), as on phones.
  assert.match(aside, /aria-label=\{t\("shell\.viewPublicProfile"\)\}/);
});

test("r30: business sign-in is in the customer phone drawer, and the two sign-in pages point at each other", () => {
  const navbar = read("src/components/Navbar.tsx");
  // Customer-site drawer, signed out: Sign in, then Business sign in (secondary).
  const drawer = navbar.slice(navbar.indexOf('id="mobile-navigation"'));
  const custBranch = drawer.slice(drawer.lastIndexOf(') : ('));
  const signIn = custBranch.indexOf('href="/customer"');
  const bizSignIn = custBranch.indexOf('href="/business/login"');
  assert.ok(signIn > 0 && bizSignIn > signIn, "Business sign in sits below the customer Sign in");
  assert.match(custBranch.slice(bizSignIn), /^href="\/business\/login".*?className="flex min-h-\[48px\][^"]*text-gray-700[^"]*">\{t\("nav\.businessSignIn"\)\}/);
  const customer = read("src/app/customer/page.tsx");
  assert.match(customer, /\{t\("auth\.haveBusiness"\)\}\{" "\}\s*<Link href="\/business\/login"[^>]*>\{t\("nav\.businessSignIn"\)\}<\/Link>/);
  const business = read("src/app/business/login/page.tsx");
  assert.match(business, /\{t\("auth\.lookingToBook"\)\}\{" "\}\s*<Link href="\/customer"[^>]*>\{t\("nav\.customerSignIn"\)\}<\/Link>/);
  for (const href of ["/business/login", "/customer"]) assert.ok(routeExists(href), href);
  for (const key of ["auth.haveBusiness", "auth.lookingToBook", "nav.customerSignIn"]) {
    assert.equal(typeof commonMessages.en[key], "string", `en ${key}`);
    assert.equal(typeof commonMessages.tr[key], "string", `tr ${key}`);
    assert.notEqual(commonMessages.tr[key], commonMessages.en[key], `tr ${key}`);
  }
  assert.match(commonMessages.tr["auth.lookingToBook"], /istiyorsunuz/, "formal (siz)");
  assert.match(commonMessages.tr["nav.customerSignIn"], /^Müşteri girişi$/);
  // The r30 keys were added at the end of each block, together and in order;
  // later rounds append after them (r45: the country picker), never before.
  const r30 = ["auth.haveBusiness", "auth.lookingToBook", "nav.customerSignIn"];
  for (const block of [commonMessages.en, commonMessages.tr]) {
    const keys = Object.keys(block);
    const at = keys.indexOf(r30[0]);
    assert.deepEqual(keys.slice(at, at + 3), r30);
    assert.deepEqual(keys.slice(at + 3), ["country.choose", "country.search", "country.noMatch", "country.callingCode"]);
  }
});

test("footer: Help and Contact column, contact and team sign-in linked, nav landmark", () => {
  const footer = read("src/components/Footer.tsx");
  assert.match(footer, /aria-label=\{t\("footer\.navAria"\)\}/);
  for (const href of ["/contact", "/help", "/staff/login", "/features", "/help#getting-paid", "/help#payments"]) assert.ok(footer.includes(`href="${href}"`), href);
  assert.ok(footer.indexOf('t("footer.helpContact")') < footer.indexOf('href="/help"'), "help sits under Help and Contact");
});

test("help page: the #payments anchor sits on the payments section", () => {
  const help = read("src/app/help/page.tsx");
  const anchor = help.indexOf('<div id="payments" />');
  assert.ok(anchor > 0);
  assert.ok(anchor < help.indexOf('t("help.payments.title")'));
  assert.ok(anchor > help.indexOf('t("help.jobs.title")'), "not above the job requests section");
});

// ---- dictionary --------------------------------------------------------------------

test("EN/TR: every new menu key exists in both languages and is not English in Turkish", () => {
  const sets = [
    [commonMessages, ["nav.mainAria", "nav.help", "nav.whyUs", "nav.businessSignIn", "nav.teamSignIn", "footer.navAria", "footer.helpContact", "footer.contact", "footer.gettingPaid"]],
    [dashboardMessages, ["shell.nav.aria", "shell.nav.more", "shell.nav.moreTitle", "shell.nav.locked", ...BUSINESS_NAV.map((g) => `shell.nav.group.${g.group}`), ...BUSINESS_TAB_IDS.map((id) => `shell.tab.${id}`)]],
    [customerMessages, ["dashboard.nav.more", "dashboard.nav.moreTitle", "dashboard.tabShort.bookings", "dashboard.tabShort.vouchers", "dashboard.tabShort.purchases"]],
  ];
  for (const [messages, keys] of sets) {
    for (const key of keys) {
      assert.equal(typeof messages.en[key], "string", `en ${key}`);
      assert.equal(typeof messages.tr[key], "string", `tr ${key}`);
      assert.ok(messages.tr[key].length > 0 && messages.en[key].length > 0, key);
      if (key !== "nav.whyUs") assert.notEqual(messages.tr[key], messages.en[key], `tr ${key} is translated`);
    }
  }
  // House terms: işletme, çalışan, giriş yap, plan (not paket).
  assert.match(commonMessages.tr["nav.businessSignIn"], /İşletme girişi/);
  assert.match(commonMessages.tr["nav.teamSignIn"], /Çalışan/);
  assert.match(dashboardMessages.tr["shell.tab.settings"], /^Plan /);
  assert.doesNotMatch(Object.values(dashboardMessages.tr).filter((v) => typeof v === "string").join(" "), /\bpaket/i);
});

test("labels say where things are: hours, plan, gift cards; staff headings match the menu", () => {
  assert.match(dashboardMessages.en["shell.tab.profile"], /Hours/);
  assert.match(dashboardMessages.tr["shell.tab.profile"], /Çalışma Saatleri/);
  assert.match(dashboardMessages.en["shell.tab.settings"], /Plan/);
  assert.match(customerMessages.en["dashboard.tab.purchases"], /^Gift Cards/);
  assert.match(customerMessages.tr["dashboard.tab.purchases"], /^Hediye Kartları/);
  assert.equal(commonMessages.en["nav.forBusinesses"], "For businesses");
  for (const lang of ["en", "tr"]) {
    const m = businessAuthMessages[lang];
    for (const [navKey, titleKey] of [["dash.nav.calendar", "dash.title.calendar"], ["dash.nav.timeOff", "dash.title.timeOff"], ["dash.nav.profile", "dash.title.profile"], ["dash.nav.settings", "dash.title.settings"]]) {
      assert.equal(m[titleKey].toLocaleLowerCase(lang), m[navKey].toLocaleLowerCase(lang), `${lang} ${titleKey}`);
    }
  }
});

test("r30 check: 320px navbar - logo and language switcher do not touch", () => {
  // Measured at 320px (EN and TR, every page): the logo ended at 172.5px and the
  // switcher started at 172.5px (0px apart; the menu button sat in the right
  // padding). Below 360px: 12px side padding and an 18px wordmark - 9px apart.
  const navbar = read("src/components/Navbar.tsx");
  assert.match(navbar, /className=\{`w-full z-50 px-3 min-\[360px\]:px-4 md:px-8 /);
  assert.match(navbar, /<div className=\{`text-lg min-\[360px\]:text-xl sm:text-2xl font-bold font-playfair/);
});

test("r30 check: /business/login pills stay on one line on phones (EN and TR)", () => {
  // Measured: at 320px "Create business account" took 3 lines and "Business
  // sign in" 2 (EN); "İşletme Hesabı Oluştur" 2 lines at 320 and 360px (TR).
  // Under 640px the pills size to their words and the first two use shorter
  // words; 640px and up are unchanged.
  const page = read("src/app/business/login/page.tsx");
  // r34 check: the short words at every width (the long ones wrapped to two
  // or three lines in the equal-width pills from 640px up), one line each.
  assert.match(page, /\{t\("auth\.tab\.loginShort"\)\}<\/button>/);
  assert.match(page, /\{t\("auth\.tab\.registerShort"\)\}<\/Link>/);
  assert.doesNotMatch(page, /t\("auth\.tab\.(login|register)"\)/);
  assert.equal((page.match(/flex-auto[^"`]*whitespace-nowrap[^"`]*sm:flex-1/g) || []).length, 3, "all three pills");
  assert.doesNotMatch(page, /sm:whitespace-normal/);
  const { en, tr } = businessAuthMessages;
  assert.equal(en["auth.tab.loginShort"], "Sign in");
  assert.equal(en["auth.tab.registerShort"], "Create account");
  assert.equal(tr["auth.tab.loginShort"], "Giriş Yap");
  assert.equal(tr["auth.tab.registerShort"], "Hesap Oluştur");
  for (const key of ["auth.tab.loginShort", "auth.tab.registerShort"]) {
    assert.ok(en[key].length < en[key.replace("Short", "")].length, `en ${key} is shorter`);
    assert.ok(tr[key].length < tr[key.replace("Short", "")].length, `tr ${key} is shorter`);
  }
});
