// r55 security S5: the referral bonus is claimed atomically (conditional
// update) before any points are paid, like the loyalty claim on the booking.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("S5: claim first, pay only when this request won the claim", () => {
  // r56 R8: the block moved to src/lib/referralBonus.ts (the route calls it).
  const route = read("src/app/api/bookings/route.ts");
  assert.match(route, /await awardReferralBonusOnCompletion\(admin, booking\);/);
  const block = read("src/lib/referralBonus.ts");
  const claim = block.indexOf('.eq("extra->>referralRewardClaimed", "false")');
  assert.ok(claim > 0, "conditional claim on the flag");
  assert.ok(block.indexOf("referralRewardClaimed: true", claim - 300) < claim, "the claim sets the flag");
  const pay = block.indexOf('admin.rpc("award_loyalty_points"');
  assert.ok(pay > claim, "points are paid only after the claim");
  assert.match(block, /if \(!Array\.isArray\(claim\) \|\| claim\.length === 0\) return "lost_claim";/);
  // The flag is no longer written alongside the awards (the old race).
  assert.ok(!/Promise\.all\(\[[^\]]*from\("profiles"\)\.update/s.test(block));
  // A failed award releases the claim only when nothing was paid.
  assert.match(block, /results\.every\(\(result\) => result\.error\)/);
});
