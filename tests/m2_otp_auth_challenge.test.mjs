import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomInt } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// Helper for phone normalization matching send-otp & verify-otp routes
function normalizePhone(rawPhone) {
  if (!rawPhone || typeof rawPhone !== "string") return null;
  let clean = rawPhone.replace(/[\s\-()]/g, "");
  if (!clean.startsWith("+")) {
    clean = "+" + clean;
  }
  return clean;
}

function isValidPhone(phone) {
  if (!phone) return false;
  return /^\+[1-9]\d{6,14}$/.test(phone.replace(/[\s-()]/g, ""));
}

function hashString(val) {
  return createHash("sha256").update(val).digest("hex");
}

// Mock Firestore Db implementation for route logic stress testing
class MockFirestore {
  constructor() {
    this.collections = new Map();
  }

  collection(name) {
    if (!this.collections.has(name)) {
      this.collections.set(name, new Map());
    }
    const store = this.collections.get(name);

    return {
      doc: (id) => ({
        get: async () => {
          const data = store.get(id);
          return {
            exists: !!data,
            data: () => (data ? JSON.parse(JSON.stringify(data)) : undefined),
          };
        },
        set: async (data, options = {}) => {
          if (options.merge && store.has(id)) {
            const existing = store.get(id);
            store.set(id, { ...existing, ...data });
          } else {
            store.set(id, data);
          }
        },
        update: async (data) => {
          if (!store.has(id)) throw new Error("Doc does not exist");
          const existing = store.get(id);
          store.set(id, { ...existing, ...data });
        },
        delete: async () => {
          store.delete(id);
        },
      }),
    };
  }
}

// Simulated verify-otp handler matching src/app/api/auth/verify-otp/route.ts exact implementation
async function simulatedVerifyOtpHandler({ user, body, db }) {
  if (!user || !user.uid) {
    return { status: 401, body: { error: "Unauthorized" } };
  }

  const rawPhone = body?.phone;
  const rawCode = body?.code;

  if (!rawPhone || typeof rawPhone !== "string" || !rawCode || typeof rawCode !== "string") {
    return { status: 400, body: { error: "Invalid code" } };
  }

  const cleanPhone = normalizePhone(rawPhone);
  if (!isValidPhone(cleanPhone)) {
    return { status: 400, body: { error: "Invalid code" } };
  }

  const cleanCode = rawCode.trim();
  if (!cleanCode) {
    return { status: 400, body: { error: "Invalid code" } };
  }

  const phoneHash = hashString(cleanPhone);
  const inputCodeHash = hashString(cleanCode);

  const docRef = db.collection("phoneOtps").doc(phoneHash);
  const docSnap = await docRef.get();

  if (!docSnap.exists) {
    return { status: 400, body: { error: "Invalid code" } };
  }

  const docData = docSnap.data();
  if (!docData) {
    return { status: 400, body: { error: "Invalid code" } };
  }

  if (docData.uid && docData.uid !== user.uid) {
    return { status: 403, body: { error: "OTP requested by a different user" } };
  }

  const now = Date.now();
  const expiresAtMs = docData.expiresAtMs ?? 0;

  if (expiresAtMs < now) {
    await docRef.delete();
    return { status: 400, body: { error: "Code expired" } };
  }

  const attempts = typeof docData.attempts === "number" ? docData.attempts : 0;
  if (attempts >= 3) {
    await docRef.delete();
    return { status: 400, body: { error: "Invalid code" } };
  }

  if (inputCodeHash !== docData.code) {
    const newAttempts = attempts + 1;
    if (newAttempts >= 3) {
      await docRef.delete();
    } else {
      await docRef.update({ attempts: newAttempts });
    }
    return { status: 400, body: { error: "Invalid code" } };
  }

  // OTP matched successfully
  await docRef.delete();

  await db.collection("users").doc(user.uid).set(
    {
      phoneVerified: true,
      phoneNumber: cleanPhone,
      updatedAt: Date.now(),
    },
    { merge: true }
  );

  return { status: 200, body: { success: true } };
}

// ============================================================================
// TEST SUITE 1: OTP Generation (crypto random)
// ============================================================================

test("OTP Generation - Crypto RandomInt bounds and format check (10,000 samples)", () => {
  const SAMPLES = 10000;
  const generatedCodes = new Set();

  for (let i = 0; i < SAMPLES; i++) {
    const num = randomInt(100000, 1000000);
    const code = num.toString();

    // Must be 6 digits numeric
    assert.equal(code.length, 6, `Code ${code} is not 6 digits`);
    assert.ok(/^\d{6}$/.test(code), `Code ${code} contains non-digit chars`);
    assert.ok(num >= 100000 && num <= 999999, `Code ${num} out of bounds [100000, 999999]`);

    generatedCodes.add(code);
  }

  // High entropy check: out of 10,000 samples in a 900,000 space, unique set should be very large (>9,500)
  assert.ok(generatedCodes.size > 9500, `High collision rate detected: ${generatedCodes.size} / 10000`);
});

