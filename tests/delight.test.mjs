import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  CONFETTI_COLOURS,
  DEDUPE_WINDOW_MS,
  DELIGHT_KEYS,
  DELIGHT_MOMENTS,
  EMPTY_QUEUE,
  FLASH_MAX_AGE_MS,
  MAX_PENDING,
  ONCE_STORAGE_PREFIX,
  advanceDelight,
  claimOnce,
  confettiPieces,
  countEmoji,
  enqueueDelight,
  hasClaimedOnce,
  iconFor,
  isDelightKey,
  isFirstBooking,
  messageKeysFor,
  nextVariantIndex,
  parseFlash,
  pointsGainedSince,
  presentationFor,
  serializeFlash,
  stripEmoji,
} from "../src/lib/delight.ts";
import { delightMessages } from "../src/lib/i18n/messages/delight.ts";
import { onboardingFlowMessages } from "../src/lib/i18n/messages/onboardingFlow.ts";
import { translate } from "../src/lib/i18n/t.ts";

// ---------------------------------------------------------------------------
// The customer "delight" system (src/lib/delight.ts): which message is shown,
// that the same one is not shown twice in a row or twice within seconds, that
// a once-only celebration really is once, and that reduced motion means no
// movement. Plus the tone rules for the copy, checked mechanically.
// ---------------------------------------------------------------------------

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
const request = (key, id = 1, extra = {}) => ({ id, key, variant: 0, ...extra });
const words = (text) => stripEmoji(text).split(/\s+/).filter(Boolean).length;

function fakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => void data.set(key, String(value)),
    removeItem: (key) => void data.delete(key),
  };
}

const throwingStorage = {
  getItem() {
    throw new Error("storage is disabled");
  },
  setItem() {
    throw new Error("storage is disabled");
  },
};

// ---- Catalogue and copy -----------------------------------------------------

test("every moment has all its wordings, in English and Turkish, and nothing is left over", () => {
  const expected = new Set(["dismiss", "action.viewBookings"]);
  for (const key of DELIGHT_KEYS) {
    const spec = DELIGHT_MOMENTS[key];
    assert.ok(spec.variants >= 2 && spec.variants <= 4, `${key}: 2 to 4 wordings, so it never reads like a recording`);
    for (let variant = 0; variant < spec.variants; variant += 1) {
      const keys = messageKeysFor(key, variant);
      expected.add(keys.title);
      if (keys.body) expected.add(keys.body);
      assert.equal(keys.body !== null, spec.level === "big", `${key}: only a big moment has a second line`);
    }
  }
  for (const locale of ["en", "tr"]) {
    assert.deepEqual(Object.keys(delightMessages[locale]).sort(), [...expected].sort(), `${locale}: dictionary and catalogue disagree`);
  }
});

test("messageKeysFor wraps an out-of-range variant instead of producing a missing key", () => {
  assert.deepEqual(messageKeysFor("booking_confirmed", 0), { title: "booking_confirmed.1", body: null });
  assert.deepEqual(messageKeysFor("booking_confirmed", 4), { title: "booking_confirmed.1", body: null });
  assert.deepEqual(messageKeysFor("booking_confirmed", -1), { title: "booking_confirmed.4", body: null });
  assert.deepEqual(messageKeysFor("first_booking", 2), { title: "first_booking.3.title", body: "first_booking.3.body" });
});

