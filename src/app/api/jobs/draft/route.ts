import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { publicErrorMessage } from "@/lib/publicError";
import { clientIp, enforceDurableRateLimit, requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { jobsMessages } from "@/lib/i18n/messages/jobs";
import { isEmptyJobDraft, jobDraftVisibleTo, sanitizeJobDraft } from "@/lib/jobDraft";
import { verifySupabaseAccessToken } from "@/lib/supabaseServerAuth";
import { clearedDraftCookie, deleteDraftPhotos, draftCookie, draftTokenFrom, findJobDraft, saveJobDraft } from "@/lib/jobDraftServer";

/**
 * The visitor's own unposted job form.
 *
 *   GET     her draft (or null) - restores the form on a reload, the back
 *           button or after the sign-in round trip
 *   PUT     save the form as typed (autosave while signed out, and on submit)
 *   DELETE  discard it
 *
 * No account is needed: that is the point. The draft is found ONLY from the
 * random token in an httpOnly cookie (never from a URL or a request body), so
 * one visitor can never read or overwrite another's draft. Nothing here
 * creates a job - that is POST /api/jobs/draft/submit, which requires a
 * signed-in customer.
 */

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(jobsMessages, locale);
  try {
    await requireAppCheck(request);
    if (!draftTokenFrom(request)) return NextResponse.json({ draft: null }, { headers: NO_STORE });
    await enforceDurableRateLimit(`job-draft-read:${clientIp(request)}`, 240, 60 * 60 * 1000);
    const draft = await findJobDraft(getSupabaseAdmin(), request);
    // A draft that already became a job has nothing left to restore.
    if (!draft || draft.jobId) return NextResponse.json({ draft: null }, { headers: NO_STORE });
    // A form typed while signed in as an account (r28 ownerId, handed to this
    // device's draft when she signed out) is sent only to that account: the
    // next person on the device got its text and photos in this answer even
    // though the form no longer showed them (final check r28). A form typed
    // signed out has no owner and is sent as before.
    if (draft.payload?.ownerId) {
      const viewer = await verifySupabaseAccessToken(request.headers.get("authorization")).then((user) => user.id).catch(() => null);
      if (!jobDraftVisibleTo(draft.payload, viewer)) return NextResponse.json({ draft: null }, { headers: NO_STORE });
    }
    return NextResponse.json({ draft: draft.payload }, { headers: NO_STORE });
  } catch (error: unknown) {
    return NextResponse.json({ error: publicErrorMessage(error, t("jobs.api.loadFailed"), locale) }, { status: serverErrorStatus(error), headers: NO_STORE });
  }
}

export async function PUT(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(jobsMessages, locale);
  try {
    await requireAppCheck(request);
    const ip = clientIp(request);
    await enforceDurableRateLimit(`job-draft-save:${ip}`, 240, 60 * 60 * 1000);
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const payload = sanitizeJobDraft(body?.draft);
    const admin = getSupabaseAdmin();
    // An empty form never STARTS a draft (no row, no cookie for a page view).
    if (isEmptyJobDraft(payload) && !draftTokenFrom(request)) {
      return NextResponse.json({ saved: false }, { headers: NO_STORE });
    }
    // New drafts are rationed per address, so the table cannot be filled.
    if (!(await findJobDraft(admin, request))) {
      await enforceDurableRateLimit(`job-draft-new:${ip}`, 30, 24 * 60 * 60 * 1000);
    }
    const { newToken } = await saveJobDraft(admin, request, payload);
    const response = NextResponse.json({ saved: true }, { headers: NO_STORE });
    // Re-sent on every save, so the cookie lives as long as the draft row
    // (7 days after the LAST save), not 7 days after the first.
    const token = newToken || draftTokenFrom(request);
    if (token) response.headers.append("Set-Cookie", draftCookie(token));
    return response;
  } catch (error: unknown) {
    return NextResponse.json({ error: publicErrorMessage(error, t("jobs.api.draftSaveFailed"), locale) }, { status: serverErrorStatus(error), headers: NO_STORE });
  }
}

export async function DELETE(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(jobsMessages, locale);
  try {
    await requireAppCheck(request);
    await enforceDurableRateLimit(`job-draft-save:${clientIp(request)}`, 240, 60 * 60 * 1000);
    const admin = getSupabaseAdmin();
    const draft = await findJobDraft(admin, request);
    if (draft && !draft.jobId) {
      await deleteDraftPhotos(draft.id);
      const { error } = await admin.from("job_drafts").delete().eq("id", draft.id).is("job_id", null);
      if (error) throw new Error(error.message);
    }
    const response = NextResponse.json({ success: true }, { headers: NO_STORE });
    response.headers.append("Set-Cookie", clearedDraftCookie());
    return response;
  } catch (error: unknown) {
    return NextResponse.json({ error: publicErrorMessage(error, t("jobs.api.draftSaveFailed"), locale) }, { status: serverErrorStatus(error), headers: NO_STORE });
  }
}
