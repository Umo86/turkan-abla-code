// r55 security S3: a reschedule racing a cancellation must not revive the
// cancelled (refunded) booking. Static checks on migration 0067 and the routes.
// (The SQL was also exercised on a throwaway local Postgres 16: cancelled ->
// booking_changed; a concurrent cancel committing while the move waits on the
// row lock -> booking_changed, booking stays cancelled.)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { apiMessages } from "../src/lib/i18n/messages/api.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const sql = read("supabase/migrations/0067_security_fixes.sql");
const code = sql.replace(/--[^\n]*/g, "");

test("S3: reschedule_booking keeps its signature and only moves a live booking", () => {
  const start = code.indexOf("create or replace function public.reschedule_booking(");
  assert.ok(start > 0);
  const fn = code.slice(start, code.indexOf("$$;", start));
  assert.match(fn, /p_booking_id uuid,\s*p_staff\s+text,\s*p_date\s+text,\s*p_start\s+bigint,\s*p_end\s+bigint,\s*p_status\s+text default 'booked'\s*\)\s*returns public\.bookings\s*language plpgsql\s*security definer\s*set search_path = public/);
  assert.match(fn, /select status into v_status from public\.bookings where id = p_booking_id for update;/);
  assert.match(fn, /v_status not in \('booked', 'confirmed'\)/);
  assert.match(fn, /where id = p_booking_id\s+and status in \('booked', 'confirmed'\)/);
  assert.equal((fn.match(/raise exception 'booking_changed: This booking has changed\. Refresh and try again\.'/g) || []).length, 2);
  // Everything else as in 0004.
  for (const part of [
    "raise exception 'Booking not found.'",
    "perform public.booking_day_lock(v_business, p_staff, p_date);",
    "public.booking_slot_conflicts(v_business, p_staff, p_date, p_start, p_end, p_booking_id)",
    "raise exception 'That time slot has just been taken. Please pick another.'",
    "on conflict (id) do update set",
  ]) assert.ok(fn.includes(part), part);
  assert.ok(fn.indexOf("for update") > fn.indexOf("booking_day_lock"), "day lock first, as before");
  assert.ok(fn.indexOf("v_row.id is null") < fn.indexOf("insert into public.booking_slots"), "no slot write when nothing moved");
});

test("S3: the migration is idempotent and leaves reschedule_booking server-only", () => {
  for (const m of code.matchAll(/\bcreate\s+(?!or\s+replace)(\w+)/gi)) assert.fail(`non-idempotent create: ${m[0]}`);
  assert.ok(!/\bdrop\s+(table|function)\b/i.test(code));
  assert.ok(!/\btruncate\b/i.test(code));
  assert.ok(!/\bgrant\b/i.test(code), "no grants");
  assert.match(code, /revoke all on function public\.reschedule_booking\(uuid, text, text, bigint, bigint, text\) from public;/);
  assert.match(code, /if exists \(select 1 from pg_roles where rolname = r\)/);
});

test("S3: both booking routes re-check the status they read and answer 409", () => {
  const route = read("src/app/api/bookings/route.ts");
  const calls = [...route.matchAll(/admin\.rpc\("reschedule_booking"/g)].map((m) => m.index);
  assert.equal(calls.length, 2);
  for (const at of calls) {
    const before = route.slice(at - 400, at);
    assert.match(before, /if \(!\(await bookingStatusStillIs\(admin, bookingId, String\(booking\.status\)\)\)\) \{\s*return NextResponse\.json\(\{ error: t\("bookings\.changed"\), code: "booking_changed" \}, \{ status: 409 \}\);/);
    const after = route.slice(at, at + 700);
    assert.match(after, /if \(isBookingChangedError\((rescheduleError|moveError)\)\) \{\s*return NextResponse\.json\(\{ error: t\("bookings\.changed"\), code: "booking_changed" \}, \{ status: 409 \}\);/);
  }
  assert.match(read("src/app/api/admin/bookings/route.ts"), /\/booking_changed\/\.test\(rescheduleError\.message\)[\s\S]{0,200}status: 409/);
});

test("S3: the 409 message exists in EN and TR", () => {
  assert.equal(apiMessages.en["bookings.changed"], "This booking has changed. Refresh and try again.");
  assert.ok(apiMessages.tr["bookings.changed"]);
  assert.notEqual(apiMessages.tr["bookings.changed"], apiMessages.en["bookings.changed"]);
});

test("S3 sibling: the status action compare-and-sets on the status it read (a confirm cannot undo a cancel)", () => {
  const route = read("src/app/api/bookings/route.ts");
  assert.match(route, /\.update\(\{ status, \.\.\.\(status === "cancelled"[^\n]*\n\s*\.eq\("id", bookingId\)\s*\.eq\("status", currentStatus\)\s*\.select\("id"\);/);
  assert.match(route, /if \(!Array\.isArray\(statusRows\) \|\| statusRows\.length === 0\) \{\s*return NextResponse\.json\(\{ error: t\("bookings\.changed"\), code: "booking_changed" \}, \{ status: 409 \}\);/);
});
