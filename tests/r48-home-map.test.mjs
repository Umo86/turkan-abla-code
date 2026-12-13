// r48 (6 Dec 2026, owner requests): full-bleed home hero with a light shade,
// a plain "How to book" section, and Mapbox on /discover with a calm fallback.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8");

const { homeMessages } = await import("../src/lib/i18n/messages/home.ts");
const mapbox = await import("../src/lib/mapbox.ts");

test("hero: one full-bleed photo with the words over it (no split, no cap at 768px)", () => {
  const home = read("src/app/page.tsx");
  const hero = home.slice(home.indexOf("{/* ---- Hero"), home.indexOf("<TodaysDeals />"));
  assert.match(hero, /src="\/hero\.jpg"[\s\S]*?fill[\s\S]*?sizes="100vw"/);
  assert.match(hero, /preload fetchPriority="high"/);
  assert.doesNotMatch(hero, /lg:grid-cols-2|max-h-\[768px\]|50vw/);
  // ~88svh on desktop, ~80svh on phones.
  assert.match(hero, /lg:min-h-\[max\(600px,min\(88svh,56\.25vw\)\)\]/);
  assert.match(hero, /h-\[80svh\]/);
  // Words and search are in the same grid cell as the photo on desktop.
  assert.match(hero, /lg:row-end-5/);
  assert.match(hero, /<div aria-hidden="true" className="hero-shade absolute inset-0" \/>/);
  assert.match(hero, /<h1 className="t-display">/);
  assert.match(hero, /<SearchForm \/>/);
  assert.match(hero, /href="\/offers"/);
  // The header stays transparent over the photo on the home page.
  assert.match(read("src/components/Navbar.tsx"), /const overPhoto = isHome && !scrolled && !isOpen;/);
});

test("hero shade is LIGHT: never darker than 0.62, and 0.05 over the faces", () => {
  const css = read("src/app/globals.css");
  const block = css.slice(css.indexOf(".hero-shade {"), css.indexOf(".hero-copy {"));
  const alphas = [...block.matchAll(/rgba\(0, 0, 0, ([\d.]+)\)/g)].map((m) => Number(m[1]));
  assert.ok(alphas.length >= 8, "phone and desktop gradients");
  assert.ok(Math.max(...alphas) <= 0.62, `darkest stop ${Math.max(...alphas)}`);
  // Each fade ends nearly clear (the photo side).
  assert.match(block, /rgba\(0, 0, 0, 0\.05\) 70%\)/);
  assert.match(block, /rgba\(0, 0, 0, 0\.05\) 75%\)/);
  assert.match(css, /\.hero-copy \{\s*text-shadow:/);
  assert.doesNotMatch(css, /slow-zoom/);
});

test("How to book: three steps, EN and TR, one button to /discover", () => {
  const home = read("src/app/page.tsx");
  assert.match(home, /<section id="how-to-book" aria-labelledby="how-to-book-title"/);
  for (const step of ["search", "time", "book"]) {
    assert.match(home, new RegExp(`t\\("home\\.steps\\.${step}\\.title"\\)`));
  }
  assert.match(home, /<Link href="\/discover" className="btn-rose w-full sm:w-auto">\s*<span>\{t\("home\.steps\.cta"\)\}/);
  const { en, tr } = homeMessages;
  const keys = Object.keys(en).filter((k) => k.startsWith("home.steps."));
  assert.equal(keys.length, 10);
  for (const key of keys) {
    assert.ok(tr[key] && tr[key] !== en[key], `TR ${key}`);
    assert.doesNotMatch(tr[key], /online|çevrim içi|\bsen\b|\bsana\b/i, `TR register/glossary ${key}`);
  }
  assert.equal(en["home.steps.title"], "How to book");
  assert.match(en["home.steps.search.body"], /No account needed/);
  assert.match(en["home.steps.book.body"], /code we email you/);
  assert.match(tr["home.steps.book.body"], /giriş yapın/);
  // The merged value props are gone with their strings.
  for (const gone of ["home.benefits.title", "home.benefits.reviews.title", "value.details.title"]) {
    assert.equal(gone in en, false, gone);
    assert.equal(gone in tr, false, gone);
  }
});

