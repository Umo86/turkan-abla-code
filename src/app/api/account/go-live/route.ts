import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { publicErrorMessage } from "@/lib/publicError";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { decideGoLive } from "@/lib/setupChecklist";
import { hiddenReason, loadSetupSnapshot, publiclyVisible, serverChecklist } from "@/lib/businessSetupServer";

/**
 * "Go live". The owner's page becomes public ONLY here (or by an admin), and
 * only when every "Needed to go live" item passes on the server - the same
 * rule the dashboard card shows (src/lib/setupChecklist.ts), re-read from the
 * database now, including licence details for higher-risk treatments. Nothing
 * paid is ever needed to go live: Bronze is free in every country.
 *
 * The answer says whether the page is actually VISIBLE on the public site
 * (the public API's own rule), never just "published".
 */
export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`go-live:${user.uid}`, 20, 60 * 60 * 1000);
    if (user.profile.onboardingCompleted !== true) {
      return NextResponse.json({ error: t("goLive.notReady"), code: "not_ready", missing: ["onboarding"] }, { status: 409 });
    }
    const snapshot = await loadSetupSnapshot(user.uid);
    if (!snapshot) return NextResponse.json({ error: t("common.businessNotFound") }, { status: 404 });
    const decision = decideGoLive(snapshot.row, serverChecklist(snapshot));
    if (decision.kind === "blocked") return NextResponse.json({ error: t("goLive.blocked"), code: "blocked" }, { status: 409 });
    if (decision.kind === "not_ready") return NextResponse.json({ error: t("goLive.notReady"), code: "not_ready", missing: decision.missing }, { status: 409 });
    if (decision.kind === "already_live") {
      return NextResponse.json({ ok: true, listingStatus: "published", publiclyVisible: publiclyVisible(snapshot.row), hiddenReason: hiddenReason(snapshot.row) });
    }

    const now = Date.now();
    const extra = snapshot.input.extra;
    const trust = String(snapshot.row.trust_state || "");
    // Awaiting the platform's own review; never "verified" by the owner.
    const nextTrust = trust === "contact_pending" || trust === "pending" || !trust ? "evidence_pending" : trust;
    const { error } = await getSupabaseAdmin()
      .from("businesses")
      .update({
        listing_status: "published",
        ...(nextTrust !== trust ? { trust_state: nextTrust } : {}),
        extra: { ...extra, wentLiveAt: now, trSubscriptionRequiredAt: null },
      })
      .eq("id", user.uid)
      .eq("listing_status", "draft");
    if (error) throw new Error(error.message);
    const after = { ...snapshot.row, listing_status: "published", trust_state: nextTrust };
    return NextResponse.json({ ok: true, listingStatus: "published", publiclyVisible: publiclyVisible(after), hiddenReason: hiddenReason(after) });
  } catch (error) {
    return NextResponse.json({ error: publicErrorMessage(error, t("goLive.failed"), locale) }, { status: serverErrorStatus(error) });
  }
}
