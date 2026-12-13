/**
 * Languages a business speaks are stored as English names (the data:
 * matching_profile.languages, src/lib/setupSections.ts LANGUAGE_OPTIONS).
 * This turns them into the reader's language for display, through the
 * browser's own Intl names ("Turkish" -> "Türkçe" on the Turkish page).
 * A name it does not know (typed by the owner) is shown as stored.
 *
 * Dependency-free so node --test can load it.
 */
const CODES: Record<string, string> = {
  English: "en",
  Turkish: "tr",
  Kurdish: "ku",
  Arabic: "ar",
  Russian: "ru",
  Bulgarian: "bg",
  French: "fr",
  German: "de",
  Persian: "fa",
  Azerbaijani: "az",
  Greek: "el",
  Polish: "pl",
  Romanian: "ro",
  Spanish: "es",
  Italian: "it",
};

export function languageDisplayName(stored: string, locale: string): string {
  const code = CODES[stored.trim()];
  if (!code) return stored;
  try {
    const name = new Intl.DisplayNames([locale === "tr" ? "tr-TR" : "en-GB"], { type: "language" }).of(code);
    if (!name || name === code) return stored;
    return name.charAt(0).toLocaleUpperCase(locale === "tr" ? "tr-TR" : "en-GB") + name.slice(1);
  } catch {
    return stored;
  }
}
