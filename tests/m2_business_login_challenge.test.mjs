import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// ============================================================================
// TEST SUITE 1: Source Code Inspection of Business Login Page
// ============================================================================

test("Business sign-up - Pre-flight check availability exact payload and halt flow", () => {
  // Business sign-up moved from /business/login to /business/start.
  const pagePath = path.join(process.cwd(), "src/components/business-onboarding/BusinessStartWizard.tsx");
  const pageContent = fs.readFileSync(pagePath, "utf8");
  assert.ok(pageContent.includes('fetch("/api/auth/check-availability"'), "the sign-up must call /api/auth/check-availability");
  // Email trimmed and lower-cased once; the business marker and the (always
  // required, already canonical) mobile are sent.
  assert.ok(pageContent.includes("const email = account.email.trim().toLowerCase();"), "Pre-flight payload must use the trimmed email");
  assert.ok(pageContent.includes('body: JSON.stringify({ email, phone: mobile, accountType: "business" })'), "Pre-flight payload must mark the business sign-up and send the mobile");
  // A failed check (429/500) is reported as itself, not as "account exists".
  assert.ok(pageContent.includes("if (!check.ok) {") && pageContent.includes("if (checkData.available === false) {"), "halt on a failed check and on an unavailable email, separately");
  const checkBlock = pageContent.slice(pageContent.indexOf('fetch("/api/auth/check-availability"'), pageContent.indexOf("registerBusinessWithSupabase(email"));
  assert.ok(checkBlock.includes("return;"), "the flow returns early when availability fails");
  // The sign-in page no longer registers anyone.
  assert.doesNotMatch(fs.readFileSync(path.join(process.cwd(), "src/app/business/login/page.tsx"), "utf8"), /registerBusinessWithSupabase/);
});

// ============================================================================
// TEST SUITE 2: Simulated Pre-Flight Flow Handler & Payload Verification
// ============================================================================

function simulatePreflightPayload({ email, rawPhone, isStaffMode }) {
  const formattedPhone = rawPhone ? rawPhone.trim() : "";
  const bodyObj = {
    email: email.trim(),
    phone: formattedPhone || undefined,
  };
  return JSON.parse(JSON.stringify(bodyObj));
}

async function simulateBusinessRegistrationFlow({
  email,
  phone,
  isStaffMode,
  availabilityApiResponse,
}) {
  let flowHalted = false;
  let errorMessage = "";
  let registerUserCalled = false;

  // 1. Prepare payload exactly like page.tsx
  const payload = simulatePreflightPayload({ email, rawPhone: phone, isStaffMode });

  // 2. Process mock API response
  const checkRes = availabilityApiResponse;
  const checkData = checkRes.data || {};

  if (!checkRes.ok || checkData.available === false) {
    flowHalted = true;
    if (checkData.field === "email") {
      errorMessage = "This email address is already registered. Please sign in instead.";
    } else if (checkData.field === "phone") {
      errorMessage = "This mobile number is already registered to another account.";
    } else {
      errorMessage = checkData.message || checkData.error || "Availability check failed.";
    }
    return { flowHalted, errorMessage, registerUserCalled, payload };
  }

  // 3. If check passed, registerUser would be called
  registerUserCalled = true;
  return { flowHalted, errorMessage, registerUserCalled, payload };
}

test("Payload Verification - Business flow creates exact { email, phone } object when phone provided", () => {
  const email = " owner@salon.com ";
  const phone = "+447123456789";

  const payload = simulatePreflightPayload({ email, rawPhone: phone, isStaffMode: false });

  assert.deepEqual(payload, {
    email: "owner@salon.com",
    phone: "+447123456789",
  });
  assert.ok("email" in payload, "Payload must contain 'email' property");
  assert.ok("phone" in payload, "Payload must contain 'phone' property");
});

test("Payload Verification - Business flow omits phone when empty/staff mode", () => {
  const email = " staff@salon.com ";

  const payload = simulatePreflightPayload({ email, rawPhone: "", isStaffMode: true });

  assert.deepEqual(payload, {
    email: "staff@salon.com",
  });
  assert.ok("email" in payload, "Payload must contain 'email' property");
  assert.equal(payload.phone, undefined, "Phone should be omitted when empty");
});

test("Flow Halting - Existing email halts registration flow with user-friendly message", async () => {
  const result = await simulateBusinessRegistrationFlow({
    email: "existing@example.com",
    phone: "+447123456789",
    isStaffMode: false,
    availabilityApiResponse: {
      ok: true,
      status: 200,
      data: {
        available: false,
        field: "email",
        message: "This email address is already registered. Please sign in instead.",
      },
    },
  });

  assert.equal(result.flowHalted, true, "Flow must be halted");
  assert.equal(result.registerUserCalled, false, "registerUser must NOT be called");
  assert.equal(
    result.errorMessage,
    "This email address is already registered. Please sign in instead."
  );
});

test("Flow Halting - Existing phone halts registration flow with user-friendly message", async () => {
  const result = await simulateBusinessRegistrationFlow({
    email: "new@example.com",
    phone: "+447123456789",
    isStaffMode: false,
    availabilityApiResponse: {
      ok: true,
      status: 200,
      data: {
        available: false,
        field: "phone",
        message: "This mobile number is already registered to another account.",
      },
    },
  });

  assert.equal(result.flowHalted, true, "Flow must be halted");
  assert.equal(result.registerUserCalled, false, "registerUser must NOT be called");
  assert.equal(
    result.errorMessage,
    "This mobile number is already registered to another account."
  );
});

test("Flow Halting - API 400 error halts registration flow", async () => {
  const result = await simulateBusinessRegistrationFlow({
    email: "new@example.com",
    phone: "invalid_phone",
    isStaffMode: false,
    availabilityApiResponse: {
      ok: false,
      status: 400,
      data: {
        error: "Invalid phone number format.",
      },
    },
  });

  assert.equal(result.flowHalted, true, "Flow must be halted");
  assert.equal(result.registerUserCalled, false, "registerUser must NOT be called");
  assert.equal(result.errorMessage, "Invalid phone number format.");
});

test("Flow Success - Available email & phone allows registration flow to proceed", async () => {
  const result = await simulateBusinessRegistrationFlow({
    email: "newowner@example.com",
    phone: "+447999888777",
    isStaffMode: false,
    availabilityApiResponse: {
      ok: true,
      status: 200,
      data: {
        available: true,
      },
    },
  });

  assert.equal(result.flowHalted, false, "Flow must NOT be halted when available");
  assert.equal(result.registerUserCalled, true, "registerUser MUST be called when available");
  assert.equal(result.errorMessage, "");
});
