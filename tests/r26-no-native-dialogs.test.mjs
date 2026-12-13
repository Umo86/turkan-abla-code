// r26 fix 3: no native alert() for errors anywhere in src; window.confirm()
// / window.prompt() only where no in-app confirm dialog is used on that screen.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SRC = join(ROOT, "src");

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(tsx?|mjs)$/.test(name) ? [path] : [];
  });
}

/** Code only: line comments and block-comment lines dropped. */
function codeLines(path) {
  return readFileSync(path, "utf8")
    .split(/\r?\n/)
    .map((line, index) => ({ line: line.replace(/\/\/.*$/, ""), number: index + 1 }))
    .filter(({ line }) => !/^\s*(\*|\/\*)/.test(line));
}

function find(pattern) {
  const hits = [];
  for (const path of files(SRC)) {
    for (const { line, number } of codeLines(path)) {
      if (pattern.test(line)) hits.push(`${relative(ROOT, path).replaceAll("\\", "/")}:${number}`);
    }
  }
  return hits;
}

test("no native alert() is left in src", () => {
  assert.deepEqual(find(/(?<![\w.$])alert\(|window\.alert\(/), []);
});

test("window.confirm / window.prompt only in the screens without an in-app dialog", () => {
  const allowed = new Set([
    "src/app/gs/components/AuditTab.tsx",
    "src/app/gs/components/BusinessesTab.tsx",
    "src/app/gs/components/InstagramTab.tsx",
    "src/app/gs/components/CrmAdminTab.tsx",
  ]);
  const hits = find(/window\.(confirm|prompt)\(/).map((hit) => hit.replace(/:\d+$/, ""));
  for (const file of hits) assert.ok(allowed.has(file), `${file} uses a native dialog`);
  // BookingsTab already had an in-app confirm (DeleteConfirmationModal): its
  // cancel/no-show and refund questions now use ConfirmDialog.
  const bookingsTab = readFileSync(join(ROOT, "src/app/gs/components/BookingsTab.tsx"), "utf8");
  assert.match(bookingsTab, /<ConfirmDialog/);
  // r28: the last two business screens use it as well.
  for (const file of ["src/components/crm/CampaignsPanel.tsx", "src/components/jobs/BusinessJobsTab.tsx"]) {
    assert.match(readFileSync(join(ROOT, file), "utf8"), /<ConfirmDialog/, file);
  }
});

test("the five screens show their errors inline, same translated text", () => {
  const read = (path) => readFileSync(join(ROOT, path), "utf8");
  // r39: the staff photo now goes through the shared AvatarPicker, which
  // hands its translated message (avatar.tooLarge / avatar.unreadable) to the
  // same inline line.
  const staffEditor = read("src/components/StaffProfileEditor.tsx");
  assert.match(staffEditor, /<AvatarPicker [^\n]*onError=\{setPhotoError\}/);
  assert.match(staffEditor, /\{photoError && <p role="alert"/);
  const store = read("src/components/StoreManager.tsx");
  // r51: the amount check names the limits (whole pence, 1.00 to 1,000.00).
  assert.match(store, /setGiftCardError\(t\("store\.gift\.limits"/);
  assert.match(store, /"store\.gift\.notAssigned"/);
  const shop = read("src/app/business/[id]/BusinessProfileClient.tsx");
  for (const key of ["profile.error.discountFailed", "profile.error.loyaltyFailed", "profile.error.giftCardFailed"]) assert.match(shop, new RegExp(`setBenefitError\\([^\\n]*${key.replace(/\./g, "\\.")}`));
  for (const key of ["profile.error.restricted", "profile.error.depositTerms", "profile.error.oneBenefit", "profile.error.checkoutFailed"]) assert.match(shop, new RegExp(`setCheckoutError\\([^\\n]*${key.replace(/\./g, "\\.")}`));
  const staff = read("src/app/staff/dashboard/page.tsx");
  assert.match(staff, /setProfileNotice\(\{ tone: "success", text: t\("dash\.saveSuccess"\) \}\)/);
  assert.match(staff, /t\("dash\.saveFailed"\) \}\)/);
  assert.match(read("src/app/dashboard/page.tsx"), /setLogoError\([^\n]*t\("shell\.logoFailed"\)/);
});
