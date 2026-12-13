// Audit 2026-12-06, H1-H3 and L8/L9: gift cards a business issues, in-person
// redemption, emailed codes, suspending a paid card, staff at the till.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

import {
  GIFT_CARD_MAX_MINOR,
  GIFT_CARD_MIN_MINOR,
  formatGiftCardCode,
  giftCardHistoryLines,
  giftCardVerdict,
  isGiftCardCodeShape,
  isValidIssueAmountMinor,
  isValidRedeemAmountMinor,
  maskGiftCardCode,
  normalizeGiftCardCode,
  spendableMinor,
  statusAfterSpend,
  suspendNeedsConfirmation,
} from "../src/lib/giftCards.ts";
import { apiMessages } from "../src/lib/i18n/messages/api.ts";
import { catalogueMessages } from "../src/lib/i18n/messages/catalogue.ts";
import { emailMessages } from "../src/lib/i18n/messages/emails.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const BIZ = "33333333-3333-4333-8333-333333333333";
const NOW = Date.parse("2026-12-06T12:00:00Z");
const card = (over = {}) => ({ businessId: BIZ, status: "active", balanceMinor: 5000, reservedMinor: 0, expiresAt: NOW + 1000, ...over });

test("codes: dashes, spaces and case do not matter, and old codes hash the same", () => {
  const old = "ABCDEF0123456789";
  assert.equal(normalizeGiftCardCode("abcd-ef01 2345-6789"), old);
  assert.equal(normalizeGiftCardCode(old), old, "a code minted before this change keeps its hash");
  assert.equal(formatGiftCardCode(old), "ABCD-EF01-2345-6789");
  assert.equal(maskGiftCardCode(old), "•••• •••• •••• 6789");
  assert.ok(isGiftCardCodeShape(old));
  assert.ok(!isGiftCardCodeShape("TA-ABCD-EFGH"));
  const hash = (code) => createHash("sha256").update(normalizeGiftCardCode(code)).digest("hex");
  assert.equal(hash("abcd-ef01-2345-6789"), createHash("sha256").update(old).digest("hex"));
});

test("issue amount: whole pence between the limits only", () => {
  assert.ok(isValidIssueAmountMinor(GIFT_CARD_MIN_MINOR));
  assert.ok(isValidIssueAmountMinor(GIFT_CARD_MAX_MINOR));
  for (const bad of [0, -100, GIFT_CARD_MIN_MINOR - 1, GIFT_CARD_MAX_MINOR + 1, 250.5, "2500", NaN, null]) {
    assert.equal(isValidIssueAmountMinor(bad), false, String(bad));
  }
  assert.ok(isValidRedeemAmountMinor(1));
  for (const bad of [0, -1, 1.5, "100"]) assert.equal(isValidRedeemAmountMinor(bad), false, String(bad));
});

test("redeem verdict: same business, active, not expired, enough spendable", () => {
  assert.deepEqual(giftCardVerdict(card(), BIZ, 5000, NOW), { ok: true });
  assert.deepEqual(giftCardVerdict(null, BIZ, 100, NOW), { ok: false, reason: "not_found" });
  assert.deepEqual(giftCardVerdict(card({ businessId: "other" }), BIZ, 100, NOW), { ok: false, reason: "not_found" }, "another business's card is never confirmed to exist");
  assert.deepEqual(giftCardVerdict(card({ expiresAt: NOW }), BIZ, 100, NOW), { ok: false, reason: "expired" });
  assert.deepEqual(giftCardVerdict(card({ status: "suspended" }), BIZ, 100, NOW), { ok: false, reason: "inactive" });
  assert.deepEqual(giftCardVerdict(card({ reservedMinor: 4000 }), BIZ, 1001, NOW), { ok: false, reason: "insufficient" }, "an online hold is not spendable twice");
  assert.equal(spendableMinor({ balanceMinor: 5000, reservedMinor: 4000 }), 1000);
  assert.deepEqual(giftCardVerdict(card({ expiresAt: null }), BIZ, 0, NOW), { ok: true }, "balance check with no expiry");
  assert.equal(statusAfterSpend(0), "redeemed");
  assert.equal(statusAfterSpend(1), "active");
});

