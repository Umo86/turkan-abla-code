import {
  requireAppCheck,
  serverErrorStatus,
  enforceDurableRateLimit,
} from "@/lib/serverAuth";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";
import { isUuid, rowToOrder } from "@/lib/commerceRows";
import {
  newBookingEmailPayload,
  mayMessageBookingContact,
} from "@/lib/bookingServer";
import {
  sendBookingConfirmationEmail,
  sendBusinessBookingNotification,
} from "@/lib/bookingEmails";
import { emailShopReceipt } from "@/lib/shopReceipt";
const reply = (data: object, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    const admin = await requireAdmin(request);
    const p = new URL(request.url).searchParams,
      id = p.get("businessId") || "",
      section = p.get("section");
    if (!isUuid(id)) return reply({ error: "Invalid account" }, 400);
    const db = getSupabaseAdmin();
    if (section === "activity")
      return reply({
        rows: await db.sql(
          `select actor_email,action,created_at,target from public.admin_audit_log
 where target in ('vendor_subscriptions/'||$1::text,'profiles/'||$1::text,'businesses/'||$1::text) or detail->>'businessId'=$1::text or target like 'businesses/'||$1::text||'/%'
 order by created_at desc limit 100`,
          [id],
        ),
      });
    if (section === "emails")
      return reply({
        rows: await db.sql(
          "select kind,source_id,failed_at,attempts,claimed_at from public.failed_notifications where business_id=$1::uuid order by failed_at desc limit 100",
          [id],
        ),
      });
    if (section === "access") {
      const [row] = await db.sql(
        "select coalesce(extra->>'isBanned','false')='true' as suspended,is_admin from public.profiles where id=$1::uuid",
        [id],
      );
      return row
        ? reply({
            suspended: row.suspended,
            protected: row.is_admin || admin.uid === id,
          })
        : reply({ error: "Missing account" }, 404);
    }
    if (section === "owner") {
      const rows = await db.sql(
        `select date_str,time_str,service_name,staff_name,customer_name,status from public.bookings where business_id=$1::uuid and start_ms >= $2::bigint and status in ('booked','confirmed') order by start_ms limit 50`,
        [id, Date.now()],
      );
      await writeAdminAudit({
        adminUid: admin.uid,
        adminEmail: admin.email,
        action: "owner.preview",
        targetPath: "businesses/" + id,
      });
      return reply({ rows });
    }
    return reply({ error: "Invalid section" }, 400);
  } catch (e) {
    return reply({ error: "Unavailable" }, serverErrorStatus(e));
  }
}
export async function POST(request: Request) {
  try {
    await requireAppCheck(request);
    const admin = await requireAdmin(request);
    const {
      businessId: id,
      action,
      sourceId,
      kind,
      confirm,
      reason,
    } = await request.json();
    if (!isUuid(id) || confirm !== true)
      return reply({ error: "Confirmation required" }, 400);
    const db = getSupabaseAdmin(),
      audit = (name: string, diff: Record<string, unknown>) =>
        writeAdminAudit({
          adminUid: admin.uid,
          adminEmail: admin.email,
          action: name,
          targetPath: "businesses/" + id,
          diff,
        });
    if (action === "suspend" || action === "restore") {
      if (
        id === admin.uid ||
        typeof reason !== "string" ||
        reason.trim().length < 3 ||
        reason.length > 300
      )
        return reply({ error: "Invalid change" }, 400);
      const suspend = action === "suspend";
      const [changed] = await db.sql(
        `with changed as (
 update public.profiles p set extra=coalesce(p.extra,'{}'::jsonb)||jsonb_build_object('isBanned',$2::boolean)
 where p.id=$1::uuid and p.is_admin is not true and coalesce(p.extra->>'isBanned','false')<>$2::boolean::text
 and exists(select 1 from public.businesses b where b.id=p.id) returning p.id
 ), hidden as (update public.businesses b set listing_status='suspended',trust_state='suspended' from changed c where b.id=c.id and $2::boolean returning b.id)
 select id from changed`,
        [id, suspend],
      );
      if (!changed)
        return reply({ error: "Protected or changed account" }, 409);
      await audit("account." + action, { reason: reason.trim() });
      return reply({ ok: true });
    }
    if (
      action !== "retry" ||
      !isUuid(sourceId) ||
      !["confirmation", "business", "receipt"].includes(kind)
    )
      return reply({ error: "Invalid retry" }, 400);
    await enforceDurableRateLimit("admin-retry:" + admin.uid, 30, 3600000);
    const params = [id, sourceId, kind];
    const [claim] = await db.sql(
      `update public.failed_notifications set claimed_at=now(),attempts=attempts+1 where business_id=$1::uuid and source_id=$2::uuid and kind=$3 and (claimed_at is null or claimed_at<now()-interval '10 minutes') and attempts<5 returning attempts`,
      params,
    );
    if (!claim) return reply({ error: "Check retry status" }, 409);
    let sent = false;
    try {
      if (kind === "receipt") {
        const [order] = await db.sql(
          "select * from public.orders where business_id=$1::uuid and id=$2::uuid and payment_status='paid' and reservation_status='fulfilled' and order_status<>'cancelled'",
          [id, sourceId],
        );
        if (order)
          sent =
            !!(order.extra as Record<string, unknown>)?.receiptSent ||
            !!(await emailShopReceipt(rowToOrder(order)));
      } else {
        const [booking] = await db.sql(
          "select * from public.bookings where business_id=$1::uuid and id=$2::uuid and start_ms>$3::bigint and status in ('booked','confirmed')",
          [id, sourceId, Date.now()],
        );
        if (booking) {
          const payload = newBookingEmailPayload(booking);
          if (kind === "business")
            sent = (await sendBusinessBookingNotification(payload, "created"))
              .sent;
          else if (await mayMessageBookingContact(db, booking))
            sent = (await sendBookingConfirmationEmail(payload)).sent;
        }
      }
    } catch {
      sent = false;
    }
    if (sent)
      await db.sql(
        "delete from public.failed_notifications where business_id=$1::uuid and source_id=$2::uuid and kind=$3 and attempts=$4::int",
        [...params, claim.attempts],
      );
    await audit(sent ? "email.accepted" : "email.retry_failed", {
      kind,
      sourceId,
    });
    return sent ? reply({ ok: true }) : reply({ error: "Not sent" }, 422);
  } catch (e) {
    return reply({ error: "Unavailable" }, serverErrorStatus(e));
  }
}
