// r34: design polish and speed pass (see the r34 review). Source-level guards.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
const read = (p) => readFileSync(join(root, p), "utf8");
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx?|mjs)$/.test(name)) out.push(p);
  }
  return out;
}
const srcFiles = walk(join(root, "src"));

test("A1: Playfair headings use lining numerals", () => {
  const css = read("src/app/globals.css");
  assert.match(css, /h1, h2, h3, h4, h5, h6, \.font-playfair \{\s*font-variant-numeric: lining-nums;/);
});

test("B1: nothing imports the side-effect entry of @stripe/stripe-js (it injects js.stripe.com on import)", () => {
  for (const f of srcFiles) {
    const s = readFileSync(f, "utf8");
    // `import type` is erased at build time, so it cannot inject the script.
    assert.doesNotMatch(s, /^import (?!type )[^;]*from ["']@stripe\/stripe-js["']/m, `${f} must import from @stripe/stripe-js/pure`);
  }
  assert.match(read("src/components/DepositPayment.tsx"), /from "@stripe\/stripe-js\/pure"/);
  assert.match(read("src/components/SaveCardForm.tsx"), /from "@stripe\/stripe-js\/pure"/);
});

test("A2: no Tailwind alpha on CSS-variable colours (bg-secondary/50 compiled to nothing)", () => {
  for (const f of srcFiles) {
    assert.doesNotMatch(readFileSync(f, "utf8"), /\b(bg|text|border)-(secondary|background|foreground)\/\d+/, f);
  }
  assert.match(read("src/app/business/[id]/BusinessProfileClient.tsx"), /className="bg-cream p-8 rounded-2xl sticky top-24"/);
});

test("B2: hero images ask for high fetch priority (Next 16 `priority` no longer sets it)", () => {
  for (const f of srcFiles) {
    if (!f.endsWith(".tsx")) continue;
    // A bare `priority` prop on <Image> is deprecated and leaves fetchpriority at auto.
    assert.doesNotMatch(readFileSync(f, "utf8"), /<Image[^>]*\spriority(\s|\/|>|=)/s, f);
  }
  const heroes = [
    // r43: StaticPage and /discover have no header photo any more.
    "src/app/page.tsx", "src/app/business/[id]/BusinessProfileClient.tsx",
    "src/components/marketing/MarketingShell.tsx", "src/app/features/page.tsx",
    "src/app/partners/page.tsx", "src/components/NotFoundScreen.tsx", "src/app/coming-soon/page.tsx",
  ];
  for (const f of heroes) assert.match(read(f), /preload\s+fetchPriority="high"/, f);
  // Sign-in photo is hidden on phones: no preload, phones fetch a tiny variant.
  assert.match(read("src/app/customer/page.tsx"), /sizes="\(min-width: 1024px\) 50vw, 1px" preload=\{false\} loading="eager" fetchPriority="high"/);
});

test("A8: headings balance and paragraphs avoid orphans", () => {
  const css = read("src/app/globals.css");
  assert.match(css, /h1, h2, h3 \{ text-wrap: balance; \}/);
  assert.match(css, /p \{ text-wrap: pretty; \}/);
});

test("A3: plan-card CTAs line up (bottom-anchored action, same-height slot on Bronze, pill buttons)", () => {
  assert.match(read("src/components/PlanCard.tsx"), /<div className="mt-auto pt-6">\{action\}<\/div>/);
  const pricing = read("src/app/pricing/page.tsx");
  assert.match(pricing, /<div aria-hidden="true" className="mt-1 min-h-\[44px\]" \/>/);
  // One set of plan cards (the Turkey card is gone - same plans everywhere).
  assert.equal((pricing.match(/<Link href=\{card\.planId .*REGISTER_HREF \+ "\?plan=" \+ card\.planId : REGISTER_HREF\} className="btn-rose w-full">/g) || []).length, 1);
});

test("A4: home listing cards keep their buttons on one line across a row", () => {
  const s = read("src/components/FeaturedPartners.tsx");
  assert.match(s, /className="group flex w-full flex-col overflow-hidden/);
  assert.match(s, /<div className="flex flex-1 flex-col p-6">/);
  assert.match(s, /<div className="mt-auto pt-5"><span className="block rounded bg-black/);
});

test("A5: home price strip is a 3-column grid with dividers between cells (no orphan divider)", () => {
  const s = read("src/app/page.tsx");
  assert.match(s, /grid gap-y-4 lg:grid-cols-3 lg:divide-x lg:divide-white\/15/);
  assert.doesNotMatch(s, /h-10 w-px bg-white\/15/);
});

test("A0: design tokens exist (.eyebrow, .card-title, .section-y, control height, radius/shadow/container aliases)", () => {
  const css = read("src/app/globals.css");
  assert.match(css, /\.eyebrow \{\s*@apply font-inter text-xs font-medium uppercase tracking-\[0\.24em\] text-accent-ink;/);
  assert.match(css, /:where\(\.on-dark, \[data-on-dark\]\) \.eyebrow \{\s*color: var\(--accent\);/);
  assert.match(css, /\.card-title \{\s*@apply font-playfair text-xl leading-snug;/);
  assert.match(css, /\.control \{\s*@apply min-h-control [^;]*rounded-control[^;]*text-base/);
  const tw = read("tailwind.config.js");
  // r43: sharp corners - 4px controls, 8px cards; 1200px container.
  for (const k of ["control: \"4px\"", "card: \"8px\"", "tile: \"8px\"", "xl: \"4px\"", "\"2xl\": \"8px\"", "container: \"75rem\"", "control: \"48px\"", "overlay:", "sm: \"none\""]) assert.ok(tw.includes(k), k);
});

test("A9-A11: one eyebrow style, one 'View all' link style, footer on the section container", () => {
  for (const f of srcFiles) assert.doesNotMatch(readFileSync(f, "utf8"), /uppercase tracking-\[0\.3em\]/, f);
  assert.match(read("src/components/CategoryGrid.tsx"), /underline decoration-accent decoration-2 underline-offset-4 md:inline-flex/);
  assert.doesNotMatch(read("src/components/Footer.tsx"), /max-w-\[1200px\]/);
});

test("A6, A19-A22: dashboard stats read as data, bold page title, aligned service form, on-brand badge, 44px selects", () => {
  const ov = read("src/components/DashboardOverview.tsx");
  // r52: one money-card renderer - Inter 600, 28px (clamped on phones), tabular, no icon circles.
  assert.match(ov, /font-inter text-\[clamp\(1\.25rem,5\.4vw,1\.75rem\)\] font-semibold leading-none tabular-nums/);
  assert.doesNotMatch(ov, /rounded-full flex items-center justify-center text-accent-ink/);
  assert.doesNotMatch(ov, /bg-green-100 rounded-full flex items-center justify-center text-green-600/);
  assert.doesNotMatch(ov, /<select[^>]*rounded-lg/s);
  assert.match(read("src/app/dashboard/page.tsx"), /<h1 className="font-playfair text-\[1\.75rem\] leading-tight md:text-\[2\.25rem\]">/);
  assert.match(read("src/components/ServiceCatalogue.tsx"), /grid items-start gap-4 md:grid-cols-5/);
  assert.doesNotMatch(read("src/components/business-onboarding/SetupChecklist.tsx"), /bg-blue-50/);
});

test("B5 + A28: dashboard overview waits for the cards above it (no layout shift); no duplicate payouts card", () => {
  const d = read("src/app/dashboard/page.tsx");
  assert.match(d, /const overviewPending = activeTab === "overview" && !overviewSettled;/);
  assert.match(d, /<div hidden=\{overviewPending\}>/);
  assert.match(d, /setTimeout\(\(\) => setOverviewWaitedOut\(true\), 6000\)/);
  assert.match(d, /ownerName=\{String\(profile\?\.displayName \|\| ""\)\}\s*onReady=\{checklistReady\}/);
  assert.match(d, /<UpgradeBanner onReady=\{planReady\} onSeePlans=\{\(\) => setActiveTab\("settings"\)\} \/>/);
  assert.match(d, /<div hidden=\{checklistShowsPayouts\}>\s*<PayoutsNudge country=\{country\} onOpen=\{\(\) => setActiveTab\("payouts"\)\} onReady=\{payoutsReady\} \/>/);
  // Each card reports once its request has finished, whatever the outcome.
  assert.match(read("src/components/UpgradeBanner.tsx"), /finally \{\s*if \(!cancelled\) setChecked\(true\);/);
  assert.match(read("src/components/PayoutsNudge.tsx"), /finally \{\s*if \(!cancelled\) setChecked\(true\);/);
  assert.match(read("src/components/business-onboarding/SetupChecklist.tsx"), /const settled = businessDataLoaded && \(data !== null \|\| loadFailed\);/);
});

test("A7, A22: customer and business sign-in share one look (black active tab, white 48px inputs, no button shadow)", () => {
  const c = read("src/app/customer/page.tsx");
  // r43: a real 32px H1 ("Sign in" / "Create your account"); the account type is the eyebrow.
  assert.match(c, /<p className="eyebrow mb-3">\{t\("auth.portal"\)\}<\/p>/);
  assert.match(c, /<h1 className="font-playfair text-\[2rem\] leading-tight">/);
  assert.doesNotMatch(c, /bg-accent text-black/, "both sign-in pages use black primary buttons");
  assert.doesNotMatch(c, /bg-white shadow-sm text-black/);
  assert.doesNotMatch(c, /bg-gray-50 (transition )?text-base|border bg-gray-50/);
  assert.doesNotMatch(c, /shadow-lg (disabled|aria-disabled|btn-hover-gold)/);
  const b = read("src/app/business/login/page.tsx");
  assert.match(b, /<div className="mb-6 flex gap-1 rounded bg-gray-100 p-1">/);
});

test("A12-A17, A25: business page details (no CSS-uppercased user text, 44px Book now, bold headings, en dashes, gold Open today, no off-brand glow)", () => {
  const s = read("src/app/business/[id]/BusinessProfileClient.tsx");
  assert.match(s, /<span key=\{i\} className="text-xs bg-gray-100 text-gray-600 px-2.5 py-1 rounded font-medium">/);
  // r43 button system (owner, 5 Dec 2026): black primary on light, gold only on dark.
  assert.match(s, /className="btn-rose w-full sm:w-auto"/);
  assert.match(s, /text-2xl font-playfair font-bold mb-6">\{t\("profile.bookingDetails"\)\}/);
  assert.match(s, /formatTime\(locale, h.open\)\} – \$\{formatTime\(locale, h.close\)\}/);
  assert.doesNotMatch(s, /text-green-400/);
  assert.doesNotMatch(s, /rgba\(212,175,55/);
});

test("A17: quiet-time discounts are black and gold, red stays for errors", () => {
  for (const p of ["src/components/BookingModal.tsx", "src/components/FeaturedPartners.tsx", "src/app/business/[id]/BusinessProfileClient.tsx", "src/app/discover/page.tsx", "src/components/TodaysDeals.tsx", "src/components/QuietTimeDeals.tsx"]) {
    assert.doesNotMatch(read(p), /bg-red-500[^"]*text-white|text-white[^"]*bg-red-500/, p);
  }
});

test("B8: first listing card loads eagerly at high priority; only static /public files go through the optimizer", async () => {
  const { optimizableImageSrc } = await import("../src/lib/businessImages.ts");
  assert.equal(optimizableImageSrc("/massage.jpg"), true);
  assert.equal(optimizableImageSrc("/api/businesses/x/logo?kind=header"), false);
  assert.equal(optimizableImageSrc("/api/businesses/x/logo"), false);
  assert.equal(optimizableImageSrc("https://x.public.blob.vercel-storage.com/a.jpg"), false);
  assert.equal(optimizableImageSrc("data:image/png;base64,AAAA"), false);
  assert.equal(optimizableImageSrc("//evil.example/a.jpg"), false);
  for (const p of ["src/components/FeaturedPartners.tsx", "src/app/discover/page.tsx"]) {
    const s = read(p);
    assert.match(s, /loading=\{index === 0 \? "eager" : "lazy"\} fetchPriority=\{index === 0 \? "high" : "auto"\}/, p);
    assert.match(s, /unoptimized=\{!optimizableImageSrc\(/, p);
  }
});

test("A18, A23-A25, A27, A29, A31: plan tier bar, readable greys, radius/shadow tokens, empty availability, tap targets, real Playfair weights", () => {
  const pc = read("src/components/PlanCard.tsx");
  assert.match(pc, /absolute inset-x-0 top-0 h-1 rounded-t-2xl/);
  assert.doesNotMatch(pc, /shadow-lg/);
  const fp = read("src/components/FeaturedPartners.tsx");
  assert.doesNotMatch(fp, /hover:shadow-xl|font-semibold group-hover|text-gray-400/);
  assert.match(fp, /availabilityText\(business.nextAvailabilityLabel \|\| ""\) \? undefined : "col-span-2"/);
  for (const f of srcFiles) assert.doesNotMatch(readFileSync(f, "utf8"), /rounded-\[(1\.75rem|2rem)\] bg-white/, f);
  assert.doesNotMatch(read("src/components/Footer.tsx"), /<h3 className="mb-2 font-semibold/);
  assert.match(read("src/components/CookieBanner.tsx"), /href="\/cookies" className="whitespace-nowrap py-3 /);
});

test("B4: dashboard tabs and the recharts chart load on demand, with a sized skeleton", () => {
  const d = read("src/app/dashboard/page.tsx");
  for (const name of ["BookingCalendar", "CrmTab", "StaffManager", "BusinessProfileEditor", "ServiceCatalogue", "PayoutsTab", "StoreManager", "BillingPanel", "ProfilePage"]) {
    assert.match(d, new RegExp(`const ${name} = dynamic\\(\\(\\) => import\\("[^"]+"\\), \\{ loading: \\(\\) => <TabSkeleton`), name);
    assert.doesNotMatch(d, new RegExp(`^import ${name} from`, "m"), name);
  }
  // The overview (first screen) stays in the page chunk.
  assert.match(d, /^import DashboardOverview from "@\/components\/DashboardOverview";/m);
  const c = read("src/app/customer/dashboard/page.tsx");
  assert.match(c, /const MyBookings = dynamic\(/);
  assert.match(c, /const ProfilePage = dynamic\(/);
  const s = read("src/app/staff/dashboard/page.tsx");
  assert.match(s, /const StaffProfileEditor = dynamic\(/);
  const ov = read("src/components/DashboardOverview.tsx");
  assert.doesNotMatch(ov, /from "recharts"/);
  assert.match(ov, /dynamic\(\(\) => import\("@\/components\/OverviewSalesChart"\), \{\s*ssr: false,/);
  // r52: the month bars hold their box while loading (no layout shift) and need no chart library.
  assert.match(ov, /loading: \(\) => <div aria-hidden="true" className="h-\[190px\] w-full/);
  assert.doesNotMatch(read("src/components/OverviewSalesChart.tsx"), /from "recharts"/);
});

test("B6: the navbar (every public page) does not import framer-motion", () => {
  const nav = read("src/components/Navbar.tsx");
  assert.doesNotMatch(nav, /from "framer-motion"/);
  assert.match(nav, /animate-drawer-in/);
  assert.match(read("tailwind.config.js"), /'drawer-in': 'drawer-in 200ms ease-out both'/);
});

test("B11: anonymous published-business reads are CDN-cacheable; token or preview stays private", () => {
  const s = read("src/app/api/businesses/route.ts");
  assert.match(s, /preview \|\| request\.headers\.get\("authorization"\)\s*\? \{ headers: \{ "Cache-Control": "private, no-store" \} \}\s*: \{ headers: \{ "Cache-Control": "public, s-maxage=15, stale-while-revalidate=120" \} \}/);
});

test("B3: business page is a server component that seeds the unchanged client profile; fallback fetch, preview and tracking kept", () => {
  const page = read("src/app/business/[id]/page.tsx");
  assert.doesNotMatch(page, /"use client"/);
  assert.match(page, /const initialPayload = await loadPublicBusinessPayload\(id\);/);
  assert.match(page, /<BusinessProfileClient id=\{id\} initialPayload=\{initialPayload\} \/>/);
  const loader = read("src/lib/businessDetailServer.ts");
  // Same handler as the public API, and never with a token: published only.
  assert.match(loader, /import \{ GET as getBusinesses \} from "@\/app\/api\/businesses\/route";/);
  assert.doesNotMatch(loader.replace(/^\s*(\*|\/\/).*$/gm, ""), /[Aa]uthorization|headers:/);
  assert.match(loader, /if \(!payload\?\.business \|\| payload\.preview === true\) return null;/);
  const client = read("src/app/business/[id]/BusinessProfileClient.tsx");
  assert.match(client, /^"use client";/);
  // No initial payload: the original fetch, with the owner's token, still runs.
  assert.match(client, /\} else if \(initialPayload\) \{[\s\S]*\} else \{\s*\/\/ Signed in: send the token[\s\S]*fetch\(`\/api\/businesses\?id=\$\{encodeURIComponent\(id\)\}`, token \?/);
  assert.equal((client.match(/trackViewBusiness\(/g) || []).length, 2);
  // Hydration-safe weekday and sign-in link.
  assert.match(client, /venueWeekday\(publicProfile\?\.country\)/);
  assert.match(read("src/components/ReviewsSection.tsx"), /encodeURIComponent\(pathname \|\| "\/"\)/);
});

test("B10: customer sign-in Suspense fallback reserves the page height", () => {
  assert.match(read("src/app/customer/page.tsx"), /<Suspense fallback=\{<main aria-hidden="true" className="min-h-screen bg-white" \/>\}>/);
});

test("B9: Discover mounts the map when the browser is idle, in the same box", () => {
  const s = read("src/app/discover/page.tsx");
  assert.match(s, /window\.requestIdleCallback\(\(\) => setMapIdle\(true\), \{ timeout: 2500 \}\)/);
  // r48: phones get a 50svh panel above the list; desktop keeps the 62vh box.
  assert.match(s, /<div className="order-first h-\[50svh\] min-h-\[320px\][^"]*lg:h-\[62vh\] lg:min-h-\[420px\][^"]*">\{mapIdle \? <DiscoverMap /);
});

test("r34 check: business page images that the optimizer cannot fetch (https, data:, query) are served as they are", async () => {
  const { optimizerCanFetch } = await import("../src/lib/businessImages.ts");
  assert.equal(optimizerCanFetch("/hero.jpg"), true);
  assert.equal(optimizerCanFetch("/api/businesses/x/logo"), true);
  assert.equal(optimizerCanFetch("/api/businesses/x/logo?kind=header"), false);
  assert.equal(optimizerCanFetch("https://x.public.blob.vercel-storage.com/a.jpg"), false);
  assert.equal(optimizerCanFetch("data:image/png;base64,AAAA"), false);
  assert.equal(optimizerCanFetch("//evil.example/a.jpg"), false);
  assert.equal(optimizerCanFetch(undefined), false);
  const client = read("src/app/business/[id]/BusinessProfileClient.tsx");
  // Every next/image on the page decides with the same rule (cover, logo, shop, basket).
  // r44: team and booking-list pictures are drawn by <PersonAvatar> (a plain <img>).
  const images = client.match(/<Image [^>]*\/>/g) || [];
  assert.ok(images.length >= 6);
  assert.match(client, /<PersonAvatar /);
  for (const tag of images) assert.match(tag, /unoptimized=\{!optimizerCanFetch\(/, tag);
});

test("r43/r48: home hero, no slow zoom, one H1 token (r48: full-bleed, see r48-home-map.test.mjs)", () => {
  const home = read("src/app/page.tsx");
  assert.match(home, /<h1 className="t-display">/);
  assert.doesNotMatch(home, /animate-slow-zoom|drop-shadow/);
  // r48: hero.jpg is now 2560 x 1440, so it may fill the whole width.
  assert.doesNotMatch(home, /lg:max-h-\[768px\]/);
  assert.match(home, /sizes="100vw"/);
  assert.doesNotMatch(read("tailwind.config.js"), /slow-zoom/);
  assert.ok(!existsSync(join(root, "src/components/ValueProp.tsx")), "ValueProp merged into the three numbered steps");
  assert.match(home, /<CompetitorComparison compact \/>/, "the comparison stays on the home page");
  assert.match(read("src/app/pricing/page.tsx"), /<CompetitorComparison compact \/>/, "the competitor table stays on /pricing (owner decision)");
});
