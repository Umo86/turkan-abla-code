import "server-only";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,79}$/i;

/**
 * Does `turkanabla.com/{value}` point at a real business? Mirrors the lookup
 * order of /api/businesses (id, then slug, then an old slug kept as an alias).
 *
 * Returns `false` only when the database answered "no such business"; on any
 * database error it returns `null` so the caller shows the booking page (which
 * has its own error state) rather than a false 404 for a real salon.
 */
export async function businessLinkExists(value: string): Promise<boolean | null> {
  if (!UUID_RE.test(value) && !SLUG_RE.test(value)) return false;
  try {
    const admin = getSupabaseAdmin();
    if (UUID_RE.test(value)) {
      const { data, error } = await admin.from("businesses").select("id").eq("id", value).maybeSingle();
      if (error) return null;
      if (data) return true;
    }
    const { data: bySlug, error: slugError } = await admin
      .from("businesses").select("id").eq("slug", value).limit(1).maybeSingle();
    if (slugError) return null;
    if (bySlug) return true;
    const { data: byAlias, error: aliasError } = await admin
      .from("businesses").select("id")
      .contains("extra->slugAliases", JSON.stringify([value]))
      .limit(1).maybeSingle();
    if (aliasError) return null;
    return Boolean(byAlias);
  } catch {
    return null;
  }
}
