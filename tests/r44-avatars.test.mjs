// r44 (owner brief, 5 Dec 2026): exactly three ready-made profile pictures -
// Man, Woman, the Turkan Abla logo - with every older stored value still
// rendering (no migration), and the stored-value rule unchanged in spirit:
// presets, legacy presets and our own uploads only, never an arbitrary URL.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  LOGO_AVATAR_SRC,
  NO_AVATAR,
  PRESET_AVATARS,
  avatarSrc,
  isAllowedAvatar,
  isLogoAvatar,
  isNoAvatar,
  legacyAvatarSlot,
  normaliseAvatar,
  presetAvatar,
} from "../src/lib/avatars.ts";
import { cardAvatar } from "../src/lib/customerCard.ts";
import { profilesMessages } from "../src/lib/i18n/messages/profiles.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("presets: exactly three - Man, Woman, logo - and their files exist", () => {
  assert.equal(PRESET_AVATARS.length, 3);
  assert.deepEqual(PRESET_AVATARS.map((a) => a.id), ["man", "woman", "logo"]);
  assert.deepEqual(PRESET_AVATARS.map((a) => a.src), ["/avatars/man.jpg", "/avatars/woman.jpg", LOGO_AVATAR_SRC]);
  for (const avatar of PRESET_AVATARS) {
    assert.ok(existsSync(new URL(`../public${avatar.src}`, import.meta.url)), `${avatar.src} is shipped`);
  }
  // The logo is a 512px square PNG.
  const png = readFileSync(new URL(`../public${LOGO_AVATAR_SRC}`, import.meta.url));
  assert.equal(png.subarray(1, 4).toString(), "PNG");
  assert.equal(png.readUInt32BE(16), 512);
  assert.equal(png.readUInt32BE(20), 512);
  // The twelve old illustrations are gone.
  for (const id of ["woman-1", "woman-6", "man-1", "man-6"]) {
    assert.equal(existsSync(new URL(`../public/avatars/${id}.svg`, import.meta.url)), false, id);
  }
});

test("legacy values map to a current preset: woman-* -> woman, man-* -> man, other old presets -> logo", () => {
  for (const value of ["/avatars/woman-3.svg", "woman-3", "/avatars/woman-6.svg", "/woman_avatar.jpg", "/avatar_woman_1783612471475.jpg"]) {
    assert.equal(presetAvatar(value)?.id, "woman", value);
    assert.equal(avatarSrc(value), "/avatars/woman.jpg", value);
  }
  for (const value of ["/avatars/man-2.svg", "man-2", " /avatars/man-1.svg ", "/man_avatar.jpg", "/avatar_man_1783612481013.jpg"]) {
    assert.equal(presetAvatar(value)?.id, "man", value);
    assert.equal(avatarSrc(value), "/avatars/man.jpg", value);
  }
  for (const value of ["/avatars/hijab-1.svg", "/avatars/default.svg"]) {
    assert.equal(legacyAvatarSlot(value), "logo", value);
    assert.equal(avatarSrc(value), LOGO_AVATAR_SRC, value);
    assert.equal(isLogoAvatar(value), true, value);
  }
  // Current values resolve to themselves; ids normalise to the path.
  assert.equal(presetAvatar("/avatars/logo.png")?.id, "logo");
  assert.equal(normaliseAvatar("man"), "/avatars/man.jpg");
  assert.equal(normaliseAvatar("/avatars/woman-4.svg"), "/avatars/woman.jpg");
  // Not legacy presets: a business logo path, an upload, an https photo.
  assert.equal(presetAvatar("/avatars/elegant_lady_logo.jpg"), null);
  assert.equal(avatarSrc("/avatars/elegant_lady_logo.jpg"), "/avatars/elegant_lady_logo.jpg");
  assert.equal(avatarSrc("https://cdn.example/p.jpg"), "https://cdn.example/p.jpg");
  // The salon card follows the same mapping.
  assert.equal(cardAvatar("/avatars/man-5.svg"), "/avatars/man.jpg");
  assert.equal(cardAvatar("default_t"), "");
});

test("nothing chosen is not a preset: initials, never the logo", () => {
  for (const value of ["", "  ", null, undefined, NO_AVATAR]) {
    assert.equal(isNoAvatar(value), true, String(value));
    assert.equal(avatarSrc(value), "", String(value));
    assert.equal(isLogoAvatar(value), false, String(value));
  }
  assert.equal(normaliseAvatar(""), NO_AVATAR);
});

test("validation: accepts the three presets, legacy values and our uploads; rejects arbitrary URLs", () => {
  for (const ok of ["", NO_AVATAR, "man", "woman", "logo", "/avatars/man.jpg", "/avatars/woman.jpg", "/avatars/logo.png",
    "/avatars/woman-3.svg", "/avatars/man-2.svg", "woman-1", "/woman_avatar.jpg", "/man_avatar.jpg", "/avatars/old-thing.svg",
    `data:image/jpeg;base64,${"A".repeat(5000)}`, `data:image/png;base64,${"A".repeat(100)}`]) {
    assert.equal(isAllowedAvatar(ok), true, ok.slice(0, 40));
  }
  for (const bad of ["https://evil.example/x.png", "http://evil.example/x.png", "//evil.example/x.png", "javascript:alert(1)",
    "data:image/svg+xml;base64,PHN2Zz4=", "/api/anything", "/avatars/../secret.png", "/avatars/elegant_lady_logo.jpg",
    "/avatars/man.jpg?x=1", "ftp://x/y.jpg", 42, {}]) {
    assert.equal(isAllowedAvatar(bad), false, String(bad));
  }
});

test("picker: three 88px presets, EN/TR labels with parity, initials stay the fallback", () => {
  const { en, tr } = profilesMessages;
  assert.deepEqual(Object.keys(en).sort(), Object.keys(tr).sort());
  assert.equal(en["avatar.slot.man"], "Man");
  assert.equal(en["avatar.slot.woman"], "Woman");
  assert.equal(en["avatar.slot.logo"], "Turkan Abla logo");
  assert.equal(tr["avatar.slot.man"], "Erkek");
  assert.equal(tr["avatar.slot.woman"], "Kadın");
  assert.equal(tr["avatar.slot.logo"], "Turkan Abla logosu");
  const picker = read("src/components/profile/AvatarPicker.tsx");
  assert.match(picker, /PRESET_AVATARS\.map/);
  assert.match(picker, /h-\[88px\] w-\[88px\]/);
  assert.match(picker, /ring-accent/);
  assert.match(picker, /object-contain/);
  assert.doesNotMatch(picker, /avatar\.group\./);
  // Every display goes through the shared circle, which falls back to initials.
  const circle = read("src/components/profile/PersonAvatar.tsx");
  assert.match(circle, /avatarSrc\(value\)/);
  assert.match(circle, /<Monogram /);
  assert.match(circle, /rounded-full/);
  for (const file of ["src/app/customer/dashboard/page.tsx", "src/app/book/[businessId]/page.tsx", "src/app/business/[id]/BusinessProfileClient.tsx", "src/components/profile/CustomerCardView.tsx", "src/components/ClientsManager.tsx"]) {
    assert.match(read(file), /<PersonAvatar /, file);
  }
});
