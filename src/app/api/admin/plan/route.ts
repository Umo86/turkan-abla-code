import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";
import { validatePlanAssignment } from "@/lib/adminPlanAssign";
import { entitledPlan } from "@/lib/adminStats";
import { resolveBusinessPlan } from "@/lib/subscriptionsServer";
import { smsAllowance } from "@/lib/plans";
import { smsAllowanceUsed, smsCreditBalance } from "@/lib/entitlements";

/**
 * Admin plan management over vendor_subscriptions.
 *
 * STOPGAP: Stripe prices for plan tiers deliberately do not exist yet, so
 * manual assignment here is the ONLY way to put a business on small/big. When
 * plan Stripe prices ship, syncSubscriptionFromStripe becomes the writer and
 * this route should refuse rows it owns.
 *
 * GET  ?businessId=<uuid> — the row, the resolved tier and the SMS numbers.
 * GET  (no params)        — list mode for the Businesses tab: paid rows only,
 *                           everyone absent defaults to Free client-side.
 * PATCH                   — upsert plan_id / plan_interval / plan_expires_at.
 *                           Writes ONLY those three columns (plus status
 *                           'active' when inserting a brand-new row) and never
 *                           a Stripe mirror column.
 */

/** Statuses under which Stripe is actively collecting on the subscription. */
const LIVE_STRIPE_STATUSES = new Set(["active", "trialing"]);

const SUBSCRIPTION_COLUMNS =
  "business_id, plan_id, plan_interval, plan_expires_at, status, stripe_subscription_id, current_period_end, cancel_at_period_end, base_plan";

