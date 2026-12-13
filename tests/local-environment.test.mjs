import test from "node:test";
import assert from "node:assert/strict";

// Mirrors isLocalContactVerificationBypassEnabled in src/lib/localEnvironment.ts
// (post-Firebase: the explicit env flag on a local dev run is the whole gate).
function enabled(env) {
  return env.NODE_ENV === "development" && env.VERCEL !== "1" && !env.VERCEL_ENV &&
    env.LOCAL_DISABLE_CONTACT_VERIFICATION === "true";
}

const local = {
  NODE_ENV: "development",
  LOCAL_DISABLE_CONTACT_VERIFICATION: "true",
};

test("contact verification bypass requires the explicit local opt-in", () => {
  assert.equal(enabled(local), true);
  assert.equal(enabled({ ...local, LOCAL_DISABLE_CONTACT_VERIFICATION: undefined }), false);
  assert.equal(enabled({ ...local, LOCAL_DISABLE_CONTACT_VERIFICATION: "false" }), false);
});

test("contact verification bypass is disabled in production", () => {
  assert.equal(enabled({ ...local, NODE_ENV: "production" }), false);
});

test("contact verification bypass is disabled on Vercel preview", () => {
  assert.equal(enabled({ ...local, VERCEL: "1", VERCEL_ENV: "preview" }), false);
  assert.equal(enabled({ ...local, VERCEL_ENV: "preview" }), false);
});