test("tone: short lines, at most one emoji per moment, and none of the words we never use", () => {
  const banned = /\b(babe|hun|hunny|honey|queen|girl ?boss|gorgeous|sexy|hottie|sweetie|darling|finally look|güzelim|canım|tatlım|hanımefendi|kraliçe|bebeğim|aşkım)\b/iu;
  for (const locale of ["en", "tr"]) {
    const dict = delightMessages[locale];
    for (const key of DELIGHT_KEYS) {
      const spec = DELIGHT_MOMENTS[key];
      for (let variant = 0; variant < spec.variants; variant += 1) {
        const keys = messageKeysFor(key, variant);
        const title = dict[keys.title];
        const body = keys.body ? dict[keys.body] : "";
        const where = `${locale} ${keys.title}`;
        assert.ok(countEmoji(`${title} ${body}`) <= 1, `${where}: at most one emoji per message`);
        assert.ok(!banned.test(`${title} ${body}`), `${where}: uses a word that is off-tone`);
        assert.ok(!/!/.test(`${title} ${body}`), `${where}: no exclamation marks - warm, not shouty`);
        if (spec.level === "big") {
          assert.ok(words(title) <= 5, `${where}: a headline is at most 5 words (has ${words(title)})`);
          assert.ok(words(body) <= 12, `${where}: the line under it is at most 12 words (has ${words(body)})`);
        } else if (spec.level === "small") {
          assert.ok(words(title) <= 8, `${where}: a pill is at most 8 words (has ${words(title)})`);
        } else {
          assert.ok(words(title) <= 12, `${where}: a neutral confirmation is at most 12 words`);
          assert.equal(countEmoji(title), 0, `${where}: a neutral confirmation carries no emoji`);
        }
      }
    }
  }
});

test("sad actions are neutral, never a celebration", () => {
  assert.equal(DELIGHT_MOMENTS.booking_cancelled.level, "neutral");
  assert.equal(iconFor("booking_cancelled", "anything ✨"), "calm");
  const neutral = presentationFor("neutral", false);
  assert.equal(neutral.confetti, false);
  assert.equal(neutral.motion, false, "a cancellation does not animate");
  // No moment exists for deleting an account or declining a quote.
  for (const key of DELIGHT_KEYS) assert.ok(!/delete|declin|remov/.test(key), `${key}: there must be no moment for a sad action`);
});

test("placeholders in a message are filled", () => {
  for (const locale of ["en", "tr"]) {
    for (const variant of [0, 1]) {
      const text = translate(delightMessages, locale, messageKeysFor("points_earned", variant).title, { points: 50 });
      assert.match(text, /50/);
      assert.doesNotMatch(text, /[{}]/);
    }
  }
});

// ---- Rotation -----------------------------------------------------------------

test("nextVariantIndex never repeats the wording shown last time", () => {
  for (const count of [2, 3, 4]) {
    for (let last = 0; last < count; last += 1) {
      for (const roll of [0, 0.1, 0.25, 0.5, 0.75, 0.999999]) {
        const next = nextVariantIndex(count, last, () => roll);
        assert.notEqual(next, last, `count ${count}, last ${last}, roll ${roll}`);
        assert.ok(Number.isInteger(next) && next >= 0 && next < count);
      }
    }
  }
});

test("nextVariantIndex reaches every other wording, and copes with bad input", () => {
  const seen = new Set();
  for (let step = 0; step < 100; step += 1) seen.add(nextVariantIndex(4, 1, () => step / 100));
  assert.deepEqual([...seen].sort(), [0, 2, 3], "all wordings except the last one are reachable");

  assert.equal(nextVariantIndex(1, 0), 0, "one wording: nothing to rotate");
  assert.equal(nextVariantIndex(0, null), 0);
  assert.equal(nextVariantIndex(3, null, () => 0.99), 2, "no history: any wording");
  assert.equal(nextVariantIndex(3, 7, () => 0), 0, "a stale stored index is ignored");
  assert.equal(nextVariantIndex(3, undefined, () => 1), 2, "a random() of exactly 1 cannot index out of range");
});

test("rotating a real sequence never shows the same line twice running", () => {
  let last = null;
  let state = 7;
  const random = () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
  for (let step = 0; step < 200; step += 1) {
    const next = nextVariantIndex(DELIGHT_MOMENTS.booking_confirmed.variants, last, random);
    assert.notEqual(next, last);
    last = next;
  }
});

// ---- Queue and de-duplication -------------------------------------------------

