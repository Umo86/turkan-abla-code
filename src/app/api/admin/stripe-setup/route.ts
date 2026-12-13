import { NextResponse } from "next/server";
import { requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";
import { listSetupRequests, markSetupRequest } from "@/lib/stripeSetupServiceServer";

/**
 * r58: paid "We set up Stripe for you" requests for the admin panel (/gs):
 * GET lists them; PATCH { id, status: "open" | "done" } marks one (audited).
 */
export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);
    return NextResponse.json({ requests: await listSetupRequests() });
  } catch (error: unknown) {
    return NextResponse.json({ error: "Could not load set-up requests." }, { status: serverErrorStatus(error) });
  }
}

export async function PATCH(request: Request) {
  try {
    await requireAppCheck(request);
    const adminUser = await requireAdmin(request);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const id = typeof body.id === "string" && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : "";
    const status = body.status === "done" ? "done" : body.status === "open" ? "open" : null;
    if (!id || !status) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    const changed = await markSetupRequest(id, status, adminUser.uid);
    if (!changed) return NextResponse.json({ error: "Not found." }, { status: 404 });
    await writeAdminAudit({ adminUid: adminUser.uid, adminEmail: adminUser.email, action: "stripe_setup.status", targetPath: `stripe_setup_requests/${id}`, diff: { status } });
    return NextResponse.json({ ok: true });
  } catch (error: unknown) {
    return NextResponse.json({ error: "Could not update the request." }, { status: serverErrorStatus(error) });
  }
}