test("history lines: spends are negative, newest first, unknown types kept as other", () => {
  const lines = giftCardHistoryLines([
    { type: "issued", amountMinor: 5000, at: 1 },
    { type: "redeemed_in_person", amountMinor: 1200, at: 3 },
    { type: "redeemed", amountMinor: 800, at: 2 },
    { type: "suspended", balanceMinor: 3000, at: 4 },
    { type: "weird", amountMinor: 5, at: 5 },
    null,
  ]);
  assert.deepEqual(lines.map((l) => [l.type, l.amountMinor]), [["other", 5], ["suspended", 0], ["redeemed_in_person", -1200], ["redeemed", -800], ["issued", 5000]]);
  assert.deepEqual(giftCardHistoryLines("nope"), []);
});

test("L8: suspending a PAID card with money left needs confirmation", () => {
  assert.equal(suspendNeedsConfirmation({ orderId: "o1", balanceMinor: 100 }), true);
  assert.equal(suspendNeedsConfirmation({ orderId: "o1", balanceMinor: 0 }), false);
  assert.equal(suspendNeedsConfirmation({ orderId: null, balanceMinor: 100 }), false, "a card the business gave away can be suspended");
  const route = read("src/app/api/gift-cards/route.ts");
  assert.match(route, /suspendNeedsConfirmation\(card\) && body\.confirmPaidBalance !== true/);
  assert.match(route, /needsConfirmation: true/);
  const ui = read("src/components/StoreManager.tsx");
  assert.ok(!/type: "giftcard"/.test(ui), "gift cards are no longer 'deleted'");
  assert.match(ui, /t\("store\.gift\.suspend"\)/);
});

