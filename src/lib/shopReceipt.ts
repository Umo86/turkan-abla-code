import "server-only";
import React from "react";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { getEmailFrom, getResend } from "@/lib/resendServer";
import { isLocalContactVerificationBypassEnabled } from "@/lib/localEnvironment";
import { LifecycleEmail } from "@/emails/LifecycleEmail";
import { emailOrigin, type Seller } from "@/emails/theme";
import { formatMoney } from "@/lib/i18n/format";
import type { Order } from "@/lib/commerceTypes";
import { isUuid } from "@/lib/commerceRows";

export async function sellerIdentity(
  id: string,
  name: string,
): Promise<Seller> {
  if (!isUuid(id)) return { name };
  try {
    const rows = await getSupabaseAdmin().sql(
      "select nullif(trim(logo),'') is not null as has_logo from public.businesses where id = $1::uuid",
      [id],
    );
    if (rows[0]?.has_logo)
      return { name, logo: emailOrigin + "/api/businesses/" + id + "/logo" };
  } catch {
    /* Name remains visible even if the image is unavailable. */
  }
  return { name };
}

// One receipt per fulfilled order, independent of gift-code delivery to a recipient.
export async function emailShopReceipt(order: Order) {
  if (
    isLocalContactVerificationBypassEnabled() ||
    order.paymentStatus !== "paid" ||
    !order.lines.length
  )
    return;
  const admin = getSupabaseAdmin();
  const claim = Date.now();
  const [buyer] = await admin.sql(
    `update public.orders o set extra = coalesce(o.extra,'{}'::jsonb) || jsonb_build_object('receiptClaim', $2::bigint)
      from public.profiles p, public.businesses b
      where o.id=$1::uuid and p.id=o.customer_id and b.id=o.business_id
        and p.email_verified=true and nullif(trim(p.email),'') is not null
        and o.order_status <> 'cancelled' and o.payment_status='paid' and o.reservation_status='fulfilled'
        and o.extra->>'receiptSent' is null and coalesce((o.extra->>'receiptClaim')::bigint,0)<$2::bigint-600000
      returning p.email, p.display_name, p.extra->>'locale' as locale, b.business_name, b.company_name`,
    [order.id, claim],
  );
  if (!buyer) return;
  const name = String(
    buyer.business_name || buyer.company_name || "Turkan Abla",
  );
  const tr = buyer.locale === "tr";
  const heading = tr ? "Sipariş makbuzunuz" : "Your order receipt";
  const q = order.quote;
  const money = (amount: number) => formatMoney(amount, q.currency);
  const details = order.lines.map((line) => ({
    label: line.name + " × " + line.quantity,
    value: money(line.totalMinor),
  }));
  details.push({
    label: tr ? "Ara toplam" : "Subtotal",
    value: money(q.subtotalMinor),
  });
  if (q.benefitMinor)
    details.push({
      label: tr ? "İndirim veya bakiye" : "Discount or credit",
      value: "−" + money(q.benefitMinor),
    });
  if (q.shippingMinor)
    details.push({
      label: tr ? "Kargo" : "Shipping",
      value: money(q.shippingMinor),
    });
  details.push({
    label: tr ? "Ödenen tutar" : "Amount paid",
    value: money(q.totalMinor),
  });
  const result = await getResend().emails.send(
    {
      from: `Turkan Abla <${getEmailFrom()}>`,
      to: [String(buyer.email)],
      subject: heading + " · " + name,
      react: React.createElement(LifecycleEmail, {
        seller: await sellerIdentity(order.businessId, name),
        locale: tr ? "tr" : "en",
        heroImage: "",
        previewText: heading + " · " + money(q.totalMinor),
        heading,
        eyebrow: tr ? "Satın alma" : "Purchase",
        greetingName: String(buyer.display_name || "").trim() || undefined,
        intro: tr
          ? "Siparişiniz için teşekkürler."
          : "Thank you for your order.",
        detailsTitle:
          (tr ? "Sipariş " : "Order ") + order.id.slice(0, 8).toUpperCase(),
        details,
        ctaUrl: emailOrigin + "/customer/dashboard",
        ctaLabel: tr ? "Hesabım" : "View my account",
      }),
    },
    { idempotencyKey: "shop-receipt-" + order.id },
  );
  if (!result.data?.id || result.error) throw new Error("Receipt not accepted");
  await admin.sql(
    `update public.orders set extra = extra || '{"receiptSent":true}'::jsonb
    where id=$1::uuid and (extra->>'receiptClaim')::bigint=$2::bigint`,
    [order.id, claim],
  );
  return true;
}
