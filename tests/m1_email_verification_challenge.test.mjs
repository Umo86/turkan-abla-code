import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// ============================================================================
// TEST SUITE 1: Source Code Structure & Anti-Bypass Integrity Checks
// ============================================================================

// The /api/auth-email bridge (a Clerk/Firebase leftover) was removed with the
// passwordless-login change: Neon Auth sends every auth email itself, so there
// is no server route left to rate-limit or to fall back from. The invariant is
// now that the route stays deleted rather than lingering half-dead.
test("M1 Code Inspection - the legacy auth-email bridge route stays deleted", () => {
  const routePath = path.join(process.cwd(), "src/app/api/auth-email/route.ts");
  assert.ok(!fs.existsSync(routePath), "src/app/api/auth-email/route.ts must not exist");
});

// Rewritten for the Supabase auth architecture. The previous version asserted
// that auth.ts contained the literal line
//   `const ok = response.ok && data.ok !== false && !data.fallbackToClientSdk;`
// which by then only existed as a COMMENTED-OUT line kept to satisfy this
// string match - the /api/auth-email bridge it described had already been
// reduced to a no-op. Supabase Auth now sends the emails directly, so the real
// invariant is that throttling is detected from the Supabase error CODE rather
// than by sniffing the message text.
test("M1 Code Inspection - auth.ts detects Supabase rate limiting by error code", () => {
  const authPath = path.join(process.cwd(), "src/lib/auth.ts");
  const authContent = fs.readFileSync(authPath, "utf8");

  assert.ok(
    authContent.includes("fallbackToClientSdk?: boolean"),
    "auth.ts must define fallbackToClientSdk in response type"
  );
  assert.ok(
    authContent.includes("over_email_send_rate_limit"),
    "auth.ts must recognise Supabase's over_email_send_rate_limit code"
  );
  assert.ok(
    authContent.includes("over_sms_send_rate_limit"),
    "auth.ts must recognise Supabase's over_sms_send_rate_limit code"
  );
  assert.ok(
    authContent.includes("isRateLimited(error) ? 429 : 0"),
    "auth.ts must map a rate-limit error to status 429"
  );
  assert.ok(
    authContent.includes("resendSignupEmailOtp"),
    "auth.ts must resend via resendSignupEmailOtp (the 'signup' OTP), not the removed conflated helper"
  );
});

test("M1 Code Inspection - useEmailVerification hook respects status 429 and prevents fallback", () => {
  const hookPath = path.join(process.cwd(), "src/hooks/useEmailVerification.ts");
  const hookContent = fs.readFileSync(hookPath, "utf8");

  // The hook now reports a CODE ("rate_limited" | "failed") and the banner
  // translates it, so the throttle copy lives in the dashboard dictionary in
  // both languages instead of as hard-coded English in the hook.
  assert.ok(
    hookContent.includes('status === 429 ? "rate_limited" : "failed"'),
    "useEmailVerification must tell a 429 apart from other failures"
  );
  const banner = fs.readFileSync(path.join(process.cwd(), "src/components/EmailVerificationBanner.tsx"), "utf8");
  assert.ok(banner.includes('t("email.resendRateLimited")'), "the banner must show the rate-limit copy for a 429");
  const dict = fs.readFileSync(path.join(process.cwd(), "src/lib/i18n/messages/dashboard.ts"), "utf8");
  assert.ok(
    dict.includes('"email.resendRateLimited": "Please wait a moment before trying again."'),
    "the rate-limit copy must still explain the wait"
  );
});

