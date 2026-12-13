/**
 * Partner offers ("Business Services"): admin-curated services sold to business
 * users - printing, SEO, web design and the like - usually via affiliate links
 * that earn the platform a commission. The affiliate network attributes the
 * commission itself; the only tracking here is a per-offer click count.
 *
 * Table: public.partner_offers (migration 0012). Reads for businesses go
 * through /api/partner-offers; all writes are admin-only via
 * /api/admin/partner-offers with the service role.
 *
 * Deliberately NOT `server-only`: pure mapping, imported by tests.
 */

export const PARTNER_OFFER_COLUMNS =
  "id, title, description, category, url, image_url, price_label, sort_order, is_active, click_count, created_at";

export interface PartnerOfferRow {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  url: string;
  image_url: string | null;
  price_label: string | null;
  sort_order: number;
  is_active: boolean;
  click_count: number;
  created_at?: string;
}

export interface PartnerOfferDto {
  id: string;
  title: string;
  description: string;
  category: string;
  url: string;
  imageUrl: string;
  priceLabel: string;
  sortOrder: number;
  isActive: boolean;
  clickCount: number;
}

export function rowToPartnerOffer(row: PartnerOfferRow): PartnerOfferDto {
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? "",
    category: row.category ?? "",
    url: row.url,
    imageUrl: row.image_url ?? "",
    priceLabel: row.price_label ?? "",
    sortOrder: Number(row.sort_order) || 0,
    isActive: row.is_active === true,
    clickCount: Number(row.click_count) || 0,
  };
}

/** Only real web destinations may be stored - an admin typo of "javascript:…"
 * must never end up as a clickable CTA on the business dashboard. */
export function sanitizePartnerOfferUrl(value: unknown): string | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.toString().slice(0, 1000);
  } catch {
    return null;
  }
}
