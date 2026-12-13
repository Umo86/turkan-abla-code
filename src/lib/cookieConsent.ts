/**
 * Cookie-consent model for PECR reg. 6 (UK).
 *
 * Deliberately dependency-free, like plans.ts and the i18n layer: `node --test`
 * type-strips this module and loads it directly, so nothing here may import
 * React, Next, or an `@/` alias.
 *
 * The decision is stored twice, deliberately:
 *   - localStorage[CONSENT_STORAGE_KEY] - the primary client-side read.
 *   - document.cookie CONSENT_COOKIE    - a first-party mirror, so a server
 *     component can read the decision in a future iteration without a schema
 *     change (RootLayout already reads cookies on every request).
 *
 * The consent record itself is STRICTLY NECESSARY storage under PECR - it
 * exists only to honour the visitor's own choice - so writing it needs no
 * consent. The same goes for the Supabase auth cookies and ta_locale; nothing
 * in this module gates those.
 *
 * CONSENT_VERSION pins the wording the visitor agreed to. Bump it whenever the
 * meaning of the analytics category changes (a new tracker, a new purpose) and
 * every visitor is re-asked, because a record for the old wording no longer
 * proves consent for the new one.
 */

export const CONSENT_VERSION = "2026-08-08";

/** One name for both stores, so a human inspecting devtools sees one thing. */
export const CONSENT_STORAGE_KEY = "ta_cookie_consent";
export const CONSENT_COOKIE = "ta_cookie_consent";

/**
 * Six months, in seconds. The ICO expects consent to be refreshed periodically
 * rather than held forever; six months is the conservative end of accepted
 * practice. When the cookie lapses the banner simply asks again.
 */
export const CONSENT_COOKIE_MAX_AGE = 60 * 60 * 24 * 180;

/** Fired on `window` after every write, so gated scripts react without a reload. */
export const CONSENT_CHANGED_EVENT = "ta-cookie-consent-changed";

/** Fired on `window` by the footer's "Manage cookies" control to reopen the banner. */
export const CONSENT_OPEN_EVENT = "ta-cookie-settings-open";

export interface CookieConsent {
  /** May GA4 and the Meta Pixel load? The only non-essential category we have. */
  analytics: boolean;
  /** ISO 8601 timestamp of the decision - the consent record PECR asks us to keep. */
  decidedAt: string;
  /** The CONSENT_VERSION current when the decision was made. */
  version: string;
}

// ---------------------------------------------------------------------------
// Pure half - node-testable.
// ---------------------------------------------------------------------------

export function createConsent(analytics: boolean, now: Date = new Date()): CookieConsent {
  return { analytics, decidedAt: now.toISOString(), version: CONSENT_VERSION };
}

export function serializeConsent(consent: CookieConsent): string {
  return JSON.stringify(consent);
}

/**
 * Strict by design: anything malformed, truncated, or recorded against an
 * older CONSENT_VERSION parses to null, which reads as "never decided" and
 * re-raises the banner. A stale record must never silently authorise the
 * current wording.
 */
export function parseConsent(raw: unknown): CookieConsent | null {
  if (typeof raw !== "string" || raw === "") return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.analytics !== "boolean") return null;
  if (typeof record.decidedAt !== "string" || Number.isNaN(Date.parse(record.decidedAt))) return null;
  if (record.version !== CONSENT_VERSION) return null;
  return { analytics: record.analytics, decidedAt: record.decidedAt, version: record.version };
}

/**
 * The cookies GA4 and the Meta Pixel set, exactly as named on /cookies.
 * Pure so the matcher itself is node-testable.
 */
export function isAnalyticsCookieName(name: string): boolean {
  return name === "_ga" || name.startsWith("_ga_") || name === "_fbp" || name === "_fbc";
}

// ---------------------------------------------------------------------------
// Browser half - every function is a safe no-op during SSR.
// ---------------------------------------------------------------------------

function readCookieValue(name: string): string | null {
  if (typeof document === "undefined") return null;
  for (const part of document.cookie.split("; ")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq) === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** The stored decision, or null when the visitor has not (validly) decided. */
export function readConsent(): CookieConsent | null {
  if (typeof window === "undefined") return null;
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(CONSENT_STORAGE_KEY);
  } catch {
    // localStorage can throw in private browsing - the cookie mirror covers it.
  }
  return parseConsent(stored) ?? parseConsent(readCookieValue(CONSENT_COOKIE));
}

export function hasDecided(): boolean {
  return readConsent() !== null;
}

/** True only when the visitor has positively consented to analytics. */
export function isAnalyticsConsented(): boolean {
  return readConsent()?.analytics === true;
}

/**
 * Record a decision in both stores and announce it. Lax, not httpOnly - the
 * banner writes and reads it from the client, exactly like ta_locale.
 */
export function writeConsent(analytics: boolean): CookieConsent {
  const consent = createConsent(analytics);
  if (typeof window !== "undefined") {
    const serialized = serializeConsent(consent);
    try {
      window.localStorage.setItem(CONSENT_STORAGE_KEY, serialized);
    } catch {
      // Private browsing: the cookie below still records the decision.
    }
    // `secure` on https (production is always https; the check keeps plain-http
    // localhost development working).
    const secure = window.location.protocol === "https:" ? "; secure" : "";
    document.cookie = `${CONSENT_COOKIE}=${encodeURIComponent(serialized)}; path=/; max-age=${CONSENT_COOKIE_MAX_AGE}; samesite=lax${secure}`;
    // ICO guidance: withdrawing consent should remove the cookies where
    // possible, not merely stop using them. Deleting BEFORE dispatching keeps
    // the ordering deterministic for every listener.
    if (!analytics) clearAnalyticsCookies();
    window.dispatchEvent(new CustomEvent(CONSENT_CHANGED_EVENT, { detail: consent }));
  }
  return consent;
}

/**
 * Expire every GA4 / Meta Pixel cookie we can reach. GA sets its cookies on
 * the registrable domain (e.g. `.turkanabla.com`), so each name is expired
 * against the bare host and every dot-suffix of it - the variants that do not
 * match are no-ops.
 */
export function clearAnalyticsCookies(): void {
  if (typeof document === "undefined") return;
  const names = document.cookie
    .split("; ")
    .map((part) => part.slice(0, part.indexOf("=")))
    .filter(isAnalyticsCookieName);
  const host = window.location.hostname;
  const parts = host.split(".");
  const domains: string[] = [""];
  for (let i = 0; i < parts.length - 1; i++) domains.push(parts.slice(i).join("."));
  for (const name of names) {
    for (const domain of domains) {
      document.cookie = `${name}=; path=/; max-age=0${domain ? `; domain=${domain}` : ""}`;
    }
  }
}

/** Reopen the banner's settings view - the footer's "Manage cookies" control. */
export function openCookieSettings(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(CONSENT_OPEN_EVENT));
  }
}
