import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { RESERVED_SLUGS, slugify } from "@/lib/slug";
import { slugOwner } from "@/lib/slugServer";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

// Assigns (or upgrades) the business's human-readable slug: clean business
// name, no random suffix. Uniqueness and reserved words are enforced here with
// the service role; on collision a numeric suffix is appended. An existing slug
// that gets replaced (e.g. the old "-x7Kd9a" id-suffixed format) is kept as an
// alias so previously printed QR codes and shared links keep resolving.
export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`slug:${user.uid}`, 30, 60 * 60 * 1000);

    // The business name lives on public.businesses, NOT on the profile -
    // user.profile.businessName is always undefined (see profileMapping).
    const admin = getSupabaseAdmin();
    const { data: business, error: readError } = await admin
      .from("businesses").select("business_name, slug, extra").eq("id", user.uid).maybeSingle();
    if (readError) throw new Error(readError.message);

    const base = slugify(String(business?.business_name || ""));
    if (!base || base === "business") {
      return NextResponse.json({ error: t("account.setBusinessName") }, { status: 400 });
    }

    const current = typeof business?.slug === "string" ? business.slug : "";
    if (current === base) {
      return NextResponse.json({ slug: current });
    }

    let candidate = base;
    for (let attempt = 2; attempt <= 30; attempt++) {
      if (!RESERVED_SLUGS.has(candidate)) {
        const owner = await slugOwner(admin, candidate);
        if (!owner || owner === user.uid) break;
      }
      candidate = `${base}-${attempt}`;
    }

    const extra = (business?.extra && typeof business.extra === "object" ? business.extra : {}) as Record<string, unknown>;
    const aliases = Array.isArray(extra.slugAliases) ? (extra.slugAliases as string[]) : [];
    const nextAliases = current && current !== candidate && !aliases.includes(current)
      ? [...aliases, current].slice(-10)
      : aliases;

    const { error: writeError } = await admin
      .from("businesses")
      .update({ slug: candidate, extra: { ...extra, slugAliases: nextAliases } })
      .eq("id", user.uid);
    if (writeError) {
      // 23505: the unique slug index caught a concurrent claim - rare enough
      // that asking the user to retry beats looping here.
      if ((writeError as { code?: string }).code === "23505") {
        return NextResponse.json({ error: t("account.linkTaken") }, { status: 409 });
      }
      throw new Error(writeError.message);
    }
    return NextResponse.json({ slug: candidate });
  } catch (error: unknown) {
    const message = publicErrorMessage(error, t("account.linkUpdateFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
