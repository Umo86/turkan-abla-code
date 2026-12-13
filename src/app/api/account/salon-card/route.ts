import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { SALON_NOTES_MAX, cleanSalonNotes } from "@/lib/customerCard";
import { UUID_RE, loadOwnCustomerCard } from "@/lib/customerCardServer";

/**
 * The customer's own side of the salon card (src/lib/customerCard.ts).
 *
 * GET  ?businessId=<uuid>  "Preview what salons see": the exact card that
 *      business would get, and the salons she has booked with.
 * PATCH { notes }          her notes for salons; "" deletes them.
 *
 * Customer accounts only, her own row only. Notes live in profiles.extra
 * (salonNotes), which only she and the server can read.
 */
const PRIVATE_HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

export async function GET(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    const user = await requireServerUser(request);
    if (user.role !== "customer") return NextResponse.json({ error: t("salonCard.customerOnly") }, { status: 403, headers: PRIVATE_HEADERS });
    const wanted = new URL(request.url).searchParams.get("businessId");
    const result = await loadOwnCustomerCard(getSupabaseAdmin(), user.uid, wanted && UUID_RE.test(wanted) ? wanted : null);
    return NextResponse.json(result, { headers: PRIVATE_HEADERS });
  } catch (error: unknown) {
    const message = publicErrorMessage(error, t("customerCard.loadFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error), headers: PRIVATE_HEADERS });
  }
}

export async function PATCH(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerUser(request);
    if (user.role !== "customer") return NextResponse.json({ error: t("salonCard.customerOnly") }, { status: 403, headers: PRIVATE_HEADERS });
    // The same durable limit as the other profile writes (/api/account/profile).
    await enforceDurableRateLimit(`salon-notes:${user.uid}`, 60, 60 * 60 * 1000);
    const body = (await request.json().catch(() => ({}))) as { notes?: unknown };
    const notes = cleanSalonNotes(body.notes);
    if (!notes.ok) {
      const error = notes.error === "too_long" ? t("salonCard.notesTooLong", { max: SALON_NOTES_MAX }) : t("salonCard.notesInvalid");
      return NextResponse.json({ error, code: notes.error }, { status: 400, headers: PRIVATE_HEADERS });
    }
    const admin = getSupabaseAdmin();
    const { data: current, error: readError } = await admin.from("profiles").select("extra").eq("id", user.uid).maybeSingle();
    if (readError) throw new Error(readError.message);
    const extra = { ...((current?.extra && typeof current.extra === "object" ? current.extra : {}) as Record<string, unknown>) };
    // Deleting removes the key itself - nothing of the old text is kept.
    if (notes.value) {
      extra.salonNotes = notes.value;
      extra.salonNotesUpdatedAt = Date.now();
    } else {
      delete extra.salonNotes;
      delete extra.salonNotesUpdatedAt;
    }
    const { error } = await admin.from("profiles").update({ extra }).eq("id", user.uid);
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true, notes: notes.value }, { headers: PRIVATE_HEADERS });
  } catch (error: unknown) {
    const message = publicErrorMessage(error, t("salonCard.saveFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error), headers: PRIVATE_HEADERS });
  }
}
