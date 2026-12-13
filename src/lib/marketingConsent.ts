/**
 * Marketing consent under UK GDPR and PECR - the model, the migrations, and
 * the one audience predicate.
 *
 * THE RULES THIS FILE ENCODES (they are legal requirements, not preferences):
 *
 * 1. Consent is a POSITIVE ACTION. A pre-ticked box is not consent (ICO
 *    guidance; Planet49). `consentedAt` is stamped only when a person actually
 *    ticks a channel - never by migration, never by default.
 *
 * 2. ABSENCE IS NOT CONSENT. The old model stored a bare
 *    `extra.marketingOptIn` boolean and the audience filter counted a MISSING
 *    key as opted in - people who never saw any checkbox were being emailed.
 *    Here, no record means no consent, full stop.
 *
 * 3. LEGACY VALUES ARE QUARANTINED, not laundered. The old boolean came from a
 *    pre-ticked box, so `migrateLegacyOptIn` maps it to source
 *    "legacy_soft_optin" WITHOUT a consentedAt. The audience predicate
 *    excludes those rows unless the caller explicitly opts in to the PECR
 *    soft-opt-in basis - an owner decision, never a silent default.
 *
 * 4. WITHDRAWAL IS RECORDED, not just applied. `withdrawnAt` is the proof the
 *    request was honoured and when.
 *
 * Dependency-free on purpose: `node --test` type-strips this module and cannot
 * resolve `@/` aliases (same rule as plans.ts and availability.ts).
 */

/** Bump when the consent sentence shown to users changes materially. */
export const WORDING_VERSION = "2026-08-07";

export type MarketingConsentSource = "signup" | "onboarding" | "settings" | "legacy_soft_optin";

export interface MarketingConsent {
  email: boolean;
  sms: boolean;
  /** ISO - stamped ONLY by a positive user action. */
  consentedAt?: string;
  /** Which consent sentence the person actually saw. */
  wordingVersion: string;
  /** ISO - stamped when a withdrawal leaves BOTH channels false. */
  withdrawnAt?: string;
  /** ISO - audit stamp on every write. */
  updatedAt?: string;
  source: MarketingConsentSource;
}

const VERSION_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A stale deployed client reports the wording version it actually rendered;
 * anything malformed falls back to the server's current version.
 */
export function acceptedWordingVersion(clientValue: unknown): string {
  return typeof clientValue === "string" && VERSION_SHAPE.test(clientValue)
    ? clientValue
    : WORDING_VERSION;
}

/**
 * Maps the old pre-ticked boolean to a quarantined record.
 *
 * true  -> email-only "consent" that is NOT fresh consent: the box was
 *          pre-ticked, so no consentedAt exists to claim.
 * false -> an explicit opt-out; the flags alone keep them excluded.
 * absent-> null. The old audience treated absence as opted IN; the honest
 *          migration treats absence as no record at all.
 */
export function migrateLegacyOptIn(extra: Record<string, unknown> | null | undefined): MarketingConsent | null {
  const value = extra?.marketingOptIn;
  if (value === true) {
    return { email: true, sms: false, wordingVersion: "legacy", source: "legacy_soft_optin" };
  }
  if (value === false) {
    return { email: false, sms: false, wordingVersion: "legacy", source: "legacy_soft_optin" };
  }
  return null;
}

function isConsentShape(value: unknown): value is MarketingConsent {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return typeof record.email === "boolean" && typeof record.sms === "boolean" && typeof record.source === "string";
}

/** The stored record: the new shape wins, else the quarantined legacy mapping. */
export function readMarketingConsent(extra: Record<string, unknown> | null | undefined): MarketingConsent | null {
  const stored = extra?.marketing;
  if (isConsentShape(stored)) return stored;
  return migrateLegacyOptIn(extra);
}

/**
 * Applies a choice made by a real person. Invariant kept for the audience
 * predicate: `email === true` and `withdrawnAt` can never co-exist.
 */
export function applyMarketingConsentUpdate(
  prev: MarketingConsent | null,
  next: { email: boolean; sms: boolean },
  source: Exclude<MarketingConsentSource, "legacy_soft_optin">,
  nowIso: string,
  wordingVersion: string = WORDING_VERSION
): MarketingConsent {
  const anyGranted = next.email === true || next.sms === true;

  if (anyGranted) {
    return {
      email: next.email === true,
      sms: next.sms === true,
      consentedAt: nowIso,
      wordingVersion,
      updatedAt: nowIso,
      source,
    };
  }

  // Both channels off. If there was a prior grant, this is a WITHDRAWAL and the
  // history (when they consented, to which wording) is kept as the record of
  // what was honoured. Without a prior record it is a plain refusal.
  return {
    email: false,
    sms: false,
    ...(prev?.consentedAt ? { consentedAt: prev.consentedAt } : {}),
    wordingVersion: prev?.wordingVersion ?? wordingVersion,
    withdrawnAt: nowIso,
    updatedAt: nowIso,
    source: prev ? prev.source : source,
  };
}

/**
 * The emailed unsubscribe link: email consent off, sms preserved. When no
 * record existed, the send that reached them was a legacy send, so the record
 * created here is quarantined as legacy too.
 */
export function withdrawEmailConsent(prev: MarketingConsent | null, nowIso: string): MarketingConsent {
  const sms = prev?.sms === true;
  return {
    email: false,
    sms,
    ...(prev?.consentedAt ? { consentedAt: prev.consentedAt } : {}),
    wordingVersion: prev?.wordingVersion ?? "legacy",
    // Only a FULL withdrawal (no channel left) is stamped as withdrawn.
    ...(sms ? {} : { withdrawnAt: nowIso }),
    updatedAt: nowIso,
    source: prev?.source ?? "legacy_soft_optin",
  };
}

/**
 * THE audience predicate. Everything that sends marketing email filters
 * through here, so the rule cannot drift between senders.
 *
 * `includeLegacy` reaches for the PECR soft opt-in basis (existing customers,
 * similar services, opt-out offered at collection and in every message). It is
 * an OWNER decision with legal conditions attached - which is why it defaults
 * to false and must be passed explicitly.
 */
export function hasEmailMarketingConsent(
  extra: Record<string, unknown> | null | undefined,
  options?: { includeLegacy?: boolean }
): boolean {
  const consent = readMarketingConsent(extra);
  if (!consent) return false;
  if (consent.email !== true) return false;
  if (consent.withdrawnAt) return false;
  if (consent.source === "legacy_soft_optin" && !options?.includeLegacy) return false;
  return true;
}

/**
 * SMS twin of hasEmailMarketingConsent - same rules, same legacy quarantine.
 * PECR treats a marketing text exactly like a marketing email: positive,
 * recorded consent per channel, or no message.
 */
export function hasSmsMarketingConsent(
  extra: Record<string, unknown> | null | undefined,
  options?: { includeLegacy?: boolean }
): boolean {
  const consent = readMarketingConsent(extra);
  if (!consent) return false;
  if (consent.sms !== true) return false;
  if (consent.withdrawnAt) return false;
  if (consent.source === "legacy_soft_optin" && !options?.includeLegacy) return false;
  return true;
}
