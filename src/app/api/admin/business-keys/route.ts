import { NextResponse } from "next/server";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  enforceDurableRateLimit,
  requireAppCheck,
  serverErrorStatus,
} from "@/lib/serverAuth";
import { isUuid } from "@/lib/commerceRows";
import { OwnKeysError } from "@/lib/businessStripeKeys";
import {
  ownKeysStatus,
  saveOwnKeys,
  removeOwnKeys,
} from "@/lib/businessStripeKeysServer";

function reply(value: object, status = 200) {
  return NextResponse.json(value, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
async function business(id: string) {
  if (!id || !isUuid(id)) return null;
  const { data, error } = await getSupabaseAdmin()
    .from("businesses")
    .select("id,matching_profile")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("Lookup failed");
  return data;
}
async function details(id: string) {
  const status = await ownKeysStatus(id);
  let publishableKey = "";
  if (status.connected && status.available) {
    const { data, error } = await getSupabaseAdmin()
      .from("business_stripe_keys")
      .select("publishable_key")
      .eq("business_id", id)
      .maybeSingle();
    if (error) throw new Error("Lookup failed");
    const pk = String(data?.publishable_key || "");
    if (/^pk_(live|test)_[a-zA-Z0-9]+$/.test(pk)) publishableKey = pk;
  }
  return reply({ status, publishableKey });
}
export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);
    const id = new URL(request.url).searchParams.get("businessId") || "";
    if (!(await business(id))) return reply({ error: "missing" }, 404);
    return await details(id);
  } catch (e) {
    return reply({ error: "unavailable" }, serverErrorStatus(e));
  }
}
export async function POST(request: Request) {
  try {
    await requireAppCheck(request);
    const actor = await requireAdmin(request);
    const body = await request.json();
    const id = String(body.businessId || "");
    if (body.confirm !== true || !["save", "remove"].includes(body.action))
      return reply({ error: "confirm" }, 400);
    const target = await business(id);
    if (!target) return reply({ error: "missing" }, 404);
    await enforceDurableRateLimit("own-stripe-keys:" + id, 10, 3600000);
    const previous = await ownKeysStatus(id);
    if (
      (previous.accountId || null) !== (body.accountId || null) ||
      (previous.last4 || null) !== (body.last4 || null)
    )
      return reply({ error: "changed" }, 409);
    if (body.action === "remove") {
      if (!previous.connected) return reply({ error: "missing" }, 404);
      const removed = await removeOwnKeys(id);
      await writeAdminAudit({
        adminUid: actor.uid,
        adminEmail: actor.email,
        action: "admin.business_keys.removed",
        targetPath: "businesses/" + id,
        diff: {
          accountId: previous.accountId,
          webhookDeleted: removed.webhookDeleted,
        },
      });
      return reply({ removed: true, webhookDeleted: removed.webhookDeleted });
    }
    const status = await saveOwnKeys({
      businessId: id,
      businessCountry: (
        target.matching_profile as Record<string, unknown> | null
      )?.country,
      secretKey: body.secretKey,
      publishableKey: body.publishableKey,
      actorId: actor.uid,
      origin: new URL(request.url).origin,
    });
    await writeAdminAudit({
      adminUid: actor.uid,
      adminEmail: actor.email,
      action: "admin.business_keys.saved",
      targetPath: "businesses/" + id,
      diff: {
        accountId: status.accountId,
        mode: status.mode,
        last4: status.last4,
      },
    });
    return reply({ saved: true });
  } catch (e) {
    return e instanceof OwnKeysError
      ? reply({ error: e.code }, 400)
      : reply({ error: "unavailable" }, serverErrorStatus(e));
  }
}
