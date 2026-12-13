// r28 fix 9: the dashboards ask for their data at once, not one request after
// another, and show as soon as their own part is in; a superseded load still
// never writes (r27 generation counter).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(`${ROOT}${path}`, "utf8");

test("business provider: every request starts before the first one is awaited", () => {
  const context = read("src/context/BusinessContext.tsx");
  const load = context.slice(context.indexOf("const load = async"), context.indexOf("const ensureBusinessData"));
  const starts = ["/api/staff", "/api/services", "/api/business/offers", "/api/products", "/api/promotions", "/api/gift-cards"].map((path) => load.indexOf(`early(apiGet("${path}"))`));
  for (const at of starts) assert.ok(at > 0);
  assert.ok(load.indexOf('early(fetchSubcollection<Client>(userId, "clients"))') > 0);
  const firstApiAwait = load.indexOf("await staffRequest");
  for (const at of starts) assert.ok(at < firstApiAwait, "started before any is awaited");
  // A customer (no business row) costs ONE request: the owner's profile is
  // asked for only once the business row is there, together with the team
  // and services (final check r28).
  const profileAt = load.indexOf("const profileRequest = early(");
  assert.ok(profileAt > load.indexOf("if (business) {"), "profile only for a business");
  assert.ok(profileAt < load.indexOf("await profileRequest"));
  assert.ok(profileAt < firstApiAwait, "started before the team and services are awaited");
  assert.equal((load.match(/supabase\.from\(/g) || []).length, 2, "businesses + profiles only");
  assert.ok(load.indexOf('supabase.from("businesses")') < load.indexOf("if (business) {"));
  // No API request is awaited where it is made.
  assert.doesNotMatch(load, /await apiGet\(/);
  assert.doesNotMatch(load, /await fetchSubcollection/);
  // Loaded (header, checklist) once team and services are in; the rest fill in.
  assert.ok(load.indexOf("markLoaded();") > load.indexOf("setStaff(staffMembers);"));
  assert.ok(load.indexOf("markLoaded();") < load.indexOf("const sections: Promise<void>[] = [];"));
  assert.equal((load.match(/sections\.push\(\(async \(\) => \{/g) || []).length, 5);
  // Every section writes only for the newest load.
  for (const setter of ["setSpecialOffers", "setClients", "setProducts", "setDiscountCodes", "setGiftCards"]) {
    const at = load.indexOf(`${setter}(`);
    assert.ok(load.lastIndexOf("if (!live()) return;", at) > load.lastIndexOf("sections.push", at), setter);
  }
  assert.match(load, /if \(markedLoaded \|\| !live\(\)\) return;/);
  // Nothing is requested for an account without a business row.
  assert.ok(load.indexOf('early(apiGet("/api/staff"))') > load.indexOf("if (business) {"));
});

test("business dashboard: the data load starts with the role check, whose two reads run together", () => {
  const page = read("src/app/dashboard/page.tsx");
  const check = page.slice(page.indexOf("const checkRole = async"), page.indexOf("void checkRole();"));
  assert.ok(check.indexOf("ensureBusinessData(user.id, { force: arrivedFromWizard });") < check.indexOf("await Promise.all(["));
  assert.match(check, /const \[\{ data: row \}, \{ data: business \}\] = await Promise\.all\(\[/);
});

test("customer dashboard: shows after the profile; each list fills its own section; newest load only", () => {
  const page = read("src/app/customer/dashboard/page.tsx");
  const fetchData = page.slice(page.indexOf("const fetchData = async"), page.indexOf("// Bumped by the loading watchdog"));
  assert.match(fetchData, /const generation = \+\+loadGenerationRef\.current;/);
  assert.ok(fetchData.indexOf("setLoading(false);") < fetchData.indexOf("sections.push("));
  for (const setter of ["setPurchases", "setGiftWallet", "setLoyaltyAccounts", "setRecommendations", "setReviews", "setVouchers", "setBookings"]) {
    assert.match(fetchData, new RegExp(`if \\(live\\(\\)( && data)?\\) ${setter}\\(|if \\(!live\\(\\)\\) return;\\s*const loadedLoyalty`), setter);
  }
  assert.doesNotMatch(fetchData, /setBookings\(await /);
});
