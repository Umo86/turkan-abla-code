import { displayCategory } from "@/lib/accountIdentity";
import { chosenPrimaryCategory } from "@/lib/businessCategory";
import type { Metadata } from "next";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { businessPath } from "@/lib/businessPath";
import { isPublishedBusinessRow } from "@/lib/publicDataSafety.mjs";
import { listImageUrl } from "@/lib/businessImages";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The profile page is a client component, so its title, description and share
// image are produced here. Any failure falls back to the site-wide metadata.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  try {
    const admin = getSupabaseAdmin();
    const columns = "id, business_name, company_name, slug, header_image, logo, listing_status, trust_state, extra";
    const query = admin.from("businesses").select(columns);
    let { data } = UUID_RE.test(id)
      ? await query.eq("id", id).maybeSingle()
      : await query.eq("slug", id).limit(1).maybeSingle();
    // An old slug that was replaced by a cleaner one still resolves in the page
    // (extra.slugAliases), so its metadata must too - and canonicalise to the
    // current slug rather than the alias it was reached through.
    if (!data && !UUID_RE.test(id)) {
      ({ data } = await admin.from("businesses").select(columns).contains("extra->slugAliases", JSON.stringify([id])).limit(1).maybeSingle());
    }
    const row = data as Record<string, unknown> | null;
    if (!row || !isPublishedBusinessRow(row)) return { robots: { index: false } };
    const extra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Record<string, unknown>;
    const name = String(row.business_name || row.company_name || "").trim();
    if (!name) return {};
    // "Other" is shown as the owner's own description, never as a bare "Other".
    // The owner's chosen category, as on the page itself (QA H4).
    const category = displayCategory(chosenPrimaryCategory(extra), extra.otherCategory);
    const description = String(extra.description || "").trim().slice(0, 200) || `Book ${name}${category ? ` - ${category}` : ""} on Turkan Abla.`;
    // Never a data: URL in the share-image tag (r39: a 1.2 MB logo was
    // inlined here): stored images go out as /api/businesses/<id>/logo.
    const image = listImageUrl(row.header_image, String(row.id), "header") || listImageUrl(row.logo, String(row.id), "logo");
    const path = businessPath({ id: String(row.id), slug: String(row.slug || "") });
    return {
      title: `${name}${category ? ` - ${category}` : ""} | Turkan Abla`,
      description,
      alternates: { canonical: path },
      openGraph: { title: name, description, url: path, ...(image ? { images: [{ url: image }] } : {}) },
    };
  } catch {
    return {};
  }
}

export default function BusinessProfileLayout({ children }: { children: React.ReactNode }) {
  return children;
}
