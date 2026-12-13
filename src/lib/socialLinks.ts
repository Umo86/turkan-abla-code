/**
 * A business's social links (businesses.extra.socials), as typed in
 * Dashboard > Profile > Social media.
 *
 * The editor's placeholder asks for "@handle", but the server used to keep
 * only absolute http(s) URLs, so "@salon" was saved as "" while the page said
 * "Your profile has been updated" (QA C3). Both sides now run this function:
 *
 *  - a handle ("@salon" or "salon") for a platform that has handles becomes
 *    that platform's canonical https profile URL;
 *  - a URL (with or without "https://") is accepted only on that platform's
 *    own hosts, and is rewritten to https with no credentials, port or hash;
 *  - "Custom..." accepts any https/http web address (stored as https when it
 *    was typed without a scheme);
 *  - anything else is refused so the editor can show a field error instead
 *    of a false success. javascript:, data: and every other scheme are
 *    refused by construction: only http(s) URLs are ever parsed.
 *
 * Import-free so node --test can load it.
 */

export type SocialPlatformRule = {
  /** Lower-case hosts accepted for a pasted URL. */
  hosts: readonly string[];
  /** Pattern a bare handle must match, or null if the platform has no handles. */
  handle: RegExp | null;
  /** Canonical profile URL for a handle. */
  profileUrl?: (handle: string) => string;
};

export const SOCIAL_PLATFORM_RULES: Record<string, SocialPlatformRule> = {
  Instagram: {
    hosts: ["instagram.com", "www.instagram.com", "m.instagram.com"],
    handle: /^[A-Za-z0-9._]{1,30}$/,
    profileUrl: (h) => `https://www.instagram.com/${h}/`,
  },
  TikTok: {
    hosts: ["tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com"],
    handle: /^[A-Za-z0-9._]{2,24}$/,
    profileUrl: (h) => `https://www.tiktok.com/@${h}`,
  },
  Facebook: {
    hosts: ["facebook.com", "www.facebook.com", "m.facebook.com", "fb.com", "www.fb.com"],
    handle: /^[A-Za-z0-9.]{5,50}$/,
    profileUrl: (h) => `https://www.facebook.com/${h}`,
  },
  Twitter: {
    hosts: ["twitter.com", "www.twitter.com", "mobile.twitter.com", "x.com", "www.x.com"],
    handle: /^[A-Za-z0-9_]{1,15}$/,
    profileUrl: (h) => `https://x.com/${h}`,
  },
  LinkedIn: {
    // LinkedIn has no single handle namespace (/in/, /company/), so a URL is required.
    hosts: ["linkedin.com", "www.linkedin.com", "uk.linkedin.com", "tr.linkedin.com"],
    handle: null,
  },
};

export const CUSTOM_SOCIAL_PLATFORM = "Custom...";

/** Single-segment Instagram paths that are not profiles. */
const INSTAGRAM_RESERVED_PATHS = new Set(["explore", "reels", "reel", "p", "stories", "accounts", "direct", "tv"]);

/** "salon" from a canonical Instagram profile URL, else "". */
export function instagramHandleFromUrl(url: unknown): string {
  const match = /^https:\/\/www\.instagram\.com\/([A-Za-z0-9._]{1,30})\/$/.exec(String(url ?? ""));
  return match ? match[1] : "";
}

export type SocialLinkResult = { ok: true; url: string } | { ok: false };

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

function parseWebUrl(raw: string): URL | null {
  // Only http(s) is ever parsed. A string with any other scheme
  // ("javascript:", "data:", "mailto:") is refused outright.
  let candidate = raw;
  if (SCHEME.test(candidate)) {
    if (!/^https?:\/\//i.test(candidate)) return null;
  } else {
    if (candidate.startsWith("//")) candidate = candidate.slice(2);
    candidate = `https://${candidate}`;
  }
  try {
    const url = new URL(candidate);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password || url.port) return null;
    if (!url.hostname.includes(".")) return null;
    return url;
  } catch {
    return null;
  }
}

/** "" (empty input) is ok and means "no link". */
export function normalizeSocialLink(platform: unknown, input: unknown): SocialLinkResult {
  const raw = String(input ?? "").trim().slice(0, 300);
  if (!raw) return { ok: true, url: "" };
  if (/\s/.test(raw)) return { ok: false };
  const rule = SOCIAL_PLATFORM_RULES[String(platform ?? "")];

  if (!rule) {
    // Custom (or an unknown legacy platform name): any web address.
    const url = parseWebUrl(raw);
    if (!url) return { ok: false };
    url.protocol = "https:";
    url.hash = "";
    return { ok: true, url: url.href };
  }

  // A bare handle, with or without "@".
  // Handles may contain dots ("salon.london"), so only a scheme, a slash or
  // the platform's own host makes the input a URL.
  const lower = raw.toLowerCase();
  const looksLikeUrl = raw.includes("/") || SCHEME.test(raw) || rule.hosts.some((h) => lower === h || lower.startsWith(`${h}?`));
  if (!looksLikeUrl) {
    const handle = raw.replace(/^@/, "");
    if (rule.handle && rule.profileUrl && rule.handle.test(handle)) return { ok: true, url: rule.profileUrl(handle) };
    return { ok: false };
  }

  const url = parseWebUrl(raw);
  if (!url) return { ok: false };
  const host = url.hostname.toLowerCase();
  if (!rule.hosts.includes(host)) return { ok: false };
  if (url.pathname === "/" || url.pathname === "") return { ok: false };
  // An Instagram PROFILE link ("instagram.com/salon", "m.instagram.com/salon/?hl=en")
  // is stored in the one canonical form a typed "@salon" gets, so the
  // dashboard checklist and the profile editor always save the same value.
  // Other paths (a post, a reel) are kept as typed.
  if (platform === "Instagram" && rule.handle && rule.profileUrl) {
    const segment = /^\/([^/]+)\/?$/.exec(url.pathname)?.[1] ?? "";
    if (rule.handle.test(segment) && !INSTAGRAM_RESERVED_PATHS.has(segment.toLowerCase())) return { ok: true, url: rule.profileUrl(segment) };
  }
  url.protocol = "https:";
  url.hash = "";
  return { ok: true, url: url.href };
}