test("the first moment shows at once; later ones wait their turn", () => {
  let state = enqueueDelight(EMPTY_QUEUE, request("review_submitted", 1), 0);
  assert.equal(state.current?.id, 1);
  assert.deepEqual(state.pending, []);

  state = enqueueDelight(state, request("profile_updated", 2), 100);
  assert.equal(state.current?.id, 1, "nothing is stacked on top of the moment on screen");
  assert.deepEqual(state.pending.map((item) => item.id), [2]);

  state = advanceDelight(state);
  assert.equal(state.current?.id, 2);
  state = advanceDelight(state);
  assert.equal(state.current, null);
  assert.equal(advanceDelight(state), state, "advancing an empty queue changes nothing");
});

test("a duplicate fired within a few seconds is dropped", () => {
  const first = enqueueDelight(EMPTY_QUEUE, request("booking_confirmed", 1), 1000);

  // Same key while it is still on screen.
  assert.equal(enqueueDelight(first, request("booking_confirmed", 2), 1200), first);

  // Same key just after it left the screen, still inside the window.
  const gone = advanceDelight(first);
  assert.equal(gone.current, null);
  assert.equal(enqueueDelight(gone, request("booking_confirmed", 3), 1000 + DEDUPE_WINDOW_MS - 1), gone);

  // Once the window has passed it is a new moment.
  const later = enqueueDelight(gone, request("booking_confirmed", 4), 1000 + DEDUPE_WINDOW_MS);
  assert.equal(later.current?.id, 4);

  // A different moment is never mistaken for a duplicate.
  assert.equal(enqueueDelight(gone, request("review_submitted", 5), 1001).current?.id, 5);
});

test("a duplicate of a moment that is still waiting is dropped too", () => {
  let state = enqueueDelight(EMPTY_QUEUE, request("review_submitted", 1), 0);
  state = enqueueDelight(state, request("profile_updated", 2), 10);
  assert.equal(enqueueDelight(state, request("profile_updated", 3), DEDUPE_WINDOW_MS * 10), state);
});

test("a burst of different moments cannot pile up, and a milestone is never the one discarded", () => {
  let state = enqueueDelight(EMPTY_QUEUE, request("first_booking", 1), 0);
  state = enqueueDelight(state, request("profile_updated", 2), 1);
  state = enqueueDelight(state, request("job_posted", 3), 2);
  state = enqueueDelight(state, request("referral_shared", 4), 3);
  state = enqueueDelight(state, request("voucher_claimed", 5), 4);
  assert.ok(state.pending.length <= MAX_PENDING, "the queue is capped");
  assert.ok(state.pending.some((item) => item.key === "job_posted"), "the big moment survived");
  assert.equal(state.current?.id, 1);
});

test("a milestone takes over from a pill at once, but never cuts a cancellation notice short", () => {
  // Onboarding: the last step's pill is showing when she finishes.
  let state = enqueueDelight(EMPTY_QUEUE, request("onboarding_location", 1), 0);
  state = enqueueDelight(state, request("onboarding_finished", 2), 500);
  assert.equal(state.current?.key, "onboarding_finished", "no waiting behind a thank-you pill");
  assert.deepEqual(state.pending, [], "and the pill does not come back afterwards");

  let neutral = enqueueDelight(EMPTY_QUEUE, request("booking_cancelled", 1), 0);
  neutral = enqueueDelight(neutral, request("first_booking", 2), 500);
  assert.equal(neutral.current?.key, "booking_cancelled", "information she needs stays for its full time");
  assert.deepEqual(neutral.pending.map((item) => item.key), ["first_booking"]);

  let twoBig = enqueueDelight(EMPTY_QUEUE, request("job_posted", 1), 0);
  twoBig = enqueueDelight(twoBig, request("quote_accepted", 2), 500);
  assert.equal(twoBig.current?.key, "job_posted", "one milestone never interrupts another");
});