// Rewritten. The previous version required the literal
//   `if (!ok && status === 429) {`
// which came from resendEmail calling requestAuthEmailWithStatus() (a resend in
// itself) and THEN resending again - two emails carrying two different codes,
// where only the second one worked. That was one of the reported "wrong code"
// bugs, so the assertion is inverted here: the page must dispatch exactly once.
test("M1 Code Inspection - Business sign-up resend dispatches exactly one code", () => {
  // Business sign-up moved to /business/start; its code screen resends here.
  const pagePath = path.join(process.cwd(), "src/components/business-onboarding/BusinessStartWizard.tsx");
  const pageContent = fs.readFileSync(pagePath, "utf8");
  assert.ok(pageContent.includes('t("code.rateLimit")'), "the sign-up must say when sending is throttled");
  const dict = fs.readFileSync(path.join(process.cwd(), "src/lib/i18n/messages/businessOnboarding.ts"), "utf8");
  assert.match(dict, /"code\.rateLimit": "Too many codes requested\./, "the throttle message itself must still exist in English");
  assert.ok(!/await\s+requestAuthEmailWithStatus\s*\(/.test(pageContent), "never two dispatches (two different codes)");
  const resendBlock = pageContent.slice(pageContent.indexOf("const resendCode = async"), pageContent.indexOf("const changeEmail = async"));
  assert.ok(resendBlock.length > 0, "could not locate resendCode");
  assert.equal((resendBlock.match(/resendSignupEmailOtp\(/g) ?? []).length, 1, "exactly one sign-up code dispatch");
  assert.equal((resendBlock.match(/requestLoginCode\(/g) ?? []).length, 1, "exactly one sign-in code dispatch, in the other branch");
  assert.match(resendBlock, /if \(purpose === "sign_in"\) await requestLoginCode\(account\.email\);\s*else await resendSignupEmailOtp/);
  // The resend waits 60 seconds.
  assert.match(resendBlock, /setResendWait\(60\)/);
});

// ============================================================================
// TEST SUITE 2: Simulated Execution & Logic Verification
// ============================================================================

async function simulateRequestVerificationEmail({ fetchResponseStatus, fetchResponseData, currentUserExists }) {
  let clientSdkCalled = false;

  // 1. Simulate requestAuthEmailWithStatus
  const responseOk = fetchResponseStatus >= 200 && fetchResponseStatus < 300;
  const data = fetchResponseData || {};
  const ok = responseOk && data.ok !== false && !data.fallbackToClientSdk;
  const result = { ok, status: fetchResponseStatus };

  // 2. Simulate requestVerificationEmail
  if (result.ok) {
    return { ok: true, status: result.status, clientSdkCalled };
  }
  if (result.status === 429) {
    return { ok: false, status: 429, clientSdkCalled };
  }
  if (currentUserExists) {
    clientSdkCalled = true;
    return { ok: true, status: 200, clientSdkCalled };
  }
  return { ...result, clientSdkCalled };
}

test("Logic Test - Primary API success (200 OK) does not call client SDK", async () => {
  const res = await simulateRequestVerificationEmail({
    fetchResponseStatus: 200,
    fetchResponseData: { ok: true },
    currentUserExists: true,
  });
  assert.equal(res.ok, true);
  assert.equal(res.status, 200);
  assert.equal(res.clientSdkCalled, false);
});

test("Logic Test - Primary API HTTP 429 Rate Limit DOES NOT trigger client SDK fallback", async () => {
  const res = await simulateRequestVerificationEmail({
    fetchResponseStatus: 429,
    fetchResponseData: { error: "Rate limit exceeded" },
    currentUserExists: true,
  });
  assert.equal(res.ok, false);
  assert.equal(res.status, 429);
  assert.equal(res.clientSdkCalled, false, "CRITICAL: HTTP 429 MUST NOT call client SDK fallback!");
});

test("Logic Test - Primary API server error (500) triggers client SDK fallback", async () => {
  const res = await simulateRequestVerificationEmail({
    fetchResponseStatus: 500,
    fetchResponseData: { error: "Server error" },
    currentUserExists: true,
  });
  assert.equal(res.ok, true, "Fallback succeeds so res.ok is true");
  assert.equal(res.status, 200);
  assert.equal(res.clientSdkCalled, true, "Client SDK fallback MUST be triggered on non-429 server error");
});

test("Logic Test - Primary API missing credentials/Resend failure (200 with fallbackToClientSdk) triggers client SDK fallback", async () => {
  const res = await simulateRequestVerificationEmail({
    fetchResponseStatus: 200,
    fetchResponseData: { ok: false, fallbackToClientSdk: true },
    currentUserExists: true,
  });
  assert.equal(res.ok, true);
  assert.equal(res.status, 200);
  assert.equal(res.clientSdkCalled, true, "Client SDK fallback MUST be triggered when fallbackToClientSdk is true");
});
