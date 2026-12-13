import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  GOOGLE_SNAPSHOT_MAX_AGE_MS,
  googlePeriodsToDayHours,
  googleRatingBadge,
  isValidGooglePlaceId,
  mapsUriFallback,
  parseGooglePlaceSnapshot,
  sanitizeDayHoursInput,
  shouldRefreshSnapshot,
} from "../src/lib/googlePlaces.ts";
import { DAY_NAMES, resolveWorkingWindow } from "../src/lib/availability.ts";
import { rowToPublicBusiness } from "../src/lib/businessMapping.ts";

// ---------------------------------------------------------------------------
// The Google-listing import. Two rule sets are pinned here:
//   - HOURS: imported hours must never make a real business unbookable. The
//     booking engine reads `close <= open` as CLOSED and matches English day
//     names byte-for-byte, so the mapper conforms to availability.ts - never
//     the other way round.
//   - TRUST: the star rating shown "on Google" is server-fetched by place_id.
//     A rating number arriving from a browser is a forgery by definition.
// ---------------------------------------------------------------------------

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
const stripComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const period = (day, open, closeDay, close) => ({
  open: { day, time: open },
  ...(close === undefined ? {} : { close: { day: closeDay, time: close } }),
});

// ---------------------------------------------------------------------------
// Hours mapping
// ---------------------------------------------------------------------------

test("a normal week maps day indices 0=Sunday and emits all 7 English days, Monday first", () => {
  const mapped = googlePeriodsToDayHours([
    period(1, "0900", 1, "1730"), // Monday
    period(0, "1000", 0, "1600"), // Sunday
  ]);
  assert.equal(mapped.length, 7);
  assert.equal(mapped[0].day, "Monday");
  assert.equal(mapped[6].day, "Sunday");
  assert.deepEqual(mapped[0], { day: "Monday", open: "09:00", close: "17:30", isClosed: false });
  assert.deepEqual(mapped[6], { day: "Sunday", open: "10:00", close: "16:00", isClosed: false });
  // Days Google omitted are closed, shaped like the dashboard's default rows.
  assert.deepEqual(mapped[1], { day: "Tuesday", open: "09:00", close: "17:00", isClosed: true });
  for (const entry of mapped) assert.ok(DAY_NAMES.includes(entry.day), `${entry.day} must be a booking-engine day key`);
  const uniqueDays = new Set(mapped.map((entry) => entry.day));
  assert.equal(uniqueDays.size, 7, "one row per day - the engine reads only the first row per day");
});

test("overnight hours clamp to 23:59 instead of importing a CLOSED day", () => {
  // 18:00 Friday - 02:00 Saturday. Mapped literally, close(02:00) < open(18:00)
  // and the booking engine would treat Friday as closed - the import would
  // make a real salon unbookable on its busiest night.
  const mapped = googlePeriodsToDayHours([period(5, "1800", 6, "0200")]);
  const friday = mapped.find((entry) => entry.day === "Friday");
  assert.deepEqual(friday, { day: "Friday", open: "18:00", close: "23:59", isClosed: false });
  assert.deepEqual(resolveWorkingWindow(mapped, undefined, "Friday"), { openMinutes: 18 * 60, closeMinutes: 23 * 60 + 59 });
});

test("a midnight close maps to 23:59, never 00:00 or 24:00", () => {
  // 09:00-24:00 arrives as close {day+1, "0000"}. "00:00" would read as
  // close <= open (closed); "24:00" fails parseHhMm (also closed).
  const mapped = googlePeriodsToDayHours([period(2, "0900", 3, "0000")]);
  const tuesday = mapped.find((entry) => entry.day === "Tuesday");
  assert.equal(tuesday.close, "23:59");
  assert.notEqual(resolveWorkingWindow(mapped, undefined, "Tuesday"), null);
});