// ---- Reduced motion and timing ------------------------------------------------

test("reduced motion: no confetti and no movement at any level, only a fade", () => {
  for (const level of ["small", "big", "neutral"]) {
    const reduced = presentationFor(level, true, true);
    assert.equal(reduced.motion, false, `${level}: no movement`);
    assert.equal(reduced.confetti, false, `${level}: no confetti`);
    // The message is still shown, for the same reading time.
    assert.equal(reduced.durationMs, presentationFor(level, false, true).durationMs, `${level}: same reading time`);
    assert.ok(reduced.durationMs > 0);
  }
});

test("with motion allowed: a pill moves, only a milestone gets the burst, and timings match the brief", () => {
  const small = presentationFor("small", false);
  assert.deepEqual({ motion: small.motion, confetti: small.confetti, fullWidth: small.fullWidth }, { motion: true, confetti: false, fullWidth: false });
  assert.ok(small.durationMs >= 2000 && small.durationMs <= 2500, "a pill stays about 2 to 2.5 seconds");

  const big = presentationFor("big", false);
  assert.deepEqual({ motion: big.motion, confetti: big.confetti, fullWidth: big.fullWidth }, { motion: true, confetti: true, fullWidth: true });
  assert.ok(big.durationMs >= 2800 && big.durationMs <= 3500, "a milestone stays about 3 seconds");
  assert.ok(presentationFor("big", false, true).durationMs > big.durationMs, "longer when there is a button to reach");
});