export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);

    const admin = getSupabaseAdmin();
    const url = new URL(request.url);
    const businessId = (url.searchParams.get("businessId") || "").trim();

    if (businessId) {
      const { data: subscription, error } = await admin
        .from("vendor_subscriptions")
        .select(SUBSCRIPTION_COLUMNS)
        .eq("business_id", businessId)
        .maybeSingle();
      if (error) throw new Error(error.message);

      const resolvedPlan = await resolveBusinessPlan(businessId);
      const [used, credit] = await Promise.all([smsAllowanceUsed(businessId), smsCreditBalance(businessId)]);

      return NextResponse.json({
        subscription: subscription ?? null,
        resolvedPlan,
        smsAllowance: smsAllowance(resolvedPlan),
        smsAllowanceUsed: used,
        smsCreditBalance: credit,
      });
    }

    // List mode: paid rows only. A business with no row (or a free row) simply
    // does not appear — the tab renders those as Free without asking again.
    const { data, error } = await admin
      .from("vendor_subscriptions")
      .select(SUBSCRIPTION_COLUMNS)
      // Paid tiers PLUS retired Turkey memberships still on record (base_plan
      // tr_monthly) so the admin can see who is still paying the old fee.
      .or("plan_id.neq.free,base_plan.eq.tr_monthly")
      .limit(500);
    if (error) throw new Error(error.message);

    return NextResponse.json({
      plans: (data ?? []).map((row) => ({
        businessId: String(row.business_id),
        planId: String(row.plan_id),
        planInterval: row.plan_interval ?? null,
        planExpiresAt: row.plan_expires_at ?? null,
        status: String(row.status ?? ""),
        stripeSubscriptionId: row.stripe_subscription_id ?? null,
        // The tier the row entitles RIGHT NOW, by the same rule
        // resolveBusinessPlan applies - an expired or dead-status row holds
        // plan_id "small" but grants nothing, and the list must say so.
        entitled: entitledPlan(row),
        // Retired Turkey membership still billing (the business is on Gold
        // meanwhile - migration 0064): live when Stripe is collecting on it.
        trMembership:
          row.base_plan === "tr_monthly"
            ? Boolean(row.stripe_subscription_id) && LIVE_STRIPE_STATUSES.has(String(row.status))
              ? "active"
              : "inactive"
            : null,
      })),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not load plans.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function PATCH(request: Request) {
  try {
    await requireAppCheck(request);
    const adminUser = await requireAdmin(request);

    const body = (await request.json()) as Record<string, unknown>;
    const check = validatePlanAssignment(body);
    if (!check.ok) {
      return NextResponse.json({ error: `Invalid plan assignment (${check.reason.replace(/_/g, " ")}).` }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    const { data: existing, error: readError } = await admin
      .from("vendor_subscriptions")
      .select(SUBSCRIPTION_COLUMNS)
      .eq("business_id", check.businessId)
      .maybeSingle();
    if (readError) throw new Error(readError.message);

    if (body.complimentary === true) {
      const current=existing ? entitledPlan(existing) : "free";
      const tiers=["free","small","big"];
      if (existing?.stripe_subscription_id || check.force || body.expectedPlan!==current ||
          tiers.indexOf(check.patch.plan_id)<=tiers.indexOf(current)) {
        return NextResponse.json({error:"Package changed or linked to billing."},{status:409});
      }
    }

    // A row Stripe is actively collecting on belongs to the webhook: the next
    // customer.subscription event would overwrite whatever is written here, so
    // a manual value and Stripe would fight forever. Refuse unless forced.
    const rowIsLive =
      Boolean(existing?.stripe_subscription_id) && LIVE_STRIPE_STATUSES.has(String(existing?.status));
    if (rowIsLive && !check.force) {
      return NextResponse.json(
        {
          error:
            "A live Stripe subscription owns this row, and its webhook would overwrite a manual plan on the next event. Use force to assign anyway.",
          conflict: "live_stripe_subscription",
        },
        { status: 409 }
      );
    }

    let updated: Record<string, unknown> | null;
    if (existing) {
      // An open-ended manual paid plan is judged by its STATUS (no expiry to
      // win), and rows created by checkout or a lapsed subscription sit at
      // 'incomplete' / 'canceled' / 'past_due' - none of which entitle. Without
      // reviving the status here, the assignment would write plan_id 'small'
      // and resolveBusinessPlan would still answer 'free'. A live Stripe row
      // (force path) keeps its status: Stripe owns it, and active/trialing
      // already entitles.
      const revive = !rowIsLive && check.patch.plan_id !== "free" ? { status: "active" } : {};
      const change = admin
        .from("vendor_subscriptions")
        .update({ ...check.patch, ...revive, updated_at: new Date().toISOString() })
        .eq("business_id", check.businessId);
      if(body.complimentary===true) change.is("stripe_subscription_id",null).eq("plan_id",existing.plan_id);
      const { data,error }=await change
        .select(SUBSCRIPTION_COLUMNS)
        .single();
      if (error) throw new Error(error.message);
      updated = data;
    } else {
      // A manually granted tier has no Stripe status to be judged by, so the
      // fresh row starts 'active' — resolveBusinessPlan then honours the
      // expiry date when one was set, or the status when open-ended.
      const { data: businessRow } = await admin.from("businesses").select("id").eq("id", check.businessId).maybeSingle();
      if (!businessRow) return NextResponse.json({ error: "Business not found." }, { status: 404 });

      const { data, error } = await admin
        .from("vendor_subscriptions")
        .insert({ business_id: check.businessId, ...check.patch, status: "active" })
        .select(SUBSCRIPTION_COLUMNS)
        .single();
      if (error) throw new Error(error.message);
      updated = data;
    }

    await writeAdminAudit({
      adminUid: adminUser.uid,
      adminEmail: adminUser.email,
      action: "plan.assign",
      targetPath: `vendor_subscriptions/${check.businessId}`,
      diff: {
        businessId:check.businessId, complimentary:body.complimentary===true,
        before: existing
          ? {
              plan_id: existing.plan_id,
              plan_interval: existing.plan_interval,
              plan_expires_at: existing.plan_expires_at,
              status: existing.status,
            }
          : null,
        after: { ...check.patch, status: updated?.status ?? null },
        force: check.force,
      },
    });

    return NextResponse.json({ ok: true, subscription: updated });
  } catch (error: unknown) {
    console.error("admin plan assign error:", error);
    const message = error instanceof Error ? error.message : "Could not update the plan.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