test("Google's 24h sentinel (single period, day 0, 0000, no close) opens all seven days", () => {
  const mapped = googlePeriodsToDayHours([{ open: { day: 0, time: "0000" } }]);
  assert.equal(mapped.length, 7);
  for (const entry of mapped) {
    assert.deepEqual({ open: entry.open, close: entry.close, isClosed: entry.isClosed }, { open: "00:00", close: "23:59", isClosed: false });
  }
  assert.deepEqual(resolveWorkingWindow(mapped, undefined, "Wednesday"), { openMinutes: 0, closeMinutes: 23 * 60 + 59 });
});

test("split shifts collapse to one row per day with the widest envelope", () => {
  const mapped = googlePeriodsToDayHours([
    period(3, "0900", 3, "1200"),
    period(3, "1400", 3, "1800"),
  ]);
  const wednesday = mapped.filter((entry) => entry.day === "Wednesday");
  assert.equal(wednesday.length, 1, "two rows for one day would be half-ignored by lookupDay's find()");
  assert.deepEqual(wednesday[0], { day: "Wednesday", open: "09:00", close: "18:00", isClosed: false });
});

test("times from hours/minutes fields when the 4-char time string is absent", () => {
  const mapped = googlePeriodsToDayHours([
    { open: { day: 4, hours: 9, minutes: 5 }, close: { day: 4, hours: 17, minutes: 0 } },
  ]);
  const thursday = mapped.find((entry) => entry.day === "Thursday");
  assert.deepEqual(thursday, { day: "Thursday", open: "09:05", close: "17:00", isClosed: false });
});

test("no usable periods means NULL - existing hours must never be replaced by an all-closed week", () => {
  assert.equal(googlePeriodsToDayHours(undefined), null);
  assert.equal(googlePeriodsToDayHours(null), null);
  assert.equal(googlePeriodsToDayHours([]), null);
  assert.equal(googlePeriodsToDayHours("garbage"), null);
  assert.equal(googlePeriodsToDayHours([{ open: { day: 9, time: "0900" } }]), null);
  assert.equal(googlePeriodsToDayHours([{ open: { day: 1, time: "9am" } }]), null);
});

test("mapper output round-trips through the shared sanitiser unchanged", () => {
  const mapped = googlePeriodsToDayHours([period(1, "0900", 1, "1700")]);
  assert.deepEqual(sanitizeDayHoursInput(mapped), mapped);
});

test("the mapper never does date or timezone maths and never reads weekday_text", () => {
  // Google periods are the place's own wall clock; the availability layer is
  // minutes-since-midnight, timezone-free. The doc comments legitimately NAME
  // the forbidden identifiers, so only executable code is checked.
  const source = stripComments(read("../src/lib/googlePlaces.ts"));
  assert.ok(!/weekday_text/.test(source), "day keys must come from period.day indices, never weekday_text");
  assert.ok(!/utc_offset|getTimezoneOffset/.test(source), "no timezone maths in the mapper");
});

// ---------------------------------------------------------------------------
// Snapshot validation
// ---------------------------------------------------------------------------

const NOW = 1_800_000_000_000;
const validSnapshot = (overrides = {}) => ({
  placeId: "ChIJN1t_tDeuEmsRUsoyG83frY4",
  rating: 4.6,
  ratingCount: 128,
  mapsUri: "https://maps.google.com/?cid=123",
  fetchedAt: NOW - 1000,
  ...overrides,
});

test("place_id validation blocks URL injection and garbage", () => {
  assert.equal(isValidGooglePlaceId("ChIJN1t_tDeuEmsRUsoyG83frY4"), true);
  assert.equal(isValidGooglePlaceId(""), false);
  assert.equal(isValidGooglePlaceId("short"), false);
  assert.equal(isValidGooglePlaceId("ChIJ&key=evil"), false);
  assert.equal(isValidGooglePlaceId("a".repeat(600)), false);
  assert.equal(isValidGooglePlaceId(42), false);
});