test("the visual layer reads the reduced-motion setting and never takes focus", () => {
  const layer = read("../src/components/delight/DelightLayer.tsx");
  const burst = read("../src/components/delight/DelightBurst.tsx");
  const provider = read("../src/context/DelightContext.tsx");
  assert.match(layer, /useReducedMotion\(\)/, "prefers-reduced-motion is read from the browser");
  assert.match(layer, /presentationFor\(spec\.level, reducedMotion/, "and passed through the one rule");
  assert.match(burst, /presentation\.confetti \? confettiPieces/, "no pieces are even created without motion");
  assert.match(provider, /role="status" aria-live="polite"/, "messages are announced politely");
  assert.match(layer, /aria-hidden="true"/, "the visible pill is a duplicate, hidden from assistive tech");
  for (const [name, source] of [["layer", layer], ["burst", burst], ["provider", provider]]) {
    assert.doesNotMatch(source, /autoFocus|\.focus\(\)\s*;?\s*\/\/ steal/, `${name}: must not take focus`);
    assert.doesNotMatch(source, /aria-modal|role="dialog"|role="alertdialog"/, `${name}: a moment is not a dialog and must not trap focus`);
    assert.doesNotMatch(source, /react-confetti|canvas/i, `${name}: CSS / SVG / framer-motion only`);
  }
  assert.match(provider, /dynamic\(\(\) => import\("@\/components\/delight\/DelightLayer"\)/, "the visuals are loaded on demand");
  assert.match(layer, /dynamic\(\(\) => import\("\.\/DelightBurst"\)/, "the big celebration is its own lazy chunk");
});

// ---- Once-only moments --------------------------------------------------------

test("a once-only moment can be claimed exactly one time, and the claim survives a reload", () => {
  const storage = fakeStorage();
  const id = "first_booking:customer-1";
  assert.equal(hasClaimedOnce(id, storage, new Set()), false);
  assert.equal(claimOnce(id, storage, new Set(), 123), true, "first time");
  assert.equal(storage.getItem(ONCE_STORAGE_PREFIX + id), "123");

  // A "reload": fresh memory, same storage.
  assert.equal(hasClaimedOnce(id, storage, new Set()), true);
  assert.equal(claimOnce(id, storage, new Set()), false, "never again");

  // Another customer on the same browser is unaffected.
  assert.equal(claimOnce("first_booking:customer-2", storage, new Set()), true);
});

test("when storage throws, once-only still holds for the page instead of repeating", () => {
  const memory = new Set();
  assert.equal(claimOnce("birthday:u1:2026", throwingStorage, memory), true);
  assert.equal(claimOnce("birthday:u1:2026", throwingStorage, memory), false);
  assert.equal(hasClaimedOnce("birthday:u1:2026", null, memory), true);
  assert.equal(claimOnce("x", null, new Set()), true, "no storage at all is fine");
});

test("first booking: decided by the server's count, and unknown is not 'first'", () => {
  assert.equal(isFirstBooking(1, false), true, "only the booking just made");
  assert.equal(isFirstBooking(0, false), false, "an empty read is not proof of a first booking");
  assert.equal(isFirstBooking(1, false, false), false, "the one booking seen is not the one just made: stale read");
  assert.equal(isFirstBooking(2, false), false, "she has booked before");
  assert.equal(isFirstBooking(null, false), false, "could not load her bookings: do not claim a first");
  assert.equal(isFirstBooking(undefined, false), false);
  assert.equal(isFirstBooking(1, true), false, "already celebrated on this device");
});

test("loyalty points: only a real rise since the last visit is thanked", () => {
  assert.equal(pointsGainedSince("100", 150), 50);
  assert.equal(pointsGainedSince("100", 100), 0);
  assert.equal(pointsGainedSince("100", 60), 0, "points spent is not a celebration");
  assert.equal(pointsGainedSince(null, 500), 0, "no baseline on a first visit");
  assert.equal(pointsGainedSince("", 500), 0);
  assert.equal(pointsGainedSince("abc", 500), 0);
});

// ---- A moment that crosses a page load ------------------------------------------

test("a stored moment round-trips, and anything stale, unknown or malformed is ignored", () => {
  const now = 1_000_000;
  const raw = serializeFlash({ key: "account_created" }, now);
  assert.deepEqual(parseFlash(raw, now + 2000), { key: "account_created" });

  const withVars = serializeFlash({ key: "points_earned", vars: { points: 50 }, once: "x:1" }, now);
  assert.deepEqual(parseFlash(withVars, now + 10), { key: "points_earned", vars: { points: 50 }, once: "x:1" });

  assert.equal(parseFlash(raw, now + FLASH_MAX_AGE_MS + 1), null, "too old: the navigation never happened");
  assert.equal(parseFlash(JSON.stringify({ key: "not_a_moment", at: now }), now), null);
  assert.equal(parseFlash(JSON.stringify({ key: "account_created" }), now), null, "no timestamp");
  assert.equal(parseFlash("{not json", now), null);
  assert.equal(parseFlash(null, now), null);
  assert.equal(parseFlash("", now), null);
  // Vars are data from storage: only plain strings and numbers get through.
  const odd = JSON.stringify({ key: "points_earned", at: now, vars: { points: 5, evil: { a: 1 }, name: "x".repeat(500) } });
  const parsed = parseFlash(odd, now);
  assert.equal(parsed.vars.points, 5);
  assert.equal(parsed.vars.evil, undefined);
  assert.equal(parsed.vars.name.length, 80);
});

test("isDelightKey rejects prototype names and non-strings", () => {
  assert.equal(isDelightKey("booking_confirmed"), true);
  for (const value of ["toString", "constructor", "__proto__", "", 3, null, undefined]) assert.equal(isDelightKey(value), false);
});

// ---- Presentation helpers -------------------------------------------------------

test("screen readers get the words without the emoji", () => {
  assert.equal(stripEmoji("You’re all booked 💛"), "You’re all booked");
  assert.equal(stripEmoji("Lovely choice ✨"), "Lovely choice");
  assert.equal(stripEmoji("Saved for later 🤍."), "Saved for later.");
  assert.equal(stripEmoji("Çok teşekkür ederiz"), "Çok teşekkür ederiz", "Turkish letters are untouched");
  assert.equal(countEmoji("✨ and 💛"), 2);
  assert.equal(countEmoji("İyi ki doğdunuz"), 0);
});

test("the icon never repeats the emoji already in the line", () => {
  assert.equal(iconFor("booking_confirmed", "You’re all booked 💛"), "check");
  assert.equal(iconFor("review_submitted", "Thank you, that means a lot"), "heart", "no emoji: the moment's own mark");
  assert.equal(iconFor("review_submitted", "Thank you for sharing 🤍"), "check");
  assert.equal(iconFor("first_booking", "Your first booking 💛 It’s in the diary."), "sparkle");
  assert.equal(iconFor("job_posted", "Your request is live ✨"), "heart");
  assert.equal(iconFor("job_posted", "Beautifully done"), "sparkle");
});

test("the burst is gold, cream and white, deterministic, and split above and below the message", () => {
  const pieces = confettiPieces(40, 42);
  assert.equal(pieces.length, 40);
  assert.deepEqual(confettiPieces(40, 42), pieces, "same seed, same layout - nothing random at render time");
  assert.notDeepEqual(confettiPieces(40, 43), pieces);
  for (const piece of pieces) {
    assert.ok(CONFETTI_COLOURS.includes(piece.colour));
    assert.ok(piece.dx >= -0.5 && piece.dx <= 0.5, "stays inside the viewport width");
    assert.ok(piece.distance >= 150 && piece.distance <= 340);
    assert.ok(piece.delay + piece.duration < 3.2, "finished before the moment leaves");
  }
  assert.equal(pieces.filter((piece) => piece.direction === "up").length, 20);
  for (const colour of CONFETTI_COLOURS) assert.match(colour, /^#(F2BE71|F8D9A0|FFFFFF|D9A441)$/, "brand palette only");
  assert.equal(confettiPieces(500).length, 60, "capped, so a phone is never asked to animate hundreds of nodes");
  assert.deepEqual(confettiPieces(0), []);
});

// ---- Wiring -----------------------------------------------------------------------

test("moments are wired to customer actions only - never the business dashboard, staff area or admin", () => {
  const customerFacing = [
    "../src/app/customer/page.tsx",
    "../src/app/customer/onboarding/page.tsx",
    "../src/app/customer/dashboard/page.tsx",
    "../src/components/onboarding/OnboardingFinish.tsx",
    "../src/components/BookingModal.tsx",
    "../src/components/MyBookings.tsx",
    "../src/components/ReviewsSection.tsx",
    "../src/components/jobs/JobForm.tsx",
    "../src/components/jobs/CustomerJobs.tsx",
    "../src/app/reschedule/page.tsx",
    "../src/app/checkout/success/page.tsx",
    "../src/app/offers/[id]/success/page.tsx",
  ];
  for (const file of customerFacing) assert.match(read(file), /useDelight\(\)|useBookingDelight\(\)/, `${file} should trigger its moment`);

  for (const file of [
    "../src/app/dashboard/page.tsx",
    "../src/app/staff/dashboard/page.tsx",
    "../src/app/gs/page.tsx",
    "../src/components/BookingCalendar.tsx",
    "../src/components/jobs/BusinessJobsTab.tsx",
    "../src/components/DashboardOverview.tsx",
  ]) {
    assert.doesNotMatch(read(file), /useDelight|useBookingDelight|celebrate\(/, `${file} is not customer-facing and must stay quiet`);
  }

  // The profile editor is shared with the business and staff dashboards.
  const profile = read("../src/components/ProfilePage.tsx");
  for (const call of profile.matchAll(/^.*celebrate\(.*$/gm)) {
    const index = profile.indexOf(call[0]);
    assert.match(profile.slice(Math.max(0, index - 260), index + call[0].length), /role === "customer"/, "ProfilePage celebrates for customers only");
  }
});

test("a cancellation is confirmed with the neutral moment, and no error path celebrates", () => {
  const bookings = read("../src/components/MyBookings.tsx");
  assert.match(bookings, /celebrate\("booking_cancelled"\)/);
  for (const file of [
    "../src/components/MyBookings.tsx",
    "../src/components/BookingModal.tsx",
    "../src/components/ReviewsSection.tsx",
    "../src/components/ProfilePage.tsx",
    "../src/app/customer/onboarding/page.tsx",
    "../src/app/reschedule/page.tsx",
  ]) {
    const source = read(file);
    for (const match of source.matchAll(/catch\s*(\([^)]*\))?\s*\{([^{}]*(\{[^{}]*\}[^{}]*)*)\}/g)) {
      assert.doesNotMatch(match[2], /celebrate/, `${file}: a catch block must never celebrate`);
    }
  }
  // A declined quote and a closed job get nothing.
  const jobs = read("../src/components/jobs/CustomerJobs.tsx");
  assert.match(jobs, /if \(action === "accept"\) celebrate\("quote_accepted"/);
  assert.doesNotMatch(jobs, /celebrate\([^)]*declin/);
});

test("one system: the old onboarding celebration and react-confetti are gone from the app", () => {
  for (const file of ["../src/app/customer/onboarding/page.tsx", "../src/app/customer/dashboard/page.tsx", "../src/components/onboarding/OnboardingFinish.tsx"]) {
    const source = read(file);
    assert.doesNotMatch(source, /from "react-confetti"/, `${file}: no second confetti system`);
    assert.doesNotMatch(source, /from "@\/components\/OnboardingCelebration"/);
  }
  assert.match(read("../src/app/layout.tsx"), /<DelightProvider>\{children\}<\/DelightProvider>/, "mounted once, in the root layout");
});

// ---- Onboarding flow ----------------------------------------------------------------

test("customer onboarding: numbered steps, a Skip on every optional step, and nothing optional can block", () => {
  const page = read("../src/app/customer/onboarding/page.tsx");
  assert.match(page, /<OnboardingHeader step=\{step\}/, "the step header shows where she is");
  assert.match(page, /canSkip=\{step > 1\}/, "every step after the first can be skipped");
  assert.match(page, /onSkip=\{\(\) => save\(step === 4, false, true\)\}/, "a skip is saved too, so a reload stays on the next step");
  const validate = page.slice(page.indexOf("const validateStep"), page.indexOf("const bookingReturn"));
  assert.doesNotMatch(validate, /step === [234]/, "steps 2 to 4 have no required fields");
  assert.match(page, /if \(!skipped\) \{/, "a skipped step is not praised");
  assert.match(page, /useOnboardingStepHistory\(/, "Back and Reload are handled");

  for (const locale of ["en", "tr"]) {
    const text = translate(onboardingFlowMessages, locale, "flow.stepOf", { step: 2, total: 4 });
    assert.match(text, /2/);
    assert.match(text, /4/);
    for (const n of [1, 2, 3, 4]) assert.ok(onboardingFlowMessages[locale][`flow.step${n}.name`], `${locale}: step ${n} has a name`);
  }
  assert.equal(translate(onboardingFlowMessages, "en", "flow.stepOf", { step: 2, total: 4 }), "Step 2 of 4");
});

test("skipping the treatments step does not invent an interest for her", () => {
  const route = read("../src/app/api/account/onboarding/route.ts");
  assert.doesNotMatch(route, /services = \["Hair & Styling"\]/, "no made-up default category");
});

test("checker pins: no celebration on a complaint, a processing payment, or a stale booking read", () => {
  const reviews = read("../src/components/ReviewsSection.tsx");
  assert.match(reviews, /if \(rating >= 3\) celebrate\("review_submitted"\)/, "a 1-2 star review gets no sparkle");
  const modal = read("../src/components/BookingModal.tsx");
  assert.match(modal, /if \(paymentStatus === "succeeded"\) void celebrateBooking\(/, "deposit: only a succeeded payment");
  assert.match(modal, /celebrateBooking\(user\.id, booking\.id\)/, "first-booking check is tied to the booking just made");
  const jobs = read("../src/components/jobs/CustomerJobs.tsx");
  assert.match(jobs, /if \(status === "succeeded"\) celebrate\("quote_accepted"/, "quote deposit: only a succeeded payment");
  assert.match(read("../src/components/DepositPayment.tsx"), /onPaid\(result\.paymentIntent\?\.status\)/);
  const hook = read("../src/hooks/useBookingDelight.ts");
  assert.match(hook, /total > 1\) markCelebratedOnce/, "an empty or stale read must not burn the first-booking moment");
});

test("checker pins: onboarding moves focus to the new step and ties errors to fields", () => {
  const header = read("../src/components/onboarding/OnboardingHeader.tsx");
  assert.match(header, /heading\.focus\(\{ preventScroll: true \}\)/);
  const page = read("../src/app/customer/onboarding/page.tsx");
  assert.match(page, /id="onboarding-error"/);
  assert.match(page, /"aria-describedby": "onboarding-error"/);
});

test("checker pins: Turkish reschedule copy never says 'ertelendi'", () => {
  for (const [key, value] of Object.entries(delightMessages.tr)) {
    if (key.startsWith("booking_rescheduled")) assert.doesNotMatch(value, /ertele/i, `${key}: ${value}`);
  }
});

test("r18 + r19: job posted once per job on both paths; no welcome pill on the job-draft path", () => {
  const form = read("../src/components/jobs/JobForm.tsx");
  // Exactly one call, inside finish(), which only the two confirmed-success
  // paths reach (postDirect after a 2xx, and the auto-post of the saved draft).
  assert.equal((form.match(/celebrate\(/g) || []).length, 1, "one job_posted call site");
  const finish = form.slice(form.indexOf("const finish = useCallback"), form.indexOf("/** Signed in, straight to the jobs API"));
  // Verify later: a HELD job (unconfirmed email) gets no "live" moment here;
  // it fires when the job is released (UnverifiedEmailBanner).
  assert.match(finish, /if \(jobId && !held\) celebrate\("job_posted", \{ once: `job_posted:\$\{jobId\}` \}\);/, "keyed on the job id, not for a held job");
  assert.match(form, /finish\(result\.jobId, 0, result\.held === true\)/, "auto-post path ends in finish()");
  assert.match(form, /finish\(created\?\.id, dropped, created\?\.held === true\)/, "direct post ends in finish()");
  assert.match(read("../src/components/verify/UnverifiedEmailBanner.tsx"), /if \(status\.releasedJobs > 0\) celebrate\("job_posted"/, "the moment fires on release");

  // Verify later: two places create the account (the one-screen form, and the
  // "finish setting up" form after a sign-in) - both only after createProfile
  // returned true, both skipped when the job form is next.
  const signup = read("../src/app/customer/page.tsx");
  assert.equal((signup.match(/celebrateAfterNavigation\("account_created"\)/g) || []).length, 2);
  for (const anchor of ["if (!(await createProfile(dateOfBirth, cleanName))) return;", "if (await createProfile(dateOfBirth, name)) {"]) {
    const from = signup.indexOf(anchor);
    assert.ok(from > 0, anchor);
    const at = signup.indexOf('celebrateAfterNavigation("account_created")', from);
    assert.ok(at > from && at - from < 700, "only after the account exists");
  }
  assert.match(signup, /if \(destination === onboardingUrl\) celebrateAfterNavigation\("account_created"\)/, "not when the job form is next");

  // The finish screen's "Finish my request" posts a waiting draft via ?post=1.
  const finishScreen = read("../src/components/onboarding/OnboardingFinish.tsx");
  assert.match(finishScreen, /isJobPostPending\(\) \? JOB_FORM_POST_PATH : JOB_FORM_PATH/);
  assert.match(finishScreen, /href=\{jobHref\}/);
});