// ============================================================================
// TEST SUITE 2: SHA-256 Hash Matching & Phone Normalization
// ============================================================================

test("SHA-256 Hashing - Consistency and Phone Format Normalization", () => {
  const code = "582914";
  const expectedCodeHash = hashString(code);
  assert.equal(expectedCodeHash.length, 64, "SHA-256 hash must be 64 hex characters");

  // Format variations of same phone number should produce identical SHA-256 hashes
  const phoneVariants = [
    "+905551234567",
    "905551234567",
    "+90 555 123 45 67",
    "+90 (555) 123-4567",
    " 90-555-123-4567 ",
  ];

  const hashes = phoneVariants.map((p) => hashString(normalizePhone(p)));
  const firstHash = hashes[0];

  hashes.forEach((h, idx) => {
    assert.equal(h, firstHash, `Variant ${phoneVariants[idx]} produced mismatched hash ${h} vs ${firstHash}`);
  });

  // Different code produces different hash
  const wrongCodeHash = hashString("582915");
  assert.notEqual(expectedCodeHash, wrongCodeHash);
});

// ============================================================================
// TEST SUITE 3: UID Security & Ownership Checking
// ============================================================================

test("UID Checking - Valid user can verify, mismatched UID returns HTTP 403", async () => {
  const db = new MockFirestore();
  const phone = "+905551234567";
  const phoneHash = hashString(phone);
  const code = "123456";
  const codeHash = hashString(code);
  const ownerUid = "user_owner_123";
  const attackerUid = "user_attacker_999";

  // Store OTP document belonging to ownerUid
  await db.collection("phoneOtps").doc(phoneHash).set({
    code: codeHash,
    expiresAtMs: Date.now() + 600000,
    attempts: 0,
    uid: ownerUid,
  });

  // Attempt verification with attackerUid -> expected 403 Forbidden
  const attackResult = await simulatedVerifyOtpHandler({
    user: { uid: attackerUid },
    body: { phone, code },
    db,
  });

  assert.equal(attackResult.status, 403, "Mismatched UID must return 403 Forbidden");
  assert.equal(attackResult.body.error, "OTP requested by a different user");

  // Verify OTP document was NOT deleted or altered by unauthorized attempt
  const docAfterAttack = await db.collection("phoneOtps").doc(phoneHash).get();
  assert.ok(docAfterAttack.exists, "OTP doc should remain intact after failed 403 attempt");
  assert.equal(docAfterAttack.data().attempts, 0, "Attempts counter should not increment on 403");

  // Verification with legitimate ownerUid -> expected 200 OK
  const ownerResult = await simulatedVerifyOtpHandler({
    user: { uid: ownerUid },
    body: { phone, code },
    db,
  });

  assert.equal(ownerResult.status, 200, "Owner UID verification must succeed with 200 OK");
  assert.equal(ownerResult.body.success, true);

  // OTP document must be deleted after successful verification
  const docAfterSuccess = await db.collection("phoneOtps").doc(phoneHash).get();
  assert.equal(docAfterSuccess.exists, false, "OTP doc must be deleted on successful verification");

  // User profile document updated with verified phone
  const userDoc = await db.collection("users").doc(ownerUid).get();
  assert.equal(userDoc.exists, true);
  assert.equal(userDoc.data().phoneVerified, true);
  assert.equal(userDoc.data().phoneNumber, phone);
});

// ============================================================================
// TEST SUITE 4: Lockout Limits (Attempts Counter)
// ============================================================================

