import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";

/**
 * Ops panel for the Audit & Ops tab.
 *
 * GET  — the two health signals that already exist without adding any storage:
 *        Stripe webhook deliveries that errored (stripe_webhook_events.error)
 *        and the most recent deliveries as a liveness check.
 * POST — { job: "reminders" | "nurture" | "quiet-deals" | "expire-pending" }: triggers a cron sweep by fetching
 *        the app's own /api/cron/<job> with the CRON_SECRET bearer, exactly as
 *        Vercel Cron would, and returns the sweep's JSON verbatim. That JSON is
 *        the only place sweep results exist — deliberately no persistence.
 */

const JOBS = new Set(["reminders", "nurture", "quiet-deals", "expire-pending"]);

export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);

    const admin = getSupabaseAdmin();
    const [errorsRes, recentRes] = await Promise.all([
      admin
        .from("stripe_webhook_events")
        .select("id, type, received_at, processed_at, error")
        .not("error", "is", null)
        .order("received_at", { ascending: false })
        .limit(50),
      admin
        .from("stripe_webhook_events")
        .select("id, type, received_at, processed_at")
        .order("received_at", { ascending: false })
        .limit(20),
    ]);
    if (errorsRes.error) throw new Error(errorsRes.error.message);
    if (recentRes.error) throw new Error(recentRes.error.message);

    return NextResponse.json({
      webhookErrors: (errorsRes.data ?? []).map((row) => ({
        id: String(row.id),
        type: String(row.type ?? ""),
        receivedAt: row.received_at ?? null,
        processedAt: row.processed_at ?? null,
        error: String(row.error ?? ""),
      })),
      webhookRecent: (recentRes.data ?? []).map((row) => ({
        id: String(row.id),
        type: String(row.type ?? ""),
        receivedAt: row.received_at ?? null,
        processedAt: row.processed_at ?? null,
      })),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not load ops data.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function POST(request: Request) {
  try {
    await requireAppCheck(request);
    const adminUser = await requireAdmin(request);

    const body = (await request.json()) as Record<string, unknown>;
    const job = typeof body.job === "string" ? body.job : "";
    if (!JOBS.has(job)) {
      return NextResponse.json({ error: "Unknown job." }, { status: 400 });
    }

    const secret = process.env.CRON_SECRET;
    if (!secret) {
      return NextResponse.json({ error: "CRON_SECRET is not configured on this deployment." }, { status: 500 });
    }

    // Same base-URL resolution the other server-side self-calls use, falling
    // back to the request's own origin for local runs.
    const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin;
    const response = await fetch(`${origin}/api/cron/${job}`, {
      headers: { Authorization: `Bearer ${secret}` },
      cache: "no-store",
    });
    const result = await response.json().catch(() => ({}));

    await writeAdminAudit({
      adminUid: adminUser.uid,
      adminEmail: adminUser.email,
      action: "cron.trigger",
      targetPath: `cron/${job}`,
      diff: { job, status: response.status },
    });

    // Passthrough: the sweep's own JSON, plus the HTTP status it answered with.
    return NextResponse.json({ ok: response.ok, status: response.status, result });
  } catch (error: unknown) {
    console.error("admin cron trigger error:", error);
    const message = error instanceof Error ? error.message : "Could not trigger the job.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
