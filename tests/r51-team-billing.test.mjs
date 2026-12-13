// Audit 2026-12-06: L2 (staff seats), L10 (staff reminders), L12 (two trials).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("L2: the seat is counted and taken under one lock, and a refused invite is removed", () => {
  const src = read("src/app/api/invite-staff/route.ts");
  assert.match(src, /admin\.rpc\('reserve_staff_seat'/);
  assert.match(src, /seatTaken !== true\) \{\s*await admin\.from\('staff_invites'\)\.delete\(\)\.eq\('id', inviteId\)/);
  assert.match(src, /seatRpcError\.code !== 'PGRST202'/);
});

test("L10: staff remind only their own bookings", () => {
  const src = read("src/app/api/send-reminder/route.ts");
  const own = src.indexOf("user.role === 'staff' && String(booking.staff_id || '') !== user.uid");
  assert.ok(own > 0 && own < src.indexOf("consumeSmsAllowanceOrCredit("), "before any credit is spent");
});

test("L12: one live plan subscription per business, the oldest wins", () => {
  const src = read("src/lib/subscriptionsServer.ts");
  const sync = src.slice(src.indexOf("export async function syncSubscriptionFromStripe"));
  assert.match(sync.slice(0, 900), /if \(await cancelIfDuplicatePlanSubscription\(subscription\)\) return;/);
  assert.match(src, /const older = other\.created < subscription\.created/);
  assert.match(src, /await syncSubscriptionFromStripe\(keeper\)/, "the row follows the subscription that stays");
  assert.match(src, /await expireOtherOpenPlanSessions\(stripe, customerId, businessId, plan, interval\);/);
});
