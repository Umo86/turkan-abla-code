import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck } from "@/lib/serverAuth";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";
import { serverErrorStatus } from "@/lib/serverAuth";
import { readMarketingConsent, hasEmailMarketingConsent } from "@/lib/marketingConsent";
import { isBrevoConfigured, syncMarketingConsentToBrevo } from "@/lib/brevo";
import { keepConfirmPendingIds } from "@/lib/keepConfirmGate";

/**
 * One-shot backfill: pushes every profile holding VALID email-marketing
 * consent into its Brevo role list. The write-through sync covers everything
 * from now on; this exists for the contacts who consented before Brevo was
 * connected, and for re-runs after a list id or API key changes.
 *
 * Deliberately consent-strict: legacy_soft_optin records are NOT synced - the
 * Brevo lists must only ever contain people with recorded opt-in consent.
 * (That is also why there is no includeLegacy switch here: putting soft-opt-in
 * contacts into a marketing tool deserves a considered owner decision, not a
 * button.)
 */
export async function POST(request: Request) {
  try {
    await requireAppCheck(request);
    const adminUser = await requireAdmin(request);

    if (!isBrevoConfigured()) {
      return NextResponse.json(
        { error: "Brevo is not configured. Set BREVO_API_KEY, BREVO_LIST_ID_CUSTOMERS and BREVO_LIST_ID_BUSINESSES." },
        { status: 503 }
      );
    }

    const admin = getSupabaseAdmin();
    const { data, error } = await admin
      .from("profiles")
      .select("id, email, display_name, phone_number, role, extra")
      .in("role", ["customer", "business"])
      .not("email", "is", null)
      .limit(10000);
    if (error) throw new Error(error.message);

    let synced = 0;
    let skipped = 0;
    // "Is this you?" still unanswered: consent and phone may have been planted
    // by whoever pre-registered her address (keepConfirmGate). confirmKeptData
    // syncs them once she says they are hers.
    const pending = await keepConfirmPendingIds(admin, ((data ?? []) as Record<string, unknown>[]).map((row) => String(row.id)));
    for (const row of (data ?? []) as Record<string, unknown>[]) {
      const extra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Record<string, unknown>;
      if (pending.has(String(row.id)) || !hasEmailMarketingConsent(extra)) {
        skipped++;
        continue;
      }
      // Sequential on purpose: Brevo rate-limits, and a backfill is not a race.
      await syncMarketingConsentToBrevo({
        email: String(row.email || ""),
        displayName: String(row.display_name || ""),
        phone: String(row.phone_number || ""),
        role: row.role === "business" ? "business" : "customer",
        consent: readMarketingConsent(extra),
      });
      synced++;
    }

    await writeAdminAudit({
      adminUid: adminUser.uid,
      adminEmail: adminUser.email,
      action: "brevo.backfill",
      targetPath: "profiles",
      diff: { synced, skipped },
    });
    return NextResponse.json({ ok: true, synced, skipped, scanned: (data ?? []).length });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Brevo sync failed.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
