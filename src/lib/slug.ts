/** Top-level route names (and other sensitive paths) a business slug must never shadow. */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  "about", "admin", "api", "blog", "book", "business", "careers", "checkout",
  "contact", "customer", "dashboard", "discover", "embed", "features",
  "gift-cards", "help", "how-it-works", "icons", "login", "offers", "pricing",
  "privacy", "professionals", "reschedule", "salons", "services", "signin",
  "signup", "sitemap", "staff", "status", "terms", "start", "gs", "o",
  // /business/countries (now a redirect to /business) stays reserved so no
  // business slug can take over an old link.
  "countries",
]);

export function slugify(name: string): string {
  const base = name
    // Turkish dotless i has no decomposition, so NFKD alone dropped it:
    // "Kırmızı" became "k-rm-z". Map it first.
    .replace(/ı/g, "i")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return base || "business";
}
