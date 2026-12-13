// r57 (finding E10): a business replies to its reviews. Validation, ownership,
// the migration's RLS/constraint text, the public shape and the route wiring.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  REVIEW_REPLY_MAX,
  canReplyToReview,
  isMissingReplySchema,
  isReviewId,
  normaliseReplyText,
  publicReply,
  replyLength,
  validateReplyText,
} from "../src/lib/reviewReplies.ts";
import { publicReviewRow } from "../src/lib/reviewerName.ts";
import { unverifiedAccess } from "../src/lib/verifyLater.ts";
import { apiMessages } from "../src/lib/i18n/messages/api.ts";
import { dashboardMessages } from "../src/lib/i18n/messages/dashboard.ts";
import { bookingMessages } from "../src/lib/i18n/messages/booking.ts";
import { customerMessages } from "../src/lib/i18n/messages/customer.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const BIZ = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

// ---- validation -------------------------------------------------------------

test("a reply is trimmed plain text of 1-1000 characters", () => {
  assert.deepEqual(validateReplyText("  Thank you, Ayşe!  "), { ok: true, text: "Thank you, Ayşe!" });
  assert.deepEqual(validateReplyText(""), { ok: false, reason: "empty" });
  assert.deepEqual(validateReplyText("   \n\t "), { ok: false, reason: "empty" });
  assert.deepEqual(validateReplyText(null), { ok: false, reason: "invalid" });
  assert.deepEqual(validateReplyText(42), { ok: false, reason: "invalid" });
  assert.deepEqual(validateReplyText({ text: "x" }), { ok: false, reason: "invalid" });
  assert.equal(REVIEW_REPLY_MAX, 1000);
  assert.equal(validateReplyText("a".repeat(1000)).ok, true);
  assert.deepEqual(validateReplyText("a".repeat(1001)), { ok: false, reason: "tooLong" });
  // Counted in characters (as char_length in the DB), not UTF-16 units.
  assert.equal(replyLength("😀"), 1);
  assert.equal(validateReplyText("😀".repeat(1000)).ok, true);
  assert.equal(validateReplyText("ş".repeat(1000)).ok, true);
});

test("web code is refused; other angle brackets are kept as typed (shown as text)", () => {
  for (const bad of ["<script>alert(1)</script>", "<iframe src=x>", "see javascript:alert(1)", '<img src=x onerror="x">']) {
    assert.deepEqual(validateReplyText(bad), { ok: false, reason: "unsafe" }, bad);
  }
  assert.deepEqual(validateReplyText("Prices < £20 & > £10"), { ok: true, text: "Prices < £20 & > £10" });
});

test("control characters are dropped, line ends normalised, blank runs squeezed", () => {
  assert.equal(normaliseReplyText("a\r\nb\rc"), "a\nb\nc");
  assert.equal(normaliseReplyText("a\u0000b\u0007c\u007f"), "abc");
  assert.equal(normaliseReplyText("a\n\n\n\n\nb"), "a\n\nb");
  assert.equal(normaliseReplyText("a\tb"), "a\tb");
});

test("review ids must be uuids", () => {
  assert.equal(isReviewId(BIZ), true);
  for (const bad of ["", "abc", `${BIZ}' or 1=1`, null, 5]) assert.equal(isReviewId(bad), false, String(bad));
});

// ---- ownership --------------------------------------------------------------

test("only the owner of the reviewed business may reply", () => {
  const review = { businessId: BIZ };
  assert.equal(canReplyToReview({ role: "business", uid: BIZ }, review), true);
  assert.equal(canReplyToReview({ role: "business", uid: OTHER }, review), false, "another business");
  assert.equal(canReplyToReview({ role: "staff", uid: BIZ }, review), false, "staff, even with the same id");
  assert.equal(canReplyToReview({ role: "customer", uid: BIZ }, review), false);
  assert.equal(canReplyToReview({ role: "admin", uid: BIZ }, review), false);
  assert.equal(canReplyToReview({ role: "business", uid: "" }, { businessId: "" }), false);
  assert.equal(canReplyToReview({ role: "business", uid: BIZ }, null), false, "missing review");
});

