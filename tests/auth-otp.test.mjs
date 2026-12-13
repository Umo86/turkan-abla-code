import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

// ---------------------------------------------------------------------------
// Why these pins exist.
//
// The 6-digit signup code stopped working, and the cause was not in the code
// that handles the code at all. The typed code and the emailed link are TWO
// REPRESENTATIONS OF ONE single-use token: redeeming `token_hash` through
// /auth/confirm consumes exactly the confirmation_token that
// verifyOtp({ token }) consumes.
//
// /auth/confirm verified on GET, and every auth email carried that link next to
// the code. Mail systems fetch links in email automatically - Microsoft
// Defender Safe Links (on by default across Microsoft 365), corporate
// gateways, antivirus scanners, unfurlers. Each one spent the token seconds
// after delivery, and the person who then typed their valid code was told it
// had expired.
//
// That asymmetry is why BUSINESS signups failed far more often than customer
// ones: business mail sits behind Outlook and Safe Links, personal mail usually
// does not. The bug looked intermittent and unreproducible because it depended
// on the recipient's mail provider, not on the app.
// ---------------------------------------------------------------------------

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

const confirmRoute = read("../src/app/auth/confirm/route.ts");
const authLib = read("../src/lib/supabaseAuth.ts");

test("/auth/confirm redeems nothing on any method now that Neon Auth owns its links", () => {
  // The original rule was "GET must never spend a one-time token". After the
  // move to Neon Auth this route verifies nothing at all - signup and email
  // change are typed codes and Neon Auth verifies its own reset link - so no
  // method here may call a verifier. A scanner following an old link stays
  // harmless.
  assert.match(confirmRoute, /export function GET/, "old emailed links still need somewhere to land");
  assert.match(confirmRoute, /export function POST/, "old interstitial forms post here too");
  assert.ok(!/verifyOtp\s*\(|token_hash/.test(confirmRoute.replace(/\/\*[\s\S]*?\*\//g, "")), "nothing may be redeemed here any more");
  assert.match(confirmRoute, /NextResponse\.redirect\(/, "both methods just redirect");
});

test("the retired confirm route has no auto-submitting page", () => {
  // It renders nothing, so nothing can submit itself for a JS-executing scanner.
  assert.ok(!/\.submit\(\)|onload\s*=|requestSubmit\(|<form/.test(confirmRoute), "no page, no form, no auto-submit");
});

test("no auth email offers a link that competes with the typed code", () => {
  // Signup and email-change are code-led: a link there is pure downside,
  // because it can only ever destroy the code the user is being asked to type.
  for (const name of ["confirmation.html", "email_change.html"]) {
    const template = read(`../supabase/templates/${name}`);
    const markup = template.replace(/<!--[\s\S]*?-->/g, ""); // the comments explain the rule
    assert.match(template, /\{\{ \.Token \}\}/, `${name}: must still carry the 6-digit code`);
    assert.ok(
      !/href="[^"]*token_hash/.test(markup),
      `${name}: must NOT link a token_hash - it redeems the same token as the code`
    );
  }
});

test("recovery keeps its link, because a reset needs the session it creates", () => {
  // Deliberate asymmetry: /reset-password calls updateUser({ password }), which
  // needs a live recovery session, and only redeeming the link establishes one.
  // The interstitial is what makes that link safe.
  const recovery = read("../supabase/templates/recovery.html");
  assert.match(recovery, /href="[^"]*token_hash/, "recovery is link-led by design");
  assert.match(recovery, /\/auth\/confirm\?/, "and must route through the confirm interstitial");
});

test("the send type and the verify type still pair up", () => {
  // A code minted as 'signup' cannot be redeemed as 'email' or 'magiclink'; the
  // failure is indistinguishable from a wrong code. Both halves are pinned so a
  // future edit cannot break the pairing silently.
  assert.match(authLib, /resend\(\{\s*type:\s*"signup"/s, "the resend must mint a 'signup' token");
  assert.match(
    authLib,
    /const order: EmailOtpPurpose\[\] = purpose === "signup" \? \["signup", "email_change"\]/,
    "verification must try the purpose that was actually dispatched FIRST"
  );
});

test("every locale has the interstitial copy", () => {
  // The confirm page is server-rendered HTML outside React, so a missing key
  // would render the raw key string to a user mid-signup.
  const api = read("../src/lib/i18n/messages/api.ts");
  for (const key of ["confirm.title", "confirm.body", "confirm.cta", "confirm.malformed", "confirm.expired"]) {
    const occurrences = api.split(`"${key}"`).length - 1;
    assert.equal(occurrences, 2, `${key} must appear once in en and once in tr (found ${occurrences})`);
  }
});

test("the confirm redirect is not indexable and is never cached", () => {
  assert.match(confirmRoute, /"Cache-Control", "no-store"/, "the redirect must not be cached");
  assert.match(confirmRoute, /noindex/, "must not be indexed");
});

test("no other route verifies an OTP on a GET", () => {
  // Guards against the pattern reappearing somewhere new.
  const apiDir = fileURLToPath(new URL("../src/app", import.meta.url));
  const walk = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) return walk(path);
      return entry.name === "route.ts" ? [path] : [];
    });

  const offenders = [];
  for (const path of walk(apiDir)) {
    const source = readFileSync(path, "utf8");
    if (!/verifyOtp\s*\(/.test(source)) continue;
    const getStart = source.indexOf("export async function GET");
    if (getStart < 0) continue;
    const rest = source.slice(getStart);
    const nextExport = rest.slice(1).search(/export (async )?function |export const /);
    const getBody = nextExport > 0 ? rest.slice(0, nextExport + 1) : rest;
    if (/verifyOtp\s*\(/.test(getBody)) offenders.push(path.replace(apiDir, "src/app"));
  }

  assert.deepEqual(offenders, [], "a GET handler must never redeem a one-time token");
});

test("a letterless SDK message is never shown to a person", async () => {
  // During the signup-trigger outage (migration 0022), the auth server
  // answered a bodyless 500 and supabase-js stringified it to "{}" - which the
  // error banner then displayed verbatim. The message a user sees must always
  // be a sentence: anything with no letters falls through to the fallback.
  const { getFriendlyErrorMessage } = await import("../src/lib/errors.ts");

  assert.equal(getFriendlyErrorMessage(new Error("{}"), "Fallback sentence."), "Fallback sentence.");
  assert.equal(getFriendlyErrorMessage(new Error("500"), "Fallback sentence."), "Fallback sentence.");
  assert.equal(getFriendlyErrorMessage(new Error(""), "Fallback sentence."), "Fallback sentence.");
  // A real sentence still passes through untouched...
  assert.equal(
    getFriendlyErrorMessage(new Error("Token has expired or is invalid"), "Fallback sentence."),
    "Token has expired or is invalid"
  );
  // ...including a Turkish one, where the letters are outside ASCII.
  assert.equal(
    getFriendlyErrorMessage(new Error("Kod geçerli değil"), "Fallback sentence."),
    "Kod geçerli değil"
  );
});