test("H1: Issue gift card creates a gift_cards row through the business route, not a product", () => {
  const ui = read("src/components/StoreManager.tsx");
  const issue = ui.slice(ui.indexOf("const handleCreateGiftCard"), ui.indexOf("const handleSellGiftCardInShop"));
  assert.match(issue, /commerceRequest\("\/api\/gift-cards", "POST", \{ amountMinor, clientId/);
  assert.ok(!issue.includes("/api/products"), "issuing must not create a shop product");
  assert.match(ui, /store\.gift\.issuedEmailed|store\.gift\.issuedHandOver/, "the result is shown");

  const route = read("src/app/api/gift-cards/route.ts");
  assert.match(route, /export async function POST/);
  assert.match(route, /requireServerRole\(request, \["business"\]\)/);
  assert.match(route, /enforceDurableRateLimit\(`gift-card-issue:/);
  assert.match(route, /isValidIssueAmountMinor\(amountMinor\)/);
  assert.match(route, /typeof raw === "object" && !Array\.isArray\(raw/);

  const server = read("src/lib/giftCardsServer.ts");
  const issueFn = server.slice(server.indexOf("export async function issueBusinessGiftCard"), server.indexOf("export type RedeemResult"));
  assert.match(issueFn, /\.from\("clients"\)[\s\S]{0,120}\.eq\("id", input\.clientId\)\s*\.eq\("business_id", input\.businessId\)/, "the client must belong to the business");
  assert.match(issueFn, /code_hash: codeHash/);
  assert.match(issueFn, /masked_code: maskedCode/);
  assert.ok(!/\bcode: code\b|code_plain|plain_code/.test(issueFn), "the plain code is never stored");
  assert.match(server, /randomBytes\(8\)/, "64 random bits");
  assert.match(issueFn, /sendGiftCardEmail\(/);
});

test("H2: in-person redeem is one conditional UPDATE, rate limited, staff allowed", () => {
  const server = read("src/lib/giftCardsServer.ts");
  const redeem = server.slice(server.indexOf("export async function redeemGiftCardInPerson"), server.indexOf("export async function emailOrderGiftCards"));
  for (const clause of [
    /where code_hash = \$1/,
    /and business_id = \$2::uuid/,
    /and status = 'active'/,
    /and \(expires_at is null or expires_at > \$5::bigint\)/,
    /and balance_minor - reserved_minor >= \$3::int/,
    /returning \*/,
  ]) assert.match(redeem, clause);
  assert.ok(!/\.update\(/.test(redeem), "no read-then-write update");

  const route = read("src/app/api/gift-cards/redeem/route.ts");
  assert.match(route, /requireServerRole\(request, \["business", "staff"\]\)/);
  assert.match(route, /resolveBusinessActor\(user\)/);
  assert.match(route, /enforceDurableRateLimit\(`gift-card-redeem:\$\{actor\.actorId\}`/);
  assert.match(route, /enforceDurableRateLimit\(`gift-card-redeem-business:\$\{actor\.businessId\}`/);
  const actor = read("src/lib/businessActorServer.ts");
  assert.match(actor, /\.eq\("status", "active"\)/, "only an ACTIVE seat");

  assert.match(read("src/app/dashboard/page.tsx"), /<GiftCardRedemption \/>/);
  assert.match(read("src/app/staff/dashboard/page.tsx"), /<GiftCardRedemption \/>/);
});

test("H2: checkout accepts the formatted code too", () => {
  const commerce = read("src/lib/commerceServer.ts");
  assert.match(commerce, /const codeHash = hashGiftCardCode\(String\(raw\.benefit\.code/);
});

test("H3: bought codes are emailed once from fulfilment, and shown to the buyer only", () => {
  const commerce = read("src/lib/commerceServer.ts");
  const fulfil = commerce.slice(commerce.indexOf("export async function fulfillOrder"), commerce.indexOf("export function isReleasedOrderError"));
  assert.match(fulfil, /emailOrderGiftCards\(orderId, fulfilled\.issuedGiftCardCodes\)/);
  const server = read("src/lib/giftCardsServer.ts");
  const email = server.slice(server.indexOf("export async function emailOrderGiftCards"));
  assert.match(email, /not \(coalesce\(extra, '\{\}'::jsonb\) \? 'giftCardEmailClaimedAt'\)/, "claimed once with a conditional update");
  assert.match(email, /const to = recipientEmail \|\| String\(buyer\?\.email/, "recipient if given, else the buyer");
  const orders = read("src/app/api/orders/route.ts");
  assert.match(orders, /issuedGiftCardCodes: \[\]/, "businesses never get the plain codes");
  assert.match(read("src/app/customer/dashboard/page.tsx"), /p\.issuedGiftCardCodes\.map/);
});

test("L9: offer vouchers are redeemed through a server route that lets active staff in", () => {
  const route = read("src/app/api/vouchers/redeem/route.ts");
  assert.match(route, /requireServerRole\(request, \["business", "staff"\]\)/);
  assert.match(route, /and status = 'valid'/);
  assert.match(route, /and business_id = \$2::uuid/);
  assert.match(read("src/lib/vouchers.ts"), /fetch\("\/api\/vouchers\/redeem"/);
  assert.match(read("src/app/staff/dashboard/page.tsx"), /activeTab === "redeem"/);
});

test("new gift-card strings exist in both languages", () => {
  for (const [messages, keys] of [
    [apiMessages, ["giftCards.amountInvalid", "giftCards.clientNotFound", "giftCards.paidBalanceConfirm", "giftCards.redeem.insufficient", "checkout.orderReleasedRefunded"]],
    [catalogueMessages, ["store.gift.suspendPaidWarning", "giftRedeem.title", "giftRedeem.success", "store.gift.issuedHandOver"]],
    [emailMessages, ["subject.giftCard", "giftCard.howToUse", "giftCard.detail.code", "giftCard.introGift"]],
  ]) {
    for (const key of keys) {
      assert.ok(messages.en[key], `en ${key}`);
      assert.ok(messages.tr[key], `tr ${key}`);
      assert.ok(!/online/i.test(messages.tr[key]), `tr ${key} must not say "online"`);
    }
  }
});
