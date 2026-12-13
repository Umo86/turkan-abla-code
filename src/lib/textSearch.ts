/**
 * Turkish-aware, accent- and case-insensitive text matching for name, city
 * and area search (QA H9: "guzellik", "GÜZELLİK" and "istanbul" found
 * nothing for "Güzellik ... İstanbul").
 *
 * Both sides are folded to plain lower-case Latin before comparing:
 *   ç→c  ğ→g  ı→i  İ→i  I→i  ö→o  ş→s  ü→u, and any other accent dropped
 *   (é→e, â→a); apostrophes are dropped. The dotless/dotted i is the trap: JavaScript lower-cases "İ"
 *   to "i" + a combining dot, and "I" to "i" while Turkish would expect "ı",
 *   so ı, i, I and İ all fold to the same "i". Whitespace is collapsed.
 *
 * Import-free so node --test can load it.
 */
export function foldForSearch(value: unknown): string {
  return String(value ?? "")
    // NFKD also unfolds ligatures and full-width letters ("ﬁ" -> "fi").
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    // Apostrophes are dropped, straight or curly: "Ayşe'nin", "Ayşe’nin" and
    // "aysenin" are the same search.
    .replace(/['\u2018\u2019\u02bc`\u00b4]/g, "")
    .replace(/[ıİ]/g, "i")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Does `haystack` contain every word of the search `needle`, Turkish-aware,
 * in any order ("guzellik istanbul" finds "Güzellik Salonu İstanbul")?
 * Empty needle matches.
 */
export function searchIncludes(haystack: unknown, needle: unknown): boolean {
  const words = foldForSearch(needle).split(" ").filter(Boolean);
  if (words.length === 0) return true;
  const text = foldForSearch(haystack);
  return words.every((word) => text.includes(word));
}

/** Same text, Turkish-aware ("Istanbul" equals "İstanbul"). */
export function searchEquals(a: unknown, b: unknown): boolean {
  return foldForSearch(a) === foldForSearch(b);
}