test("a valid snapshot passes and the rating is rounded to one decimal", () => {
  const parsed = parseGooglePlaceSnapshot(validSnapshot({ rating: 4.649 }), NOW);
  assert.equal(parsed.rating, 4.6);
  assert.equal(parsed.ratingCount, 128);
});

test("junk snapshots are rejected wholesale", () => {
  for (const overrides of [
    { rating: 0 }, // zero-review listing
    { rating: 5.1 },
    { rating: Number.NaN },
    { rating: "4.8" }, // strings never pass - jsonb can hold anything
    { ratingCount: 0 },
    { ratingCount: -1 },
    { ratingCount: 2.5 },
    { placeId: "nope" },
    { fetchedAt: undefined },
    { fetchedAt: NOW + 2 * 60 * 60 * 1000 }, // future beyond clock-skew tolerance
  ]) {
    assert.equal(parseGooglePlaceSnapshot(validSnapshot(overrides), NOW), null, JSON.stringify(overrides));
  }
});

test("a non-Google mapsUri is replaced with the constructed place_id fallback", () => {
  const parsed = parseGooglePlaceSnapshot(validSnapshot({ mapsUri: "https://evil.example.com/phish" }), NOW);
  assert.equal(parsed.mapsUri, mapsUriFallback(validSnapshot().placeId));
  assert.match(parsed.mapsUri, /^https:\/\/www\.google\.com\/maps\/place\/\?q=place_id:/);
});

test("the refresh throttle: fresh same-id snapshots are kept, everything else refreshes", () => {
  const id = validSnapshot().placeId;
  assert.equal(shouldRefreshSnapshot(validSnapshot(), id, NOW), false, "fresh snapshot must not re-bill Google");
  assert.equal(shouldRefreshSnapshot(validSnapshot({ fetchedAt: NOW - 25 * 60 * 60 * 1000 }), id, NOW), true, "older than 24h");
  assert.equal(shouldRefreshSnapshot(validSnapshot(), "ChIJdifferentPlaceId12345", NOW), true, "different listing");
  assert.equal(shouldRefreshSnapshot(undefined, id, NOW), true);
  assert.equal(shouldRefreshSnapshot({ placeId: id }, id, NOW), true, "link-only record has no numbers yet");
});

// ---------------------------------------------------------------------------
// The display predicate
// ---------------------------------------------------------------------------

test("platform reviews always win: any internal count hides the Google badge", () => {
  const extra = { googlePlace: validSnapshot(), publishAddress: true };
  assert.notEqual(googleRatingBadge(extra, 0, NOW), null);
  assert.equal(googleRatingBadge(extra, 1, NOW), null, "the first real review takes over");
  assert.equal(googleRatingBadge(extra, 50, NOW), null);
});

test("the badge is exactly {rating, ratingCount, mapsUri} - nothing else may leak", () => {
  const badge = googleRatingBadge({ googlePlace: validSnapshot(), publishAddress: true }, 0, NOW);
  assert.deepEqual(Object.keys(badge).sort(), ["mapsUri", "rating", "ratingCount"]);
  assert.equal(badge.rating, 4.6);
  assert.equal(badge.mapsUri, "https://maps.google.com/?cid=123");
});

test("the 30-day boundary: one ms inside shows, one ms outside hides (Google caching ToS)", () => {
  const inside = { googlePlace: validSnapshot({ fetchedAt: NOW - GOOGLE_SNAPSHOT_MAX_AGE_MS + 1 }) };
  const outside = { googlePlace: validSnapshot({ fetchedAt: NOW - GOOGLE_SNAPSHOT_MAX_AGE_MS - 1 }) };
  assert.notEqual(googleRatingBadge(inside, 0, NOW), null);
  assert.equal(googleRatingBadge(outside, 0, NOW), null);
});

