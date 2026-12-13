import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { apiMessages } from "../src/lib/i18n/messages/api.ts";

// Regression guards for the staff lifecycle. These assert on CODE, not
// comments (a previous guard here matched a JSDoc string and tested nothing).
//
// User-facing refusals now live in src/lib/i18n/messages/api.ts, so a guard on
// one is two assertions: the route reaches for the right KEY, and that key
// still carries the right English sentence. Grepping the route for the
// sentence itself would only prove the copy had not been translated yet.

const acceptRoute = await readFile(new URL("../src/app/api/account/accept-staff-invite/route.ts", import.meta.url), "utf8");
const staffManager = await readFile(new URL("../src/components/StaffManager.tsx", import.meta.url), "utf8");
const staffDashboard = await readFile(new URL("../src/app/staff/dashboard/page.tsx", import.meta.url), "utf8");
const inviteRoute = await readFile(new URL("../src/app/api/invite-staff/route.ts", import.meta.url), "utf8");
const servicesRoute = await readFile(new URL("../src/app/api/services/route.ts", import.meta.url), "utf8");

test("invite acceptance is bound to the invited email address", () => {
  // The strict-binding check: signup email must equal the invited email.
  assert.match(acceptRoute, /inviteRow\.email\)\.toLowerCase\(\)\s*!==\s*\(user\.email\s*\|\|\s*""\)\.toLowerCase\(\)|String\(inviteRow\.email \?\? ""\)\.toLowerCase\(\)/);
  assert.match(acceptRoute, /t\("invite\.otherEmail"\)/);
  assert.match(apiMessages.en["invite.otherEmail"], /belongs to another email/i);
});

test("cancelling a pending invite sends the invite id, not a phantom staff id", () => {
  assert.match(staffManager, /isPendingInvite\s*\?\s*\{\s*inviteId:/);
});

test("resend uses the same invite id through /api/invite-staff", () => {
  assert.match(staffManager, /resendInviteId:\s*inviteId/);
  assert.match(inviteRoute, /body\.resendInviteId/);
  assert.match(inviteRoute, /t\("invite\.onlyPendingResend"\)/);
  assert.match(apiMessages.en["invite.onlyPendingResend"], /Only pending invitations can be resent/);
});

test("invite emails carry the business name from public.businesses", () => {
  assert.match(inviteRoute, /from\('businesses'\)\.select\('business_name'\)/);
  // The always-undefined profile field must not be the primary source.
  assert.doesNotMatch(inviteRoute, /businessName = sanitizeText\(\(user\.profile\.businessName/);
});

test("staff dashboard saves through the service-role route, not client-side profiles.update", () => {
  assert.match(staffDashboard, /fetch\("\/api\/staff\/self"/);
  assert.doesNotMatch(staffDashboard, /from\("profiles"\)\.update/);
});

test("staff may only manage catalogue services that are theirs alone", () => {
  assert.match(servicesRoute, /owners\.length === 1 && owners\[0\] === user\.uid/);
  // Whatever a staff request claims, the row is pinned to them.
  assert.match(servicesRoute, /if \(isStaff\) row\.staff_ids = \[user\.uid\];/);
  assert.match(servicesRoute, /if \(isStaff\) merged\.staff_ids = \[user\.uid\];/);
});
