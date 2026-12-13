import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { clientIp, enforceDurableRateLimit } from "@/lib/serverAuth";
import { getEmailFrom, getResend } from "@/lib/resendServer";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

// Founding-partner lead capture for the public /partners page. No sign-in:
// visitors arrive from Instagram DMs. Abuse is held back by an IP rate limit,
// a honeypot field and strict field validation. A repeat email updates the
// existing lead instead of creating a duplicate.

const CATEGORIES = new Set(["hair", "nails", "lashes_brows", "makeup", "skin", "massage", "other"]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function clean(value: unknown, max: number): string {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

export async function POST(request: Request) {
  try {
    const raw = await request.json().catch(() => null);
    const body = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;

    // Honeypot: real people never see or fill this field.
    if (clean(body.website, 200)) return NextResponse.json({ ok: true });

    await enforceDurableRateLimit(`partner-lead:${clientIp(request)}`, 8, 60 * 60 * 1000);

    const businessName = clean(body.businessName, 120);
    const contactName = clean(body.contactName, 120);
    const email = clean(body.email, 160).toLowerCase();
    const phone = clean(body.phone, 30);
    const phoneDigits = phone.replace(/\D/g, "");
    const category = clean(body.category, 20);
    const locale = body.locale === "tr" ? "tr" : "en";

    if (!businessName || !contactName || !EMAIL_RE.test(email) || phoneDigits.length < 9 || phoneDigits.length > 15) {
      return NextResponse.json(
        { error: makeT(apiMessages, locale)("partnerLeads.invalid") },
        { status: 400 },
      );
    }

    const row = {
      business_name: businessName,
      contact_name: contactName,
      email,
      phone,
      category: CATEGORIES.has(category) ? category : null,
      ref: clean(body.ref, 60).replace(/^@/, "") || null,
      source: clean(body.source, 40) || "partners_page",
      locale,
      marketing_consent: body.marketingConsent === true,
    };

    const admin = getSupabaseAdmin();
    const { data: existing } = await admin.from("partner_leads").select("id").eq("email", email).limit(1);
    if (existing && existing.length > 0) {
      const { error } = await admin.from("partner_leads").update(row).eq("id", existing[0].id);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await admin.from("partner_leads").insert(row);
      if (error) throw new Error(error.message);
    }

    // Tell the team straight away; a fast follow-up wins the lead. Never block the visitor on it.
    const notify = process.env.PARTNER_LEADS_NOTIFY_EMAIL;
    if (notify) {
      try {
        await getResend().emails.send({
          from: `Turkan Abla <${getEmailFrom()}>`,
          to: notify,
          subject: `New founding partner: ${businessName}`,
          text: [
            `Business: ${businessName}`,
            `Contact: ${contactName}`,
            `Email: ${email}`,
            `WhatsApp: ${phone}`,
            `Category: ${row.category ?? "-"}`,
            `Instagram ref: ${row.ref ? "@" + row.ref : "-"}`,
            `Language: ${locale}`,
            `Marketing consent: ${row.marketing_consent ? "yes" : "no"}`,
          ].join("\n"),
        });
      } catch (error) {
        console.error("[partner-leads] notify failed", error);
      }
    }

    return NextResponse.json({ ok: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "";
    const limited = /too many requests/i.test(message);
    if (!limited) console.error("[partner-leads]", error);
    return NextResponse.json(
      { error: limited ? "Too many requests. Please try again later." : "Something went wrong. Please try again." },
      { status: limited ? 429 : 500 },
    );
  }
}