test("a private address keeps the badge but drops the maps link", () => {
  // The maps URL reveals the business's address; publishAddress gates the
  // LINK only, not the rating itself.
  for (const extra of [
    { googlePlace: validSnapshot() }, // flag absent
    { googlePlace: validSnapshot(), publishAddress: false },
  ]) {
    const badge = googleRatingBadge(extra, 0, NOW);
    assert.equal(badge.mapsUri, "");
    assert.equal(badge.rating, 4.6);
  }
});

test("absent, link-only and zero-review records all mean no badge", () => {
  assert.equal(googleRatingBadge(null, 0, NOW), null);
  assert.equal(googleRatingBadge({}, 0, NOW), null);
  assert.equal(googleRatingBadge({ googlePlace: { placeId: validSnapshot().placeId } }, 0, NOW), null);
  assert.equal(googleRatingBadge({ googlePlace: validSnapshot({ rating: 0, ratingCount: 0 }) }, 0, NOW), null);
});

test("rowToPublicBusiness carries the badge under the same rule as /api/businesses", () => {
  const row = {
    id: "b1",
    business_name: "Test Salon",
    company_name: null,
    slug: null,
    logo: null,
    header_image: null,
    borough: null,
    listing_status: "published",
    trust_state: "verified",
    rating_sum: 0,
    rating_count: 0,
    matching_profile: {},
    extra: { googlePlace: { ...validSnapshot(), fetchedAt: Date.now() }, publishAddress: true },
  };
  assert.notEqual(rowToPublicBusiness(row).googleRating, null);
  assert.equal(rowToPublicBusiness({ ...row, rating_count: 3, rating_sum: 14 }).googleRating, null, "internal reviews take over");
  assert.equal(rowToPublicBusiness({ ...row, extra: null }).googleRating, null, "never-linked businesses are untouched");
});

// ---------------------------------------------------------------------------
// Trust source pins
// ---------------------------------------------------------------------------

test("the client Autocomplete never requests rating fields", () => {
  const source = stripComments(read("../src/components/GoogleBusinessLookup.tsx"));
  assert.ok(!/"rating"/.test(source), "a client-sourced rating is forgeable - the server fetches it by place_id");
  assert.ok(!/user_ratings_total/.test(source), "same rule for the count");
  // The disabled path is untouched: manual entry stays the permanent fallback.
  assert.match(source, /if \(!ready\) return null/);
});

test("the PATCH route accepts only the place_id - never rating numbers or a maps URL", () => {
  const source = stripComments(read("../src/app/api/account/business-profile/route.ts"));
  assert.match(source, /body\.googlePlaceId/, "linking happens via googlePlaceId");
  assert.ok(!/body\.googleRating|body\.rating\b|body\.mapsUri|body\.fetchedAt/.test(source), "rating fields must never be body-derived");
  assert.match(source, /resolveGooglePlaceRecord/, "the snapshot comes from the server-side fetch");
  assert.match(source, /delete merged\.googlePlace/, "unlink removes the key from the jsonb");
});

