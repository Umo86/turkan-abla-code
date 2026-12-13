// r26 fix 4: no reviewer's full surname leaves the server, whatever the
// review row holds (legacy rows still store the full display name).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { publicReviewRow, publicReviewerName } from "../src/lib/reviewerName.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("a legacy full-name row is published as first name + initial, without account ids", () => {
  const row = publicReviewRow({ id: "r1", business_id: "b1", business_name: "Salon", customer_id: "secret-uid", customer_name: "Çağla Öztürk-Şımşek", rating: 5, comment: "Lovely", created_at: 1 });
  assert.equal(row.customer_name, "Çağla Ö.");
  assert.equal("customer_id" in row, false);
  assert.equal(JSON.stringify(row).includes("Öztürk"), false);
  assert.equal(publicReviewRow({ customer_name: "Çağla Ö." }).customer_name, "Çağla Ö.");
  assert.equal(publicReviewRow({ customer_name: "" }).customer_name, "Customer");
  assert.equal(publicReviewRow({ customer_name: "mehmet ilhan" }).customer_name, "mehmet İ.");
  assert.equal(publicReviewerName("Ayşe"), "Ayşe");
});

test("the public read goes through the server, not the view from the browser", () => {
  const client = read("src/lib/reviews.ts");
  const publicFetch = client.slice(client.indexOf("export async function fetchReviewsForBusiness("), client.indexOf("export async function fetchReviewsForBusinessOwner("));
  assert.doesNotMatch(publicFetch, /from\("reviews_public"\)/);
  assert.match(publicFetch, /\/api\/reviews\?businessId=/);
  assert.match(publicFetch, /publicReviewerName\(review\.customerName\)/);
  const route = read("src/app/api/reviews/route.ts");
  assert.match(route, /export async function GET/);
  assert.match(route, /\.map\(\(row\) => publicReviewRow\(/);
  assert.doesNotMatch(route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST")), /customer_id/);
  // Rendering still shortens too.
  assert.match(read("src/components/ReviewsSection.tsx"), /publicReviewerName\(r\.customerName\)/);
});

test("no other public surface serialises a reviewer name", () => {
  // JSON-LD on the local landing pages carries the aggregate only.
  const landing = read("src/components/seo/LocalLandingPage.tsx");
  assert.doesNotMatch(landing, /"@type": "Review"|author|customer_?[nN]ame/);
  assert.doesNotMatch(read("src/app/business/[id]/layout.tsx"), /review/i);
  assert.doesNotMatch(read("src/app/sitemap.ts"), /review/i);
});

test("migration 0062 rewrites the view only, idempotently", () => {
  const sql = read("supabase/migrations/0062_reviews_public_first_name.sql").replace(/--.*$/gm, "");
  assert.match(sql, /create or replace view public\.reviews_public/);
  assert.doesNotMatch(sql, /\b(update|delete|insert|alter table|drop table|truncate)\b/i);
  assert.doesNotMatch(sql.slice(0, sql.indexOf("do $$")), /customer_id/);
});

// Final check r28: the anonymous GET is rationed, and publishes only the
// reviews of a business whose page is public (same rule as the logo route).
test("GET /api/reviews: rate limit, then published businesses only, before any review is read", () => {
  const route = read("src/app/api/reviews/route.ts");
  const get = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
  const limit = get.indexOf("enforceDurableRateLimit(`public-reviews:${clientIp(request)}`");
  const gate = get.indexOf("if (!business || !isPublishedBusinessRow(business))");
  const read_ = get.indexOf('.from("reviews_public")');
  assert.ok(limit > 0 && gate > limit && read_ > gate, "limit -> publish gate -> reviews");
  assert.match(get, /\.from\("businesses"\)\s*\.select\("id, business_name, company_name, slug, listing_status, trust_state, extra"\)/);
  assert.match(get.slice(gate, read_), /return NextResponse\.json\(\{ reviews: \[\] \}/);
});
