import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const src = await readFile(new URL("../src/components/InstallPrompt.tsx", import.meta.url), "utf8");

test("InstallPrompt registers and cleans up the appinstalled listener", () => {
  assert.match(src, /addEventListener\("appinstalled", installedHandler\)/);
  assert.match(src, /removeEventListener\("appinstalled", installedHandler\)/);
});

test("InstallPrompt persists installation under INSTALLED_KEY", () => {
  assert.match(src, /const INSTALLED_KEY = "pwa-installed"/);
  // Early return when already installed.
  assert.match(src, /if \(readStored\(INSTALLED_KEY\)\) return;/);
  // Standalone detection also writes the flag (Chrome desktop keeps the tab open).
  assert.match(src, /if \(isStandalone\) \{[\s\S]*?writeStored\(INSTALLED_KEY, "1"\);[\s\S]*?return;/);
});

// r23 checker: storage goes through readStored/writeStored, which wrap
// localStorage in try/catch (Safari private mode, blocked storage).
test("InstallPrompt storage helpers never throw", () => {
  assert.match(src, /function readStored\(key: string\): string \| null \{\s*try \{\s*return window\.localStorage\.getItem\(key\);\s*\} catch \{/);
  assert.match(src, /function writeStored\(key: string, value: string\): void \{\s*try \{\s*window\.localStorage\.setItem\(key, value\);\s*\} catch \{/);
});

test("InstallPrompt records both native-dialog userChoice outcomes", () => {
  assert.match(src, /const \{ outcome \} = await deferred\.userChoice;/);
  assert.match(src, /if \(outcome === "accepted"\) writeStored\(INSTALLED_KEY, "1"\);/);
  assert.match(src, /else writeStored\(DISMISS_KEY, String\(Date\.now\(\)\)\);/);
});

test("InstallPrompt detects iOS Safari and excludes other iOS browsers", () => {
  assert.match(src, /\/iphone\|ipad\|ipod\/i\.test\(ua\)/);
  assert.match(src, /isIos && !\/crios\|fxios\|edgios\|opios\/i\.test\(ua\)/);
});

test("iOS instruction card does not depend on beforeinstallprompt", () => {
  // Shown on a plain timer, not on the deferred event.
  assert.match(src, /iosTimer = setTimeout\(\(\) => \{[\s\S]*?setMode\("ios"\);[\s\S]*?setVisible\(true\);[\s\S]*?\}, 3000\);/);
  // The ios branch renders instruction steps with no install() call.
  const iosBranch = src.slice(src.indexOf('{mode === "ios" ? ('), src.indexOf(") : ("));
  assert.match(iosBranch, /install\.ios\.step1/);
  assert.match(iosBranch, /install\.ios\.step2/);
  assert.doesNotMatch(iosBranch, /onClick=\{install\}/);
  assert.doesNotMatch(iosBranch, /beforeinstallprompt/);
});

test("InstallPrompt is excluded on /embed and /gs routes", () => {
  assert.match(src, /usePathname/);
  // Segment-boundary matching: exact path or path + "/", so "/gsalon" (a salon
  // slug under the top-level [slug] route) is NOT excluded.
  assert.match(src, /\["\/embed", "\/gs"\]\.some\(/);
  assert.match(src, /pathname === p \|\| pathname\?\.startsWith\(`\$\{p\}\/`\)/);
  assert.doesNotMatch(src, /startsWith\("\/gs"\)/);
  assert.doesNotMatch(src, /startsWith\("\/embed"\)/);
});
