import { safeOfferImageUrl } from "@/lib/offerRules";
import type { Metadata } from "next";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isPublishedBusinessRow } from "@/lib/publicDataSafety.mjs";
import { currencySymbol } from "@/lib/markets";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The offer page is a client component, so its title, description and share
// image are produced here. Only live offers of published businesses get
// descriptive metadata; anything else is noindexed and falls back to the
// site-wide defaults.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  if (!UUID_RE.test(id)) return { robots: { index: false } };
  try {
    const admin = getSupabaseAdmin();
    const { data: offer } = await admin
      .from("special_offers")
      .select("id, business_id, title, description, original_price, discounted_price, currency, status, expires_at, image_url")
      .eq("id", id)
      .maybeSingle();
    const row = offer as Record<string, unknown> | null;
    const ends = row?.expires_at ? new Date(String(row.expires_at)).getTime() : 0;
    if (!row || row.status !== "active" || !(ends > Date.now())) return { robots: { index: false } };

    const { data: biz } = await admin
      .from("businesses")
      .select("id, business_name, company_name, logo, header_image, listing_status, trust_state, extra")
      .eq("id", String(row.business_id))
      .maybeSingle();
    const business = biz as Record<string, unknown> | null;
    if (!business || !isPublishedBusinessRow(business)) return { robots: { index: false } };

    const businessName = String(business.business_name || business.company_name || "").trim();
    const offerTitle = String(row.title || "").trim() || "Special offer";
    const symbol = currencySymbol(row.currency);
    const original = Number(row.original_price || 0);
    const discounted = Number(row.discounted_price || 0);
    const price = original > 0 && discounted < original ? ` - ${symbol}${discounted} (was ${symbol}${original})` : "";
    const title = `${offerTitle}${businessName ? ` at ${businessName}` : ""} | Turkan Abla`;
    const description =
      String(row.description || "").trim().slice(0, 180) ||
      `${offerTitle}${businessName ? ` at ${businessName}` : ""}${price}. Book on Turkan Abla.`;
    const image = String(safeOfferImageUrl(row.image_url, String(row.business_id)) || business.header_image || business.logo || "");
    const path = `/offers/${id}`;
    return {
      title,
      description,
      alternates: { canonical: path },
      openGraph: { title, description, url: path, ...(image ? { images: [{ url: image }] } : {}) },
    };
  } catch {
    return {};
  }
}

export default function OfferLayout({ children }: { children: React.ReactNode }) {
  return children;
}
