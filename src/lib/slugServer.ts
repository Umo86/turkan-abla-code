import "server-only";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { RESERVED_SLUGS, slugify } from "@/lib/slug";

type Admin = ReturnType<typeof getSupabaseAdmin>;

/**
 * Who currently owns `id`, either as their live slug or as a retired alias.
 * Aliases live in `businesses.extra.slugAliases` - /api/businesses resolves
 * both, so a candidate colliding with EITHER would hijack someone's link.
 */
export async function slugOwner(admin: Admin, id: string): Promise<string | null> {
  const { data: bySlug, error: slugError } = await admin
    .from("businesses").select("id").eq("slug", id).limit(1).maybeSingle();
  if (slugError) throw new Error(slugError.message);
  if (bySlug) return bySlug.id as string;

  const { data: byAlias, error: aliasError } = await admin
    .from("businesses").select("id")
    .contains("extra->slugAliases", JSON.stringify([id]))
    .limit(1).maybeSingle();
  if (aliasError) throw new Error(aliasError.message);
  return (byAlias?.id as string | undefined) ?? null;
}

/**
 * The first free readable slug for a business name: the clean name, then
 * "-2", "-3"... Reserved route names are skipped. Returns "" when the name
 * gives nothing usable (the row keeps its id link until it does).
 */
export async function freeSlugFor(admin: Admin, businessName: string, businessId: string): Promise<string> {
  const base = slugify(businessName);
  if (!base || base === "business") return "";
  let candidate = base;
  for (let attempt = 2; attempt <= 30; attempt++) {
    if (!RESERVED_SLUGS.has(candidate)) {
      const owner = await slugOwner(admin, candidate);
      if (!owner || owner === businessId) return candidate;
    }
    candidate = `${base}-${attempt}`;
  }
  return "";
}

/**
 * Gives a business without a slug its readable web address. Never replaces
 * an existing slug (that is /api/account/slug's job, which keeps aliases).
 * Best-effort: a lost race on the unique index just leaves it for next time.
 */
export async function assignSlugIfMissing(admin: Admin, businessId: string, businessName: string): Promise<string> {
  const { data: row } = await admin.from("businesses").select("slug").eq("id", businessId).maybeSingle();
  if (row?.slug) return String(row.slug);
  const candidate = await freeSlugFor(admin, businessName, businessId);
  if (!candidate) return "";
  const { error } = await admin.from("businesses").update({ slug: candidate }).eq("id", businessId).is("slug", null);
  return error ? "" : candidate;
}