test("Mapbox token: public pk. only, trimmed; unset or secret means no Mapbox", () => {
  assert.equal(mapbox.mapboxToken(""), "");
  assert.equal(mapbox.mapboxToken(undefined), "");
  assert.equal(mapbox.mapboxToken("sk.secret"), "", "a secret token never reaches the browser");
  assert.equal(mapbox.mapboxToken("  pk.abc\npk.def "), "pk.abc");
  assert.match(mapbox.MAPBOX_STYLE, /^mapbox:\/\/styles\/mapbox\/light-v11$/);
  assert.match(mapbox.MAPBOX_SCRIPT_URL, /^https:\/\/api\.mapbox\.com\/mapbox-gl-js\/v\d+\.\d+\.\d+\/mapbox-gl\.js$/);
  assert.match(read("src/lib/mapbox.ts"), /process\.env\.NEXT_PUBLIC_MAPBOX_TOKEN/);
  assert.match(read(".env.example"), /^NEXT_PUBLIC_MAPBOX_TOKEN=$/m);
});

test("discover map falls back without a token: Google marker map or a calm note, never the rival-salon embed", () => {
  const map = read("src/components/DiscoverMap.tsx");
  assert.doesNotMatch(map, /google\.com\/maps|<iframe/, "no keyless Google search embed");
  const main = map.slice(map.indexOf("export default function DiscoverMap"));
  assert.match(main, /const token = mapboxToken\(\);/);
  assert.match(main, /if \(businesses\.length === 0\) return <MapPlaceholder state="noPins" \/>;[\s\S]*if \(token\) return <MapboxDiscoverMap[\s\S]*if \(apiKey\) return <MarkerGoogleMap[\s\S]*return <MapPlaceholder state="unavailable" \/>;/);
  // Lazy: the CDN script loads only once the map box is on screen.
  assert.match(map, /new IntersectionObserver/);
  assert.match(map, /if \(!visible\) return;[\s\S]*loadMapboxGl\(\)/);
  assert.match(map, /cooperativeGestures: true/);
  assert.match(map, /attributionControl: true/);
  // A failed style (bad token, blocked) shows the calm note.
  assert.match(map, /map\.on\("error", \(\) => \{ if \(!loaded && !cancelled\) setFailed\(true\); \}\);/);
  // Popup is built as DOM text, never HTML from business data.
  assert.match(map, /name\.textContent = business\.name;/);
  const page = read("src/app/discover/page.tsx");
  assert.match(page, /const hasMap = Boolean\(mapboxToken\(\) \|\| mapApiKey\);/);
  assert.match(page, /if \(!hasMap \|\| window\.matchMedia\("\(max-width: 1023px\)"\)\.matches\) setShowMap\(false\);/);
  assert.match(page, /business\.lat !== null && business\.lng !== null/, "businesses without coordinates stay in the list only");
  assert.equal(homeMessages.en["discover.view.map"], "Map");
  assert.equal(homeMessages.tr["discover.view.map"], "Harita");
});

test("CSP allows Mapbox (script, style, tiles, events, blob workers)", () => {
  const config = read("next.config.ts");
  const scriptSrc = config.match(/`script-src [^`]*`/)[0];
  assert.match(scriptSrc, /https:\/\/api\.mapbox\.com/);
  assert.match(config, /"style-src 'self' 'unsafe-inline' https:\/\/fonts\.googleapis\.com https:\/\/api\.mapbox\.com"/);
  const connect = config.match(/`connect-src [^`]*`/)[0];
  for (const host of ["https://api.mapbox.com", "https://events.mapbox.com", "https://*.tiles.mapbox.com"]) {
    assert.ok(connect.includes(host), host);
  }
  assert.match(config, /"worker-src 'self' blob:"/);
  assert.match(config, /"child-src 'self' blob:"/);
  assert.match(config, /"img-src 'self' data: blob: https:"/);
});

test("Round-2 L5: a secret sk. Mapbox token stops the build; .env.example says pk. only", () => {
  const config = readFileSync(new URL("../next.config.ts", import.meta.url), "utf8");
  assert.match(config, /if \(\(process\.env\.NEXT_PUBLIC_MAPBOX_TOKEN \|\| ""\)\.trim\(\)\.startsWith\("sk\."\)\) \{\s*throw new Error\(/);
  const example = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
  assert.match(example, /NEXT_PUBLIC_MAPBOX_TOKEN=/);
  assert.match(example, /"pk\."/);
  assert.match(example, /"sk\."/);
});