test("Lockout Limits - 3 Failed attempts result in document deletion and lockout", async () => {
  const db = new MockFirestore();
  const phone = "+905559998877";
  const phoneHash = hashString(phone);
  const correctCode = "654321";
  const wrongCode = "000000";
  const uid = "user_lockout_test";

  // Store active OTP
  await db.collection("phoneOtps").doc(phoneHash).set({
    code: hashString(correctCode),
    expiresAtMs: Date.now() + 600000,
    attempts: 0,
    uid,
  });

  // Attempt 1: Wrong code
  const res1 = await simulatedVerifyOtpHandler({
    user: { uid },
    body: { phone, code: wrongCode },
    db,
  });
  assert.equal(res1.status, 400);
  assert.equal(res1.body.error, "Invalid code");
  let doc1 = await db.collection("phoneOtps").doc(phoneHash).get();
  assert.ok(doc1.exists);
  assert.equal(doc1.data().attempts, 1, "Attempt 1 should increment attempts to 1");

  // Attempt 2: Wrong code
  const res2 = await simulatedVerifyOtpHandler({
    user: { uid },
    body: { phone, code: wrongCode },
    db,
  });
  assert.equal(res2.status, 400);
  assert.equal(res2.body.error, "Invalid code");
  let doc2 = await db.collection("phoneOtps").doc(phoneHash).get();
  assert.ok(doc2.exists);
  assert.equal(doc2.data().attempts, 2, "Attempt 2 should increment attempts to 2");

  // Attempt 3: Wrong code -> reaches 3, document must be deleted
  const res3 = await simulatedVerifyOtpHandler({
    user: { uid },
    body: { phone, code: wrongCode },
    db,
  });
  assert.equal(res3.status, 400);
  assert.equal(res3.body.error, "Invalid code");
  let doc3 = await db.collection("phoneOtps").doc(phoneHash).get();
  assert.equal(doc3.exists, false, "Document must be deleted upon reaching 3 attempts");

  // Attempt 4: Even with CORRECT code now, document is gone so verification fails
  const res4 = await simulatedVerifyOtpHandler({
    user: { uid },
    body: { phone, code: correctCode },
    db,
  });
  assert.equal(res4.status, 400);
  assert.equal(res4.body.error, "Invalid code");
});

test("Lockout Limits - Existing document with attempts >= 3 triggers immediate deletion", async () => {
  const db = new MockFirestore();
  const phone = "+905551112233";
  const phoneHash = hashString(phone);
  const code = "112233";
  const uid = "user_pre_locked";

  await db.collection("phoneOtps").doc(phoneHash).set({
    code: hashString(code),
    expiresAtMs: Date.now() + 600000,
    attempts: 3,
    uid,
  });

  const res = await simulatedVerifyOtpHandler({
    user: { uid },
    body: { phone, code },
    db,
  });

  assert.equal(res.status, 400);
  assert.equal(res.body.error, "Invalid code");

  const docAfter = await db.collection("phoneOtps").doc(phoneHash).get();
  assert.equal(docAfter.exists, false, "Pre-locked doc (attempts >= 3) should be deleted immediately on request");
});

// ============================================================================
// TEST SUITE 5: Expiry Logic
// ============================================================================

test("Expiry Logic - Expired OTP document is deleted and returns 400 Code expired", async () => {
  const db = new MockFirestore();
  const phone = "+905553334455";
  const phoneHash = hashString(phone);
  const code = "778899";
  const uid = "user_expired_test";

  // Expired 1 second ago
  await db.collection("phoneOtps").doc(phoneHash).set({
    code: hashString(code),
    expiresAtMs: Date.now() - 1000,
    attempts: 0,
    uid,
  });

  const res = await simulatedVerifyOtpHandler({
    user: { uid },
    body: { phone, code },
    db,
  });

  assert.equal(res.status, 400);
  assert.equal(res.body.error, "Code expired");

  const docAfter = await db.collection("phoneOtps").doc(phoneHash).get();
  assert.equal(docAfter.exists, false, "Expired OTP document must be deleted from database");
});

// ============================================================================
// TEST SUITE 6: Source Code Contract Inspection
// ============================================================================

// Phone OTP was first retired behind 410 stubs; with the passwordless email
// login those stubs are gone entirely. The invariant is their ABSENCE - a
// route coming back would mean SMS auth crept back in.
test("Codebase Inspection - the retired phone OTP routes stay deleted", () => {
  assert.ok(!fs.existsSync(path.join(process.cwd(), "src/app/api/auth/send-otp/route.ts")), "send-otp route must not exist");
  assert.ok(!fs.existsSync(path.join(process.cwd(), "src/app/api/auth/verify-otp/route.ts")), "verify-otp route must not exist");
});

test("Codebase Inspection - usePhoneVerification.ts is phone-field state only (no OTP sending)", () => {
  const hookContent = fs.readFileSync(
    path.join(process.cwd(), "src/hooks/usePhoneVerification.ts"),
    "utf8"
  );

  // Auth is email-code only: the hook keeps the country-code + number field
  // helpers for the signup forms, and must contain no OTP machinery at all.
  assert.ok(!hookContent.includes('RecaptchaVerifier'), "usePhoneVerification must NOT import RecaptchaVerifier");
  assert.ok(!hookContent.includes('sendPhoneOtpWithSupabase'), "usePhoneVerification must not send phone OTPs");
  assert.ok(!hookContent.includes('verifyPhoneOtpWithSupabase'), "usePhoneVerification must not verify phone OTPs");
  assert.ok(hookContent.includes('formattedPhone'), "usePhoneVerification must keep the E.164 formatting helper");
});
