import { isLocale, type Locale } from "./i18n/config";

/**
 * r58 round 7 (J3): the language of the emails a BUSINESS receives.
 *
 * Stored on the business as `businesses.settings.locale` (written when the
 * owner signs up and whenever they switch the site language while signed in -
 * POST /api/account/locale). The owner's own choice on their profile
 * (`profiles.extra.locale`, the switcher's record) covers businesses that
 * signed up before that was written; then the business's country (Türkiye ->
 * Turkish); then English. Only "en"/"tr" count: anything else is ignored.
 *
 * Dependency-free (relative import only) so node tests can import it.
 */
export function businessEmailLocale(input: { settingsLocale?: unknown; ownerLocale?: unknown; country?: unknown }): Locale {
  if (isLocale(input.settingsLocale)) return input.settingsLocale;
  if (isLocale(input.ownerLocale)) return input.ownerLocale;
  return String(input.country ?? "").trim().toUpperCase() === "TR" ? "tr" : "en";
}

/** The `settings` jsonb with the owner's language set; null when the value is not "en"/"tr" (never written). */
export function settingsWithLocale(settings: unknown, locale: unknown): Record<string, unknown> | null {
  if (!isLocale(locale)) return null;
  const base = settings && typeof settings === "object" && !Array.isArray(settings) ? (settings as Record<string, unknown>) : {};
  return { ...base, locale };
}
