/**
 * The ready-made profile pictures (owner brief r44, 5 Dec 2026) and the one
 * rule for what may be STORED as a person's picture (profiles.avatar).
 *
 * THREE PRESETS, for people who do not want to upload a photo:
 *   "man"   -> /avatars/man.jpg    (realistic photo, 512px)
 *   "woman" -> /avatars/woman.jpg  (realistic photo, 512px)
 *   "logo"  -> /avatars/logo.png   (the gold T on black: icons/mark.svg at 512px)
 * The stored value is the path.
 *
 * NOTHING CHOSEN ("", null or the old "default_t") is not a preset: it renders
 * as the person's initials (components/Monogram), never as one of the three.
 *
 * LEGACY VALUES (no migration): older accounts may hold one of the twelve r39
 * illustrations ("/avatars/woman-3.svg", "man-2"), one of the two older photo
 * presets ("/woman_avatar.jpg", "/man_avatar.jpg") or the stock staff photos
 * ("/avatar_woman_<n>.jpg"). They stay valid to store, and `presetAvatar()`
 * resolves them to a current preset: woman-* -> woman, man-* -> man, any other
 * old illustration under /avatars/*.svg -> logo. Every render path goes
 * through `avatarSrc()`, so the old files are no longer needed.
 *
 * Dependency-free (no `@/` imports, no React) so node --test can load it.
 */

export type AvatarSlot = "man" | "woman" | "logo";

export interface PresetAvatar {
  id: AvatarSlot;
  src: string;
}

export const LOGO_AVATAR_SRC = "/avatars/logo.png";

/** Exactly three, in picker order: Man, Woman, the Turkan Abla logo. */
export const PRESET_AVATARS: readonly PresetAvatar[] = [
  { id: "man", src: "/avatars/man.jpg" },
  { id: "woman", src: "/avatars/woman.jpg" },
  { id: "logo", src: LOGO_AVATAR_SRC },
];

/** "No picture" (initials). Kept as the value it has always been stored as. */
export const NO_AVATAR = "default_t";

/** The two older photo presets, still valid for accounts that chose them. */
export const LEGACY_PRESET_SRCS = ["/woman_avatar.jpg", "/man_avatar.jpg"] as const;

/**
 * A photo upload is resized in the browser to a 512px JPEG (~30-80 KB as a
 * data URL). Anything much bigger was not made by our uploader: refused, so
 * a picture can never bloat a profile row or a payload again.
 */
export const MAX_AVATAR_DATA_URL_CHARS = 400_000;

const slot = (id: AvatarSlot): PresetAvatar => PRESET_AVATARS.find((entry) => entry.id === id)!;

/** A legacy stored value -> the preset it now shows, or null if not legacy. */
export function legacyAvatarSlot(value: unknown): AvatarSlot | null {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return null;
  // r39 illustrations as id ("woman-3") or path ("/avatars/man-2.svg").
  const illustrated = /^(?:\/avatars\/)?(woman|man)-\d+(?:\.svg)?$/.exec(raw);
  if (illustrated) return illustrated[1] as AvatarSlot;
  // The older photo presets and the stock staff photos.
  const photo = /^\/(?:(woman|man)_avatar|avatar_(woman|man)_\d+)\.jpg$/.exec(raw);
  if (photo) return (photo[1] || photo[2]) as AvatarSlot;
  // Any other old illustration we once shipped under /avatars: the logo.
  if (/^\/avatars\/[A-Za-z0-9_-]+\.svg$/.test(raw)) return "logo";
  return null;
}

/** The preset a stored value means (current or legacy), or null. */
export function presetAvatar(value: unknown): PresetAvatar | null {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return null;
  const direct = PRESET_AVATARS.find((entry) => entry.src === raw || entry.id === raw);
  if (direct) return direct;
  const legacy = legacyAvatarSlot(raw);
  return legacy ? slot(legacy) : null;
}

export function isNoAvatar(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === "string" && (value.trim() === "" || value.trim() === NO_AVATAR));
}

/** An uploaded photo (a raster data URL), as opposed to a preset or nothing. */
export function isUploadedAvatar(value: unknown): boolean {
  return typeof value === "string" && /^data:image\/(?:png|jpeg|webp);base64,/i.test(value.trim());
}

/**
 * What to put in an <img src> for a stored picture: a preset (current or
 * legacy) becomes its current file; nothing chosen ("", null, "default_t")
 * becomes "" so the caller shows initials; anything else (an uploaded photo,
 * or an older https/site URL already in the row) is returned trimmed.
 */
export function avatarSrc(value: unknown): string {
  if (isNoAvatar(value) || typeof value !== "string") return "";
  const raw = value.trim();
  return presetAvatar(raw)?.src ?? raw;
}

/** Is this stored value the logo preset (drawn centred on black, never cropped)? */
export function isLogoAvatar(value: unknown): boolean {
  return presetAvatar(value)?.id === "logo";
}

/**
 * May this be SAVED as a person's picture? Nothing, "default_t", one of the
 * three presets (id or path), a legacy preset value, or a raster data URL
 * from our uploader within MAX_AVATAR_DATA_URL_CHARS. Nothing else: no
 * arbitrary URL or path (https, http, //host, javascript:), no SVG data.
 * (Routes let an UNCHANGED stored value through, so older rows keep working.)
 */
export function isAllowedAvatar(value: unknown): boolean {
  if (isNoAvatar(value)) return true;
  if (typeof value !== "string") return false;
  const raw = value.trim();
  if (presetAvatar(raw)) return true;
  if (/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(raw)) return raw.length <= MAX_AVATAR_DATA_URL_CHARS;
  return false;
}

/** The value to store: a preset id or legacy value is normalised to its current path. */
export function normaliseAvatar(value: unknown): string {
  if (isNoAvatar(value)) return NO_AVATAR;
  const found = presetAvatar(value);
  return found ? found.src : String(value).trim();
}