test("the refresh endpoint takes zero client input and is rate limited", () => {
  const source = stripComments(read("../src/app/api/account/google-rating/route.ts"));
  assert.ok(!/request\.json|body/.test(source), "no body: it can only refresh what an authed save already linked");
  assert.match(source, /enforceDurableRateLimit\(`google-rating:/);
  assert.match(source, /readGooglePlaceLink/, "the place_id comes from the caller's own stored record");
});

test("both public mappers use THE one predicate, and the raw snapshot never leaves", () => {
  for (const file of ["../src/app/api/businesses/route.ts", "../src/lib/businessMapping.ts"]) {
    const source = stripComments(read(file));
    assert.match(source, /googleRatingBadge\(extra, ratingCount\)/, `${file} must derive the badge, never ship jsonb`);
    assert.ok(!/fetchedAt/.test(source), `${file}: fetchedAt is internal bookkeeping`);
  }
});

test("the hero shows Google only in the no-reviews slot, after the dev mock", () => {
  const source = read("../src/app/business/[id]/BusinessProfileClient.tsx");
  const mockIndex = source.indexOf("isMock ?");
  const internalIndex = source.indexOf("realRatingAvg !== null ?");
  const googleIndex = source.indexOf(": googleRating ? (");
  assert.ok(mockIndex > -1 && internalIndex > -1 && googleIndex > -1);
  assert.ok(mockIndex < internalIndex && internalIndex < googleIndex, "branch order: mock, then platform stars, then Google");
});

test("the server key never leaks into logs or errors, and only the server lib reads it", () => {
  const serverLib = read("../src/lib/googlePlacesServer.ts");
  for (const line of serverLib.split("\n")) {
    if (!line.includes("GOOGLE_MAPS_SERVER_API_KEY")) continue;
    assert.ok(!/console|Error\(/.test(line), `the key must never reach a log or error: ${line.trim()}`);
  }
  // The route catch echoes error.message to the browser, so a thrown URL
  // would publish the key. The fetch helper must swallow everything.
  assert.match(serverLib, /catch \{/, "the fetch wrapper never throws upward");
  assert.ok(!read("../src/lib/googlePlaces.ts").includes("GOOGLE_MAPS_SERVER_API_KEY"), "the pure lib stays env-free");
});

test("the env var is documented and health reports the boolean", () => {
  assert.match(read("../.env.example"), /^GOOGLE_MAPS_SERVER_API_KEY=/m);
  assert.match(read("../src/app/api/health/route.ts"), /googlePlaces: isGooglePlacesServerConfigured\(\)/);
});

// ---------------------------------------------------------------------------
// The paste-tolerant key readers
// ---------------------------------------------------------------------------

test("a two-keys-on-two-lines paste degrades to the FIRST working key", async () => {
  // The real outage: the Vercel value held two keys separated by a newline.
  // The Maps JS still loaded (no console errors) but tile auth failed
  // silently and the discover map rendered an empty panel.
  const { mapsBrowserKey, mapsEnabled } = await import("../src/lib/mapsKey.ts");
  const saved = { key: process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY, on: process.env.NEXT_PUBLIC_GOOGLE_MAPS_ENABLED };
  try {
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = "AIzaFirstKey000\nAIzaSecondKey111";
    assert.equal(mapsBrowserKey(), "AIzaFirstKey000");
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = "  AIzaPadded222  ";
    assert.equal(mapsBrowserKey(), "AIzaPadded222");
    delete process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    assert.equal(mapsBrowserKey(), "");
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_ENABLED = "true\n";
    assert.equal(mapsEnabled(), true, "a trailing newline must not read as disabled");
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_ENABLED = "false";
    assert.equal(mapsEnabled(), false);
  } finally {
    if (saved.key === undefined) delete process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY; else process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = saved.key;
    if (saved.on === undefined) delete process.env.NEXT_PUBLIC_GOOGLE_MAPS_ENABLED; else process.env.NEXT_PUBLIC_GOOGLE_MAPS_ENABLED = saved.on;
  }
});

test("every Maps consumer reads through the shared helpers - never process.env directly", () => {
  for (const file of [
    "../src/components/GoogleBusinessLookup.tsx",
    "../src/components/LocationFields.tsx",
    "../src/app/discover/page.tsx",
  ]) {
    const source = stripComments(read(file));
    assert.ok(!/process\.env\.NEXT_PUBLIC_GOOGLE_MAPS/.test(source), `${file}: raw env reads bypass the paste tolerance`);
    assert.match(source, /mapsBrowserKey\(\)/, `${file}: must use the shared key reader`);
  }
  const serverLib = stripComments(read("../src/lib/googlePlacesServer.ts"));
  assert.match(serverLib, /\.trim\(\)\.split\(\/\\s\+\/\)/, "the server key gets the same paste tolerance");
});
