import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";
import { resolveBusinessPlan } from "@/lib/subscriptionsServer";
import { entitledPlan } from "@/lib/adminStats";
import { smsAllowance, smsAllowanceRemaining } from "@/lib/plans";
import { addSmsCredits, smsAllowanceUsed, smsCreditBalance } from "@/lib/entitlements";

/**
 * Admin oversight of the SMS ledger.
 *
 * Product rule (see memory/notifications-email-only.md): notifications stay
 * email-only for now, so this route OBSERVES and ADJUSTS the ledger — it never
 * sends anything, and nothing here can switch sending on.
 *
 * GET               — overview list: every business with a credit balance row
 *                     or a paid plan, with the same allowance numbers the
 *                     vendor sees on /api/account/plan (same sources, no drift).
 * GET ?businessId   — detail: numbers + the last 50 ledger rows.
 * POST              — { businessId, delta, note? }: positive delta grants via
 *                     add_sms_credits (reason 'grant'); negative delta goes
 *                     through the atomic adjust_sms_credits RPC (0021), which
 *                     refuses to take the balance below zero. delta 0 is a 400.
 */

const OVERVIEW_CAP = 100;

// Rows are classified with entitledPlan() from adminStats.ts - the shared pure
// mirror of resolveBusinessPlan (expiry date wins when set, else status) - so
// the overview list costs one query instead of one per business.

export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);

    const admin = getSupabaseAdmin();
    const url = new URL(request.url);
    const businessId = (url.searchParams.get("businessId") || "").trim();

    if (businessId) {
      const plan = await resolveBusinessPlan(businessId);
      const [used, credit, ledgerRes] = await Promise.all([
        smsAllowanceUsed(businessId),
        smsCreditBalance(businessId),
        admin
          .from("sms_credit_ledger")
          .select("id, delta, reason, balance_after, booking_id, provider_message_id, created_at")
          .eq("business_id", businessId)
          .order("created_at", { ascending: false })
          .limit(50),
      ]);
      if (ledgerRes.error) throw new Error(ledgerRes.error.message);

      return NextResponse.json({
        planId: plan,
        allowance: smsAllowance(plan),
        allowanceUsed: used,
        allowanceRemaining: smsAllowanceRemaining(plan, used),
        creditBalance: credit,
        ledger: (ledgerRes.data ?? []).map((row) => ({
          id: String(row.id),
          delta: Number(row.delta ?? 0),
          reason: String(row.reason ?? ""),
          balanceAfter: Number(row.balance_after ?? 0),
          bookingId: row.booking_id ?? null,
          providerMessageId: row.provider_message_id ?? null,
          createdAt: row.created_at ?? null,
        })),
      });
    }

    // Overview: the union of "has a balance row" and "has a paid plan row",
    // capped — a business on Free that never touched SMS has nothing to show.
    const [balancesRes, paidRes] = await Promise.all([
      admin.from("sms_credit_balances").select("business_id, balance").limit(300),
      admin
        .from("vendor_subscriptions")
        .select("business_id, plan_id, plan_interval, plan_expires_at, status")
        .neq("plan_id", "free")
        .limit(300),
    ]);
    if (balancesRes.error) throw new Error(balancesRes.error.message);
    if (paidRes.error) throw new Error(paidRes.error.message);

    const balances = new Map((balancesRes.data ?? []).map((row) => [String(row.business_id), Number(row.balance ?? 0)]));
    const planRows = new Map((paidRes.data ?? []).map((row) => [String(row.business_id), row]));
    const ids = [...new Set([...balances.keys(), ...planRows.keys()])].slice(0, OVERVIEW_CAP);

    if (ids.length === 0) return NextResponse.json({ rows: [] });

    const [namesRes, lastSendRes, usedCounts] = await Promise.all([
      admin.from("businesses").select("id, business_name, company_name").in("id", ids),
      admin
        .from("sms_credit_ledger")
        .select("business_id, created_at")
        .in("business_id", ids)
        .in("reason", ["allowance", "reminder", "manual_reminder"])
        .order("created_at", { ascending: false })
        .limit(500),
      Promise.all(ids.map((id) => smsAllowanceUsed(id).catch(() => 0))),
    ]);
    if (namesRes.error) throw new Error(namesRes.error.message);

    const names = new Map(
      (namesRes.data ?? []).map((row) => [String(row.id), String(row.business_name || row.company_name || "")])
    );
    const lastSend = new Map<string, string>();
    for (const row of lastSendRes.data ?? []) {
      const id = String(row.business_id);
      if (!lastSend.has(id) && row.created_at) lastSend.set(id, String(row.created_at));
    }

    const rows = ids.map((id, index) => {
      const planId = planRows.has(id) ? entitledPlan(planRows.get(id)!) : "free";
      return {
        businessId: id,
        name: names.get(id) || "",
        planId,
        allowance: smsAllowance(planId),
        allowanceUsed: usedCounts[index] ?? 0,
        creditBalance: balances.get(id) ?? 0,
        lastSendAt: lastSend.get(id) ?? null,
      };
    });
    rows.sort((a, b) => a.name.localeCompare(b.name));

    return NextResponse.json({ rows });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not load SMS usage.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function POST(request: Request) {
  try {
    await requireAppCheck(request);
    const adminUser = await requireAdmin(request);

    const body = (await request.json()) as Record<string, unknown>;
    const businessId = typeof body.businessId === "string" ? body.businessId.trim() : "";
    const delta = Number(body.delta);
    const note = String(body.note ?? "").trim().slice(0, 500);

    if (!businessId) return NextResponse.json({ error: "Missing businessId." }, { status: 400 });
    if (!Number.isInteger(delta) || delta === 0) {
      return NextResponse.json({ error: "Delta must be a non-zero whole number." }, { status: 400 });
    }
    if (Math.abs(delta) > 10000) {
      return NextResponse.json({ error: "Delta is out of range." }, { status: 400 });
    }

    let balance: number;
    if (delta > 0) {
      // Goodwill grant: the existing idempotent top-up RPC, ledger reason 'grant'.
      balance = await addSmsCredits(businessId, delta, null);
    } else {
      // Correction: the 0021 RPC does the below-zero check and the write under
      // the same row lock the send path takes — no arithmetic in this route.
      const { data, error } = await getSupabaseAdmin().rpc("adjust_sms_credits", {
        p_business: businessId,
        p_delta: delta,
      });
      if (error) {
        // The RPC raises when the delta would take the balance below zero;
        // that is a caller mistake, not a server fault.
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      balance = Number(data ?? 0);
    }

    await writeAdminAudit({
      adminUid: adminUser.uid,
      adminEmail: adminUser.email,
      action: "sms.adjust",
      targetPath: `sms_credit_balances/${businessId}`,
      diff: { delta, note, balanceAfter: balance },
    });

    return NextResponse.json({ ok: true, balance });
  } catch (error: unknown) {
    console.error("admin sms adjust error:", error);
    const message = error instanceof Error ? error.message : "Could not adjust SMS credits.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
