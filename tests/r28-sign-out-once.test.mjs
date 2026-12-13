// r28 fix 12c: one sign-out sends sign-out-device once, awaited before navigating.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const read = (path) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), "utf8");

test("concurrent sign-outs share one run", () => {
  const auth = read("src/lib/supabaseAuth.ts");
  assert.match(auth, /if \(!signingOut\) signingOut = runSignOut\(\)\.finally\(\(\) => \{ signingOut = null; \}\);\s*return signingOut;/);
  assert.equal((auth.match(/"\/api\/account\/sign-out-device"/g) || []).length, 1, "one place sends it");
  // Final check r28 (live): the answer is read before the 3 s timer is
  // cleared, so the timeout cannot abort it and log the request twice.
  assert.match(auth, /await postAndRead\("\/api\/account\/sign-out-device"\);/);
  const helper = auth.slice(auth.indexOf("async function postAndRead"), auth.indexOf("export const requestLoginCode"));
  assert.match(helper, /await response\.text\(\);[\s\S]*finally \{\s*clearTimeout\(timer\);/);
  assert.doesNotMatch(auth, /signal: AbortSignal\.timeout/, "no unread body left to a timeout signal");
});

test("the wizard signs out once and awaits it before changing page", () => {
  const wizard = read("src/components/business-onboarding/BusinessStartWizard.tsx");
  const fn = wizard.slice(wizard.indexOf("const signOut = async () => {"), wizard.indexOf('router.push("/business/login");', wizard.indexOf("const signOut = async () => {")));
  assert.match(fn, /await signOutWithSupabase\(\)\.catch\(\(\) => undefined\);/);
  assert.doesNotMatch(fn, /logoutUser\(/);
});

test("every dashboard awaits the sign-out before navigating", () => {
  assert.match(read("src/app/dashboard/page.tsx"), /const handleLogout = async \(\) => \{\s*await signOutWithSupabase\(\);\s*router\.push/);
  assert.match(read("src/app/staff/dashboard/page.tsx"), /await signOutWithSupabase\(\);\s*window\.location\.href = "\/staff\/login";/);
  assert.match(read("src/components/Navbar.tsx"), /await signOutWithSupabase\(\);\s*window\.location\.href = "\/";/);
});
