import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

export const dynamic = "force-dynamic";

/**
 * Subject-access export: everything the platform holds about the signed-in
 * account, as one JSON download. The privacy policy promises this ("Download
 * my data"), and UK GDPR art. 15 requires it regardless.
 *
 * Service-role reads scoped strictly to the caller's uid - exactly the rows
 * the person could read anyway, gathered in one place. Nothing here returns
 * other people's data: business owners get their business record and the
 * rows where they are the business party, not their customers' profiles.
 */

type AdminClient = ReturnType<typeof getSupabaseAdmin>;

async function rowsWhere(admin: AdminClient, table: string, column: string, uid: string, limit = 2000) {
  const { data, error } = await admin.from(table).select("*").eq(column, uid).limit(limit);
  if (error) {
    console.warn(`[export] ${table}.${column} read failed:`, error.message);
    return [];
  }
  return data ?? [];
}

function dedupeById(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  return [...new Map(rows.map((row) => [String(row.id), row])).values()];
}

export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    const user = await requireServerUser(request);
    // Generous for a human, ruinous for someone using the export as a bulk
    // read primitive.
    await enforceDurableRateLimit(`account-export:${user.uid}`, 5, 60 * 60 * 1000);

    const admin = getSupabaseAdmin();
    const uid = user.uid;

    const { data: profile } = await admin.from("profiles").select("*").eq("id", uid).maybeSingle();

    const exportPayload: Record<string, unknown> = {
      exportedAt: new Date().toISOString(),
      account: {
        id: uid,
        email: user.email,
        emailVerifiedAt: user.email_confirmed_at ?? null,
      },
      profile: profile ?? null,
      bookings: await rowsWhere(admin, "bookings", "customer_id", uid),
      orders: await rowsWhere(admin, "orders", "customer_id", uid),
      vouchers: await rowsWhere(admin, "vouchers", "customer_id", uid),
      // gift_cards has no customer_id: a card is bought (purchaser_id) and held
      // (owner_id), and either makes it this person's data. Querying the
      // non-existent column returned nothing, silently, so cards were missing.
      giftCards: dedupeById([
        ...(await rowsWhere(admin, "gift_cards", "owner_id", uid)),
        ...(await rowsWhere(admin, "gift_cards", "purchaser_id", uid)),
      ]),
      loyaltyAccounts: await rowsWhere(admin, "loyalty_accounts", "customer_id", uid),
      reviews: await rowsWhere(admin, "reviews", "customer_id", uid),
      waitlist: await rowsWhere(admin, "waitlist", "customer_id", uid),
      // Posted jobs and the quotes received on them (QA M7).
      jobs: await rowsWhere(admin, "job_posts", "customer_id", uid),
    };
    const jobIds = ((exportPayload.jobs as Record<string, unknown>[]) ?? []).map((job) => String(job.id)).filter(Boolean);
    if (jobIds.length > 0) {
      const { data: bids } = await admin.from("job_bids").select("*").in("job_id", jobIds).limit(5000);
      exportPayload.jobQuotes = bids ?? [];
    }

    if (user.role === "business") {
      const { data: business } = await admin.from("businesses").select("*").eq("id", uid).maybeSingle();
      exportPayload.business = business ?? null;
      exportPayload.businessCampaigns = await rowsWhere(admin, "email_campaigns", "business_id", uid);
      exportPayload.businessSmsLedger = await rowsWhere(admin, "sms_credit_ledger", "business_id", uid);
    }

    if (user.role === "staff") {
      exportPayload.staffBookings = await rowsWhere(admin, "bookings", "staff_id", uid);
    }

    return new NextResponse(JSON.stringify(exportPayload, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="turkan-abla-data-export.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error: unknown) {
    console.error("account export error:", error);
    const t = makeT(apiMessages, localeFromRequest(request));
    return NextResponse.json({ error: t("account.export.failed") }, { status: serverErrorStatus(error) });
  }
}