test("the route checks role, ownership, rate limit, validation and writes only its own row", () => {
  const route = read("src/app/api/business/reviews/route.ts");
  for (const method of ["GET", "PUT", "DELETE"]) assert.match(route, new RegExp(`export async function ${method}\\b`));
  assert.match(route, /if \(user\.role !== "business"\) throw new OwnerOnlyError/);
  assert.match(route, /reviews\.replyOwnerOnly/);
  assert.match(route, /enforceDurableRateLimit\(`review-reply:\$\{user\.uid\}`/);
  assert.match(route, /enforceDurableRateLimit\(`business-reviews-read:\$\{user\.uid\}`/);
  assert.match(route, /validateReplyText\(body\.text\)/);
  assert.match(route, /isReviewId\(body\.reviewId\)/);
  assert.match(route, /canReplyToReview\(/);
  // The update is scoped to the caller's business as well as the review id.
  assert.match(route, /\.eq\("id", review\.id\)\s*\.eq\("business_id", user\.uid\)/);
  // Another business's review and a missing one are the same 404.
  assert.match(route, /reviews\.replyNotFound"\) \}, 404/);
  // Before 0068: reads hide replies, writes answer 503 with a plain message.
  assert.match(route, /repliesEnabled = false/);
  assert.match(route, /reviews\.replyUnavailable"\) \}, 503/);
  // The list carries no account ids and shortens the reviewer's name.
  assert.doesNotMatch(route, /customer_id/);
  assert.match(route, /publicReviewerName\(row\.customer_name\)/);
  assert.doesNotMatch(route, /dangerouslySetInnerHTML/);
});

test("verify later: the reply routes are classified (blocked for unverified accounts)", () => {
  for (const method of ["GET", "PUT", "DELETE"]) {
    assert.equal(unverifiedAccess(method, "/api/business/reviews").access, "block", method);
  }
});

// ---- schema missing / public shape ------------------------------------------

test("'migration not applied' is recognised; other errors are not", () => {
  assert.equal(isMissingReplySchema({ code: "42703", message: 'column reviews_public.reply_text does not exist' }), true);
  assert.equal(isMissingReplySchema({ code: "PGRST204", message: "Could not find the 'reply_at' column of 'reviews' in the schema cache" }), true);
  assert.equal(isMissingReplySchema({ message: 'column "reply_by" of relation "reviews" does not exist' }), true);
  assert.equal(isMissingReplySchema({ code: "42703", message: 'column "rating" does not exist' }), false);
  assert.equal(isMissingReplySchema({ code: "23514", message: "violates check constraint reviews_reply_text_length_check" }), false);
  assert.equal(isMissingReplySchema(null), false);
  assert.equal(isMissingReplySchema(new Error("timeout")), false);
});

test("the public row carries the reply text and time, never who wrote it", () => {
  const row = publicReviewRow({ id: "r", business_id: "b", customer_name: "Çağla Öztürk", rating: 5, comment: "Lovely", created_at: 1, reply_text: " Thank you! ", reply_at: 99, reply_by: BIZ, customer_id: OTHER });
  assert.deepEqual(row.reply, { text: "Thank you!", at: 99 });
  assert.equal(JSON.stringify(row).includes(BIZ), false);
  assert.equal(JSON.stringify(row).includes(OTHER), false);
  assert.equal(publicReviewRow({ id: "r" }).reply, null, "before 0068 there are no reply columns");
  assert.equal(publicReply({ reply_text: "", reply_at: 5 }), null);
  assert.equal(publicReply({ reply_text: "x", reply_at: null }), null);
});

test("the public GET reads replies with a fallback, and the page labels the reply", () => {
  const route = read("src/app/api/reviews/route.ts");
  const get = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
  assert.match(get, /reply_text, reply_at/);
  assert.match(get, /isMissingReplySchema\(error\)\) \(\{ data, error \} = await readReviews\(PUBLIC_REVIEW_COLUMNS\)\)/);
  assert.doesNotMatch(get, /reply_by/);
  const section = read("src/components/ReviewsSection.tsx");
  assert.match(section, /t\("reviews\.replyFrom", \{ name: replyName \}\)/);
  assert.match(section, /\{r\.reply\.text\}/);
  assert.doesNotMatch(section, /dangerouslySetInnerHTML/);
  assert.equal(bookingMessages.en["reviews.replyFrom"], "Reply from {name}");
  assert.equal(bookingMessages.tr["reviews.replyFrom"], "{name} işletmesinin yanıtı");
});

test("the customer's own Reviews tab shows the business's reply as plain text", () => {
  const page = read("src/app/customer/dashboard/page.tsx");
  assert.match(page, /t\("dashboard\.reviews\.replyFrom", \{ name: r\.businessName \|\| "" \}\)/);
  assert.match(page, /\{r\.reply\.text\}/);
  assert.doesNotMatch(page, /dangerouslySetInnerHTML/);
  assert.equal(customerMessages.en["dashboard.reviews.replyFrom"], "Reply from {name}");
  assert.equal(customerMessages.tr["dashboard.reviews.replyFrom"], "{name} işletmesinin yanıtı");
  assert.equal(customerMessages.tr["dashboard.reviews.replyDate"], "Yanıt tarihi: {date}");
});

// ---- migration --------------------------------------------------------------

test("0068 is additive, idempotent, length-limited and owner-only for writes", () => {
  const sql = read("supabase/migrations/0068_review_replies.sql");
  const code = sql.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");
  for (const column of ["reply_text text", "reply_at bigint", "reply_by uuid"]) {
    assert.match(code, new RegExp(`add column if not exists ${column}`), column);
  }
  assert.match(code, /drop constraint if exists reviews_reply_text_length_check/);
  assert.match(code, /check \(reply_text is null or char_length\(btrim\(reply_text\)\) between 1 and 1000\)/);
  assert.match(code, /check \(\(reply_text is null\) = \(reply_at is null\)\)/);
  assert.match(code, /drop policy if exists "reviews business reply" on public\.reviews;/);
  assert.match(code, /create policy "reviews business reply" on public\.reviews\s+for update to authenticated\s+using \(public\.is_business_owner\(business_id\)\)\s+with check \(public\.is_business_owner\(business_id\)\)/);
  // Client writes stay revoked (0027); nothing is granted.
  assert.match(code, /revoke insert, update, delete on public\.reviews from authenticated/);
  assert.doesNotMatch(code, /grant (insert|update|delete|all)/i);
  // Nothing destructive.
  assert.doesNotMatch(code, /\b(drop table|drop column|truncate|delete from)\b/i);
  assert.doesNotMatch(code, /^\s*update public\./im);
  // The public view keeps the 0062 columns in order and appends the reply, never reply_by.
  const view = code.slice(code.indexOf("create or replace view public.reviews_public"), code.indexOf("from public.reviews r"));
  const order = ["r.id", "r.business_id", "r.business_name", "as customer_name", "r.rating", "r.comment", "r.created_at", "r.reply_text", "r.reply_at"];
  let last = -1;
  for (const piece of order) {
    const at = view.indexOf(piece);
    assert.ok(at > last, `${piece} in order`);
    last = at;
  }
  assert.doesNotMatch(view, /reply_by/);
  assert.match(code, /if exists \(select 1 from pg_roles where rolname = 'anon'\)/);
});

// ---- copy -------------------------------------------------------------------

test("every new string exists in English and Turkish", () => {
  const keys = (dict, prefix) => Object.keys(dict).filter((key) => key.startsWith(prefix)).sort();
  assert.deepEqual(keys(dashboardMessages.tr, "bizReviews."), keys(dashboardMessages.en, "bizReviews."));
  assert.ok(keys(dashboardMessages.en, "bizReviews.").length > 20);
  assert.ok(dashboardMessages.en["shell.tab.reviews"] && dashboardMessages.tr["shell.tab.reviews"]);
  assert.deepEqual(keys(apiMessages.tr, "reviews.reply"), keys(apiMessages.en, "reviews.reply"));
  assert.ok(keys(apiMessages.en, "reviews.reply").length >= 8);
});
