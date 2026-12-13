import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { publicErrorMessage } from "@/lib/publicError";
import { requireAppCheck, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { UNVERIFIED_LIMITS } from "@/lib/verifyLater";
import { applyUnverifiedJobVisibility } from "@/lib/verifyLaterServer";
import { verifyMessages } from "@/lib/i18n/messages/verify";
import { isLocalContactVerificationBypassEnabled } from "@/lib/localEnvironment";
import { localeFromRequest } from "@/utils/locale";
import { makeT, type TFunction } from "@/lib/i18n/t";
import { jobsMessages } from "@/lib/i18n/messages/jobs";
import {
  JOB_DESCRIPTION_MAX,
  JOB_DESCRIPTION_MIN,
  JOB_MAX_DAYS_AHEAD,
  JOB_MAX_PHOTOS,
  MAX_OPEN_JOBS_PER_CUSTOMER,
  isJobOpen,
  jobExpiresAt,
  londonToday,
  validateJobInput,
  type JobField,
} from "@/lib/jobs";
import { JOB_OWNER_COLUMNS, checkJobDailyCap, jobPhotoFolder, publicJobView } from "@/lib/jobsServer";
import { jobDailyCapResponse, jobDailyLimitFor, jobPostAttemptLimit, jobPostUnverifiedIpLimit } from "@/lib/jobPostLimits";
import { jobDraftToBody, jobDraftVisibleTo } from "@/lib/jobDraft";
import { adoptDraftPhotos, deleteDraftPhotos, findJobDraft, jobDraftPhotoFolder } from "@/lib/jobDraftServer";

/**
 * Turns the visitor's saved job form into a job, once she is signed in.
 *
 * Called automatically by the job form the moment a customer comes back from
 * sign-in or registration: no retyping and no second "Post" tap.
 *
 * The SAME rules as a normal post (POST /api/jobs): customer accounts only,
 * confirmed email, the daily post limit (jobs created, QA C5), validateJobInput (which also keeps
 * posting switched off for Turkey), the open-jobs cap.
 *
 * Exactly one job per draft: the write goes through post_job_from_draft
 * (migration 0042), which locks the draft row and returns the job that already
 * exists if this draft was posted before - a double tap, a second tab or a
 * retry after a lost response all get the same job back. A draft posted by one
 * account is never handed to another.
 *
 * If the draft does not pass validation it is left untouched and the field at
 * fault is named, so the form can show it with everything still filled in.
 */

export const dynamic = "force-dynamic";

type T = TFunction<typeof jobsMessages.en>;

function fieldError(t: T, field: JobField): string {
  switch (field) {
    case "description":
      return t("jobs.api.invalid.description", { min: JOB_DESCRIPTION_MIN, max: JOB_DESCRIPTION_MAX });
    case "when":
      return t("jobs.api.invalid.when", { days: JOB_MAX_DAYS_AHEAD });
    case "photos":
      return t("jobs.api.invalid.photos", { count: JOB_MAX_PHOTOS });
    default:
      return t(`jobs.api.invalid.${field}`);
  }
}

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(jobsMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerUser(request);
    // A real customer ACCOUNT: the role alone can come from sign-up metadata
    // before /api/account/bootstrap has made (or refused) the profile.
    if (user.role !== "customer" || typeof user.profile.id !== "string") return NextResponse.json({ error: t("jobs.api.customersOnly") }, { status: 403 });
    // Verify later: an unverified customer's draft is posted too - held or
    // marked (UNVERIFIED_JOB_VISIBILITY), under tighter limits.
    const unverified = user.verifyLater.unverified;
    if (!user.email_confirmed_at && !unverified && !isLocalContactVerificationBypassEnabled()) {
      return NextResponse.json({ error: t("jobs.api.verifyEmail"), code: "verify_email" }, { status: 403 });
    }

    const admin = getSupabaseAdmin();
    const draft = await findJobDraft(admin, request);
    if (!draft) return NextResponse.json({ error: t("jobs.api.draftMissing"), code: "draft_not_found" }, { status: 404 });
    // r28: a form typed while signed in as another account (handed to this
    // device's draft when that account signed out) is not hers to post.
    if (!jobDraftVisibleTo(draft.payload, user.uid)) return NextResponse.json({ error: t("jobs.api.draftMissing"), code: "draft_not_found" }, { status: 404 });

    // Posted before (double tap, second tab, retry): the same job, to the
    // same customer only. Costs nothing against the daily limit.
    if (draft.jobId) {
      if (draft.postedBy !== user.uid) return NextResponse.json({ error: t("jobs.api.draftMissing"), code: "draft_not_found" }, { status: 404 });
      const { data: existing, error: existingError } = await admin.from("job_posts").select(JOB_OWNER_COLUMNS).eq("id", draft.jobId).eq("customer_id", user.uid).maybeSingle();
      if (existingError) throw new Error(existingError.message);
      if (!existing) return NextResponse.json({ error: t("jobs.api.draftMissing"), code: "draft_not_found" }, { status: 404 });
      return posted(existing as Record<string, unknown>, true);
    }

    // Raw attempts only (a replay above is free); the daily cap below counts
    // jobs actually created (QA C5).
    const attempts = await jobPostAttemptLimit(user.uid, t);
    if (attempts) return attempts;

    const customerFolder = jobPhotoFolder(user.uid);
    const draftFolder = jobDraftPhotoFolder(draft.id);
    const body = jobDraftToBody(draft.payload);
    if (Number.isNaN(body.budgetMinMinor) || Number.isNaN(body.budgetMaxMinor)) {
      return NextResponse.json({ error: fieldError(t, "budget"), field: "budget" }, { status: 400 });
    }

    // Validate everything except the photos first, so a draft that will be
    // refused costs no photo copies and no slot in the daily limit.
    const today = londonToday();
    const precheck = validateJobInput({ ...body, photos: [] }, { today, photoFolder: customerFolder });
    if (!precheck.ok) return NextResponse.json({ error: fieldError(t, precheck.field), field: precheck.field }, { status: 400 });

    // Daily cap on jobs CREATED (QA C5), tighter while unverified (verify
    // later); then, for unverified accounts only, the per-IP cap.
    const dailyLimit = jobDailyLimitFor(unverified);
    const cap = await checkJobDailyCap(admin, user.uid, Date.now(), dailyLimit);
    if (!cap.allowed) return jobDailyCapResponse(cap.retryAtMs, t, locale, dailyLimit);

    const { data: open, error: openError } = await admin.from("job_posts").select("id, status, expires_at").eq("customer_id", user.uid).eq("status", "open");
    if (openError) throw new Error(openError.message);
    const openCount = ((open ?? []) as Record<string, unknown>[]).filter((job) => isJobOpen(job)).length;
    if (openCount >= MAX_OPEN_JOBS_PER_CUSTOMER) {
      return NextResponse.json({ error: t("jobs.api.tooManyOpen", { count: MAX_OPEN_JOBS_PER_CUSTOMER }) }, { status: 409 });
    }
    if (unverified && openCount >= UNVERIFIED_LIMITS.openJobs) {
      return NextResponse.json({ error: makeT(verifyMessages, locale)("api.unverifiedOpenJob"), code: "unverified_open_job" }, { status: 409 });
    }

    // Her photos move into her own folder; the job only ever holds those.
    const photos = await adoptDraftPhotos(draft.payload.photos, draftFolder, customerFolder);
    const checked = validateJobInput({ ...body, photos }, { today, photoFolder: customerFolder });
    if (!checked.ok) return NextResponse.json({ error: fieldError(t, checked.field), field: checked.field }, { status: 400 });
    const input = checked.value;
    if (unverified) {
      const ipLimited = await jobPostUnverifiedIpLimit(request, t);
      if (ipLimited) return ipLimited;
    }

    const { data: created, error } = await admin.rpc("post_job_from_draft", {
      p_draft: draft.id,
      p_customer: user.uid,
      p_job: {
        category: input.category,
        description: input.description,
        country: input.country,
        city: input.city,
        area: input.area ?? "",
        location_type: input.locationType,
        wanted_date: input.wantedDate ?? "",
        time_of_day: input.timeOfDay,
        flexible: input.flexible,
        currency: input.currency,
        budget_min_minor: input.budgetMinMinor === null ? "" : String(input.budgetMinMinor),
        budget_max_minor: input.budgetMaxMinor === null ? "" : String(input.budgetMaxMinor),
        photos: input.photos,
        expires_at: new Date(jobExpiresAt(Date.now(), input.wantedDate)).toISOString(),
      },
    });
    if (error) {
      if (/draft_not_found/.test(error.message)) {
        return NextResponse.json({ error: t("jobs.api.draftMissing"), code: "draft_not_found" }, { status: 404 });
      }
      throw new Error(error.message);
    }
    if (unverified) await applyUnverifiedJobVisibility(admin, String((created as Record<string, unknown>).id));
    // The originals in the draft's folder are no longer needed.
    await deleteDraftPhotos(draft.id);
    return posted(created as Record<string, unknown>, false);
  } catch (error: unknown) {
    console.error("job draft submit error:", error);
    return NextResponse.json({ error: publicErrorMessage(error, t("jobs.api.createFailed"), locale) }, { status: serverErrorStatus(error) });
  }
}

/**
 * The draft's cookie is deliberately NOT cleared here. While it stays, any
 * repeat of this request - a second tab that was a moment behind, a retry
 * after the answer was lost on a bad connection - still finds the posted draft
 * and gets the same job back. Clearing it would turn that repeat into "no
 * draft", which is exactly when a second job could be created. A spent draft
 * is never written to again (saveJobDraft starts a new one for the next form)
 * and is removed by the daily cleanup.
 */
function posted(job: Record<string, unknown>, replay: boolean): NextResponse {
  return NextResponse.json({ job: { ...publicJobView(job), bidCount: 0 }, replay }, { headers: { "Cache-Control": "no-store" } });
}
