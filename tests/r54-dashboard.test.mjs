// r54 dashboard fixes.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("E3: Go live switches the shared listingLive state at once", () => {
  const ctx = read("src/context/BusinessContext.tsx");
  assert.match(ctx, /setListingLive: \(live: boolean\) => void;/);
  assert.match(ctx, /\n      setListingLive,\n/);
  const card = read("src/components/business-onboarding/SetupChecklist.tsx");
  const goLive = card.slice(card.indexOf("const goLive = async"), card.indexOf("const hoursCopy"));
  assert.ok(goLive.indexOf("setListingLive(true)") > goLive.indexOf("if (!response.ok)"), "only after a successful go-live");
  assert.match(read("src/components/DashboardOverview.tsx"), /listingLive \? t\("today\.empty"\) : t\("today\.emptyNotLive"\)/);
});

test("E11: the calendar grid stretches to every booking in the week on screen", async () => {
  const { calendarGridRange } = await import("../src/lib/availability.ts");
  const week = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((day) => ({ day, open: "09:00", close: "17:00", closed: false }));
  assert.deepEqual(calendarGridRange(week), { minHour: 9, maxHour: 17 });
  assert.deepEqual(calendarGridRange(week, [{ time: "01:00", durationMins: 60 }, { time: "02:30", durationMins: 60 }]), { minHour: 1, maxHour: 17 });
  assert.deepEqual(calendarGridRange(week, [{ time: "21:30", durationMins: 90 }]), { minHour: 9, maxHour: 23 });
  assert.deepEqual(calendarGridRange(week, [{ time: "23:30", durationMins: 120 }]), { minHour: 9, maxHour: 24 });
  assert.deepEqual(calendarGridRange(week, [{ time: "nonsense" }]), { minHour: 9, maxHour: 17 });
  const cal = read("src/components/BookingCalendar.tsx");
  assert.match(cal, /calendarGridRange\(\s*activeHoursConfig,\s*visibleBookings\.filter/);
});

test("E20: a team member's calendar uses the salon's (and their own) hours, not a made-up week", async () => {
  const { staffCalendarHours } = await import("../src/lib/availability.ts");
  const salon = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((day) => ({ day, open: "08:00", close: "20:00", closed: false }));
  const business = staffCalendarHours(salon, [], "business");
  assert.equal(business.length, 7);
  assert.deepEqual(business.find((d) => d.day === "Sunday"), { day: "Sunday", open: "08:00", close: "20:00", closed: false });
  const own = salon.map((d) => ({ day: d.day, open: "10:00", close: "22:00", isWorking: d.day !== "Monday" }));
  const custom = staffCalendarHours(salon, own, "custom");
  assert.equal(custom.find((d) => d.day === "Monday").closed, true);
  assert.deepEqual(custom.find((d) => d.day === "Tuesday"), { day: "Tuesday", open: "10:00", close: "20:00", closed: false });
  // Own hours are ignored on "Same as business hours".
  assert.equal(staffCalendarHours(salon, own, "business").find((d) => d.day === "Monday").closed, false);
  assert.equal(staffCalendarHours(null, [], "business"), null);
  const page = read("src/app/staff/dashboard/page.tsx");
  assert.doesNotMatch(page, /day: "Saturday", open: "10:00", close: "15:00"/);
  assert.match(page, /fetch\("\/api\/staff\/self"/);
  assert.match(page, /staffCalendarHours\(salonHours/);
  assert.doesNotMatch(read("src/components/BookingCalendar.tsx"), /day: "Sunday", open: "00:00", close: "00:00", closed: true/);
  const route = read("src/app/api/staff/self/route.ts");
  assert.match(route, /export async function GET/);
  assert.match(route, /requireServerRole\(request, \["staff"\]\)/);
  assert.match(route, /\.select\("hours, matching_profile"\)/, "load hours and the country for local time");
});

test("E16: online shop row actions are at least 44px tall", () => {
  const src = read("src/components/StoreManager.tsx");
  for (const label of ['t("action.delete")', 't("store.gift.history")', 't("store.gift.suspend")']) {
    const at = src.indexOf(`>{${label}}</button>`);
    assert.ok(at > 0, label);
    const open = src.lastIndexOf("<button", at);
    assert.match(src.slice(open, at), /min-h-\[44px\]/, label);
  }
  // Every close (X) button in the shop dialogs is 44 x 44.
  assert.ok((src.match(/inline-flex h-11 w-11 items-center justify-center/g) || []).length >= 4);
});
