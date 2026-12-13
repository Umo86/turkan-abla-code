// r51 robustness: bad input is a 4xx with a clear message, never a 500 or
// raw database text; role refusals are 403.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { apiMessages } from "../src/lib/i18n/messages/api.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("role refusals are 403, not 401", () => {
  const auth = read("src/lib/serverAuth.ts");
  assert.match(auth, /throw new ForbiddenRoleError\("You are not authorized to perform this action\."\)/);
  const status = auth.slice(auth.indexOf("export function serverErrorStatus"));
  assert.ok(status.indexOf("ForbiddenRoleError) return 403") < status.indexOf("authorization|authorized"), "checked before the 401 pattern");
});

test("raw Postgres text never reaches a client", () => {
  const src = read("src/lib/publicError.ts");
  for (const pattern of ["out of range for type", "duplicate key value", "null value in column", "syntax error at or near"]) {
    assert.ok(src.includes(pattern), pattern);
  }
});

test("bad ids, ratings and stock are refused before the database", () => {
  assert.match(read("src/app/api/promotions/route.ts"), /if \(!isUuid\(id\)\) return NextResponse\.json\(\{ error: t\("promotions\.notFound"\) \}, \{ status: 404 \}\)/);
  assert.match(read("src/app/api/reviews/route.ts"), /!Number\.isInteger\(rating\)[\s\S]{0,120}reviews\.ratingWhole/);
  assert.match(read("src/app/api/products/route.ts"), /Math\.min\(MAX_PRODUCT_STOCK,/);
  assert.ok(apiMessages.tr["reviews.ratingWhole"]);
});

test("a missing webhook secret is logged loudly", () => {
  assert.match(read("src/app/api/stripe/webhook/route.ts"), /console\.error\("\[stripe webhook\] STRIPE_WEBHOOK_SECRET is not set/);
});

test("Round-2 L6: reminder email not configured is a clear 503; webhook never echoes error text", () => {
  const reminder = readFileSync(new URL("../src/app/api/send-reminder/route.ts", import.meta.url), "utf8");
  assert.match(reminder, /if \(!process\.env\.RESEND_API_KEY\) \{[\s\S]{0,200}t\("reminder\.emailUnavailable"\) \}, \{ status: 503 \}/);
  assert.ok(reminder.indexOf("RESEND_API_KEY") < reminder.indexOf("smsId"), "checked before any text is sent");
  assert.match(reminder, /if \(data\.error\) \{/);
  const webhook = readFileSync(new URL("../src/app/api/stripe/webhook/route.ts", import.meta.url), "utf8");
  assert.doesNotMatch(webhook, /error: error instanceof Error \? error\.message/);
  assert.match(webhook, /return NextResponse\.json\(\{ error: "Webhook handler failed\." \}, \{ status: 500 \}\)/);
});
