"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ImagePlus, Loader2, Lock, X } from "lucide-react";
import { useLocale } from "@/context/LocaleContext";
import { useDelight } from "@/context/DelightContext";
import { useSupabaseUser } from "@/hooks/useSupabaseUser";
import { currencyForCountry, currencySymbol } from "@/lib/markets";
import { listAreas, listCities } from "@/lib/locations";
import { JOBS_ENABLED_COUNTRIES, JOB_CATEGORIES, JOB_DESCRIPTION_MAX, JOB_DESCRIPTION_MIN, JOB_MAX_DAYS_AHEAD, JOB_MAX_PHOTOS, addDays, jobsEnabledIn, listJobInputProblems, londonToday, type JobField, type TimeOfDay } from "@/lib/jobs";
import { JobPhotoUploadError, uploadJobPhoto } from "@/lib/jobPhotos";
import { errorText, jobsFetch } from "@/lib/jobsClient";
import { JOB_FORM_POST_PATH, emptyDraft, isEmptyJobDraft, jobDraftOwnedBy, jobDraftToBody, jobDraftVisibleTo, type JobDraft } from "@/lib/jobDraft";
import {
  claimLocalJobPost,
  clearJobPostPending,
  clearLocalJobDraft,
  fetchServerJobDraft,
  isJobPostPending,
  markJobPostPending,
  readLocalJobDraft,
  saveServerJobDraft,
  submitServerJobDraft,
  writeLocalJobDraft,
} from "@/lib/jobDraftClient";
import { categoryLabel, useJobsT } from "@/components/jobs/JobPieces";

export { JOB_FORM_PATH, emptyDraft, type JobDraft } from "@/lib/jobDraft";
export { JOB_DRAFT_KEY } from "@/lib/jobDraftClient";

/** A draft saved for a country where jobs are now switched off starts over on the default. */
function usable(draft: JobDraft): JobDraft {
  return jobsEnabledIn(draft.country) ? draft : { ...draft, country: "GB", city: "", area: "" };
}

/** Which input a server (or pre-check) field error belongs to. */
/** Which validation problems an edit to a draft key can fix. */
const DRAFT_KEY_FIELDS: Partial<Record<keyof JobDraft, JobField[]>> = {
  category: ["category"],
  description: ["description"],
  flexible: ["when", "timeOfDay"],
  wantedDate: ["when"],
  timeOfDay: ["timeOfDay"],
  country: ["country", "countryUnavailable", "city"],
  city: ["city", "countryUnavailable"],
  area: ["area"],
  locationType: ["locationType"],
  budgetMin: ["budget"],
  budgetMax: ["budget"],
  photos: ["photos"],
};

const FIELD_ELEMENT: Partial<Record<JobField, string>> = {
  category: "job-service",
  description: "job-description",
  when: "job-date",
  timeOfDay: "job-tod",
  country: "job-country",
  countryUnavailable: "job-country",
  city: "job-city",
  area: "job-area",
  budget: "job-budgetMin",
};

const fieldClass =
  "mt-1 block min-h-[44px] w-full rounded-xl border border-gray-300 bg-white px-3 text-base text-gray-900 focus:border-black focus:outline-none focus:ring-2 focus:ring-accent";
const labelClass = "block text-sm font-semibold text-gray-900";

function Segmented<V extends string>({ value, options, onChange, name }: { value: V; options: { value: V; label: string }[]; onChange: (value: V) => void; name: string }) {
  return (
    <div role="radiogroup" aria-label={name} className="mt-1 grid grid-cols-2 gap-2">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={`min-h-[44px] rounded-xl border px-3 text-sm font-semibold transition ${
            value === option.value ? "border-black bg-black text-accent" : "border-gray-300 bg-white text-gray-800 hover:border-black"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The one-screen job form. Nothing typed here is ever lost:
 *
 *  - it works signed out, and saves as she types (localStorage at once, and
 *    the server draft behind an httpOnly cookie a moment later);
 *  - pressing "Post" while signed out saves the draft and sends her to sign in
 *    or create an account; when she comes back signed in (`autoPost`), the job
 *    is created from the draft straight away - no retyping, no second tap;
 *  - if that draft is refused, she is back on this form with everything still
 *    filled in and the field at fault marked.
 *
 * `previewSignedIn` is only for the screenshot preview page.
 */
export default function JobForm({ initialCategory, previewSignedIn, autoPost = false }: { initialCategory?: string; previewSignedIn?: boolean; autoPost?: boolean }) {
  const t = useJobsT();
  const { locale } = useLocale();
  const router = useRouter();
  const { celebrate } = useDelight();
  const { user, loading } = useSupabaseUser();
  const signedIn = previewSignedIn ?? Boolean(user);
  const preview = previewSignedIn !== undefined;
  const [draft, setDraft] = useState<JobDraft>(() => emptyDraft("GB", initialCategory && JOB_CATEGORIES.includes(initialCategory) ? initialCategory : ""));
  const [restored, setRestored] = useState(false);
  const [error, setError] = useState("");
  // Every field at fault, marked at once (QA C5: one error per press used up
  // the daily posting limit). The alert lists each message when there are several.
  const [errorFields, setErrorFields] = useState<JobField[]>([]);
  const [errorList, setErrorList] = useState<string[]>([]);
  const setErrorField = (field: JobField | null) => { setErrorFields(field ? [field] : []); setErrorList([]); };
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  // "Posting your job…" while the saved draft is turned into a job after sign-in.
  const [autoPosting, setAutoPosting] = useState(false);
  // The small "Saved" reassurance for a signed-out visitor.
  const [savedAt, setSavedAt] = useState(0);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const autoPostStarted = useRef(false);

  // Restore once, after mount (storage is browser-only): this device's copy
  // first, otherwise the server draft (a cleared or private-mode localStorage).
  //
  // r28: only a draft this viewer may see is restored - one typed while
  // signed out (no owner) follows her through sign-in and registration; one
  // typed while signed in as another account is never shown. Waits until it
  // is known who is signed in, and starts again (empty) if that changes while
  // the form is open.
  const viewerId = preview ? null : user?.id ?? null;
  const restoredFor = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!preview && loading) return;
    if (restoredFor.current !== undefined && restoredFor.current === viewerId) return;
    const switched = restoredFor.current !== undefined;
    restoredFor.current = viewerId;
    let cancelled = false;
    if (switched) {
      setRestored(false);
      setDraft(emptyDraft("GB", initialCategory && JOB_CATEGORIES.includes(initialCategory) ? initialCategory : ""));
    }
    void (async () => {
      const localCopy = preview ? null : readLocalJobDraft();
      const local = localCopy && jobDraftVisibleTo(localCopy, viewerId) ? localCopy : null;
      const serverCopy = local && !isEmptyJobDraft(local) ? null : preview ? null : await fetchServerJobDraft();
      const saved = local && !isEmptyJobDraft(local) ? local : serverCopy && jobDraftVisibleTo(serverCopy, viewerId) ? serverCopy : null;
      if (cancelled) return;
      if (saved) setDraft((current) => usable({ ...saved, category: saved.category || current.category }));
      setRestored(true);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, viewerId, preview]);

  // Autosave. localStorage on every change; the server draft shortly after she
  // stops typing, while signed out (signed in, the form posts directly).
  useEffect(() => {
    if (!restored || preview || loading) return;
    // Typed while signed in, the form is hers alone (see above).
    writeLocalJobDraft(jobDraftOwnedBy(draft, user?.id));
    if (signedIn || loading || isEmptyJobDraft(draft)) return;
    const timer = window.setTimeout(() => {
      void saveServerJobDraft(draft).then((ok) => { if (ok) setSavedAt(Date.now()); });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [draft, restored, preview, signedIn, loading, user?.id]);

  const update = <K extends keyof JobDraft>(key: K, value: JobDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    // She is fixing it: the message about the old value goes. With several
    // problems marked, only the ones about this field go.
    const fixed: JobField[] = DRAFT_KEY_FIELDS[key] ?? [];
    if (errorFields.length > 1) {
      const remaining = errorFields.filter((f) => !fixed.includes(f));
      if (remaining.length !== errorFields.length) {
        setErrorFields(remaining);
        const messages = remaining.map((f) => fieldMessage(f));
        setErrorList(messages.length > 1 ? messages : []);
        setError(messages.length === 1 ? messages[0] : messages.length > 1 ? t("jobs.form.fixAll") : "");
      }
      return;
    }
    setErrorField(null);
    setError("");
  };

  /** Shows a problem next to the field it is about, and brings it into view. */
  const showFieldError = useCallback((message: string, field: JobField | null) => {
    setError(message);
    setErrorField(field);
    const id = field ? FIELD_ELEMENT[field] : undefined;
    requestAnimationFrame(() => (id ? document.getElementById(id) : document.querySelector("[data-job-error]"))?.scrollIntoView({ behavior: "smooth", block: "center" }));
  }, []);

  const fieldMessage = useCallback((field: JobField): string => {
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
  }, [t]);

  const finish = useCallback((jobId: string | undefined, photosDropped = 0, held = false) => {
    clearLocalJobDraft();
    // Both success paths (a signed-in post, and the saved draft posted after
    // sign-in) end here, and only once the server has returned the created
    // job. The milestone is keyed on the job id, so a replayed submit, the
    // `?posted=1` landing or a reload never shows it a second time. The
    // provider lives in the root layout, so it carries across this
    // client-side navigation.
    // Verify later: a HELD job (her email is not confirmed yet) is not live, so
    // no "your request is live" moment here - the job page says "Posted -
    // confirm your email"; the moment fires when it is released
    // (UnverifiedEmailBanner, on confirmation).
    if (jobId && !held) celebrate("job_posted", { once: `job_posted:${jobId}` });
    // `posted=1` only switches on the success message; it carries no details.
    // `readd=N`: N photos could not come with it (see postDirect).
    const extra = photosDropped > 0 ? `&readd=${photosDropped}` : "";
    router.replace(jobId ? `/customer/jobs/${encodeURIComponent(jobId)}?posted=1${extra}` : "/customer/jobs");
  }, [router, celebrate]);

  /** Signed in, straight to the jobs API (the form as it stands). */
  const postDirect = useCallback(async (current: JobDraft): Promise<"done" | "signedOut" | "failed"> => {
    const body = jobDraftToBody(current);
    if (Number.isNaN(body.budgetMinMinor) || Number.isNaN(body.budgetMaxMinor)) {
      showFieldError(t("jobs.api.invalid.budget"), "budget");
      return "failed";
    }
    let result = await jobsFetch("/api/jobs", { method: "POST", body });
    if (result.status === 401) return "signedOut";
    // The copy on this device may name photos uploaded while signed out, which
    // live in a server draft that is gone (that is why this path runs). Post
    // the job without them rather than refusing it, and say how many to re-add.
    let dropped = 0;
    if (!result.ok && result.data.field === "photos" && current.photos.length > 0) {
      dropped = current.photos.length;
      result = await jobsFetch("/api/jobs", { method: "POST", body: { ...body, photos: [] } });
      if (result.status === 401) return "signedOut";
    }
    if (!result.ok) {
      const field = typeof result.data.field === "string" ? (result.data.field as JobField) : null;
      showFieldError(errorText(result.data, t("jobs.api.createFailed")), field);
      return "failed";
    }
    const created = result.data.job as { id?: string; held?: boolean } | undefined;
    finish(created?.id, dropped, created?.held === true);
    return "done";
  }, [finish, showFieldError, t]);

  /** Not signed in (or the session ran out): keep everything, then sign in. */
  const saveAndSignIn = useCallback(async (current: JobDraft) => {
    writeLocalJobDraft(current);
    // Best effort: localStorage already has it, and the form posts from that
    // copy if the server draft could not be saved.
    await saveServerJobDraft(current);
    markJobPostPending();
    router.push(`/customer?redirect=${encodeURIComponent(JOB_FORM_POST_PATH)}`);
  }, [router]);

  // Back from sign-in or registration with a job waiting: post it now. Runs
  // once per page; the server makes a repeat (second tab, retry) return the
  // same job rather than a second one.
  useEffect(() => {
    if (!autoPost || preview || !restored || loading || !user || autoPostStarted.current) return;
    if (!isJobPostPending()) return;
    autoPostStarted.current = true;
    setAutoPosting(true);
    void (async () => {
      const result = await submitServerJobDraft();
      if (result.ok) {
        finish(result.jobId, 0, result.held === true);
        return;
      }
      // She is about to see the form again; a later visit must not re-post.
      clearJobPostPending();
      if (result.status === 404) {
        // No server draft was ever saved (cookies blocked, or the save never
        // reached us): post the copy held on this device instead - but only
        // if it is still there and no other tab is already doing so. If
        // another tab has finished, the job exists: go and look at it.
        const local = readLocalJobDraft();
        if (!local || isEmptyJobDraft(local) || !jobDraftVisibleTo(local, user.id) || !claimLocalJobPost()) {
          router.replace("/customer/jobs");
          return;
        }
        const outcome = await postDirect(local);
        if (outcome === "done") return;
        if (outcome === "signedOut") setError(t("jobs.draft.retry"));
      } else if (result.status === 400 && result.field) {
        showFieldError(`${t("jobs.draft.fix")} ${result.error || fieldMessage(result.field as JobField)}`, result.field as JobField);
      } else {
        setError(result.error || t("jobs.draft.retry"));
      }
      setAutoPosting(false);
    })();
  }, [autoPost, preview, restored, loading, user, finish, postDirect, showFieldError, fieldMessage, router, t]);

  const today = londonToday();
  const cities = useMemo(() => listCities(draft.country), [draft.country]);
  const areas = useMemo(() => listAreas(draft.country, draft.city), [draft.country, draft.city]);
  const closedCityList = draft.country === "GB" || draft.country === "TR";
  const symbol = currencySymbol(currencyForCountry(draft.country));
  const regionNames = useMemo(() => {
    try {
      return new Intl.DisplayNames([locale === "tr" ? "tr" : "en-GB"], { type: "region" });
    } catch {
      return null;
    }
  }, [locale]);
  const countryOptions = useMemo(
    () =>
      JOBS_ENABLED_COUNTRIES.map((code) => ({ code, name: regionNames?.of(code) ?? code })).sort((a, b) =>
        a.code === "GB" ? -1 : b.code === "GB" ? 1 : a.code === "TR" ? -1 : b.code === "TR" ? 1 : a.name.localeCompare(b.name, locale)
      ),
    [regionNames, locale]
  );
  const descriptionLeft = JOB_DESCRIPTION_MAX - draft.description.length;

  const handlePhoto = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || draft.photos.length >= JOB_MAX_PHOTOS) return;
    setUploading(true);
    setError("");
    try {
      // Signed out, the photo belongs to her draft: make sure one exists.
      if (!signedIn) await saveServerJobDraft(draft);
      const url = await uploadJobPhoto(file);
      setDraft((current) => ({ ...current, photos: [...current.photos, url].slice(0, JOB_MAX_PHOTOS) }));
    } catch (uploadError) {
      const code = uploadError instanceof JobPhotoUploadError ? uploadError.code : "failed";
      setError(
        code === "type" ? t("jobs.api.upload.type")
          : code === "size" ? t("jobs.api.upload.size")
            : code === "signin" ? t("jobs.form.signInPhotos")
              : uploadError instanceof Error && uploadError.message && uploadError.message !== "failed" ? uploadError.message : t("jobs.api.upload.failed")
      );
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting || autoPosting) return;
    setError("");
    setErrorField(null);
    if (preview) return;

    // The same rules the server applies, checked here first so she is not
    // sent off to sign in with a form that would be refused afterwards.
    // (Photos are judged on the server, against her own folder.)
    const body = jobDraftToBody(draft);
    if (Number.isNaN(body.budgetMinMinor) || Number.isNaN(body.budgetMaxMinor)) {
      showFieldError(t("jobs.api.invalid.budget"), "budget");
      return;
    }
    const problems = listJobInputProblems({ ...body, photos: [] }, { today: londonToday(), photoFolder: "0".repeat(32) });
    if (problems.length === 1) {
      showFieldError(fieldMessage(problems[0]), problems[0]);
      return;
    }
    if (problems.length > 1) {
      showFieldError(t("jobs.form.fixAll"), problems[0]);
      setErrorFields(problems);
      setErrorList(problems.map((f) => fieldMessage(f)));
      return;
    }

    setSubmitting(true);
    try {
      if (!signedIn) {
        await saveAndSignIn(draft);
        return;
      }
      // Her session may have run out while she typed: nothing is lost, she
      // signs in again and the job is posted from the saved draft.
      if ((await postDirect(draft)) === "signedOut") await saveAndSignIn(draft);
    } finally {
      setSubmitting(false);
    }
  };

  const invalid = (field: JobField | JobField[]) => ((Array.isArray(field) ? field : [field]).some((f) => errorFields.includes(f)) ? true : undefined);
  const withError = (field: JobField | JobField[]) => (invalid(field) ? `${fieldClass} border-red-500 ring-2 ring-red-200` : fieldClass);

  if (autoPosting) {
    return (
      <div role="status" aria-live="polite" className="flex flex-col items-center gap-3 py-12 text-center">
        <Loader2 size={28} className="animate-spin text-accent-ink" aria-hidden="true" />
        <p className="font-playfair text-xl font-bold">{t("jobs.draft.posting")}</p>
        <p className="max-w-xs text-sm text-gray-600">{t("jobs.draft.postingBody")}</p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      <div>
        <label htmlFor="job-service" className={labelClass}>{t("jobs.form.service")}</label>
        <select id="job-service" required value={draft.category} onChange={(e) => update("category", e.target.value)} aria-invalid={invalid("category")} className={withError("category")}>
          <option value="">{t("jobs.form.servicePlaceholder")}</option>
          {JOB_CATEGORIES.map((category) => (
            <option key={category} value={category}>{categoryLabel(t, category)}</option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="job-description" className={labelClass}>{t("jobs.form.description")}</label>
        <textarea
          id="job-description"
          required
          minLength={JOB_DESCRIPTION_MIN}
          maxLength={JOB_DESCRIPTION_MAX}
          rows={3}
          value={draft.description}
          onChange={(e) => update("description", e.target.value)}
          placeholder={t("jobs.form.descriptionPlaceholder")}
          aria-invalid={invalid("description")}
          className={`${withError("description")} py-2.5`}
        />
        <p className="mt-1 text-right text-xs text-gray-500" aria-live="polite">{t("jobs.form.charsLeft", { count: descriptionLeft })}</p>
      </div>

      <fieldset>
        <legend className={labelClass}>{t("jobs.form.when")}</legend>
        <Segmented
          name={t("jobs.form.when")}
          value={draft.flexible ? "flexible" : "date"}
          onChange={(value) => update("flexible", value === "flexible")}
          options={[{ value: "date", label: t("jobs.form.onDate") }, { value: "flexible", label: t("jobs.form.flexible") }]}
        />
        {!draft.flexible && (
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label htmlFor="job-date" className="block text-xs font-semibold text-gray-700">{t("jobs.form.date")}</label>
              <input id="job-date" type="date" min={today} max={addDays(today, JOB_MAX_DAYS_AHEAD)} value={draft.wantedDate} onChange={(e) => update("wantedDate", e.target.value)} aria-invalid={invalid("when")} className={withError("when")} />
            </div>
            <div className="min-w-0">
              <label htmlFor="job-tod" className="block text-xs font-semibold text-gray-700">{t("jobs.form.timeOfDay")}</label>
              <select id="job-tod" value={draft.timeOfDay} onChange={(e) => update("timeOfDay", e.target.value as TimeOfDay)} className={fieldClass}>
                {(["morning", "afternoon", "evening", "any"] as const).map((tod) => (
                  <option key={tod} value={tod}>{t(`jobs.tod.${tod}`)}</option>
                ))}
              </select>
            </div>
          </div>
        )}
      </fieldset>

      <fieldset>
        <legend className={labelClass}>{t("jobs.form.where")}</legend>
        <div className="mt-1 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <label htmlFor="job-country" className="block text-xs font-semibold text-gray-700">{t("jobs.form.country")}</label>
            <select id="job-country" value={draft.country} onChange={(e) => { setDraft((c) => ({ ...c, country: e.target.value, city: "", area: "" })); setErrorField(null); setError(""); }} aria-invalid={invalid(["country", "countryUnavailable"])} className={withError(["country", "countryUnavailable"])}>
              {countryOptions.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
            </select>
          </div>
          <div className="min-w-0">
            <label htmlFor="job-city" className="block text-xs font-semibold text-gray-700">{t("jobs.form.city")}</label>
            {closedCityList ? (
              <select id="job-city" required value={draft.city} onChange={(e) => { setDraft((c) => ({ ...c, city: e.target.value, area: "" })); setErrorField(null); setError(""); }} aria-invalid={invalid("city")} className={withError("city")}>
                <option value="">{t("jobs.form.cityPlaceholder")}</option>
                {cities.map((city) => <option key={city} value={city}>{city}</option>)}
              </select>
            ) : (
              <>
                <input id="job-city" required list="job-city-list" maxLength={80} value={draft.city} onChange={(e) => update("city", e.target.value)} placeholder={t("jobs.form.cityPlaceholder")} aria-invalid={invalid("city")} className={withError("city")} />
                <datalist id="job-city-list">{cities.map((city) => <option key={city} value={city} />)}</datalist>
              </>
            )}
          </div>
          <div className="min-w-0 sm:col-span-2">
            <label htmlFor="job-area" className="block text-xs font-semibold text-gray-700">{t("jobs.form.area")}</label>
            {areas.length > 0 ? (
              <select id="job-area" value={draft.area} onChange={(e) => update("area", e.target.value)} className={fieldClass}>
                <option value="">{t("jobs.form.areaPlaceholder")}</option>
                {areas.map((area) => <option key={area} value={area}>{area}</option>)}
              </select>
            ) : (
              <input id="job-area" maxLength={80} value={draft.area} onChange={(e) => update("area", e.target.value)} placeholder={t("jobs.form.areaPlaceholder")} className={fieldClass} />
            )}
          </div>
        </div>
        <div className="mt-3">
          <Segmented
            name={t("jobs.form.where")}
            value={draft.locationType}
            onChange={(value) => update("locationType", value)}
            options={[{ value: "salon", label: t("jobs.location.salon") }, { value: "home", label: t("jobs.location.home") }]}
          />
        </div>
      </fieldset>

      <fieldset>
        <legend className={labelClass}>{t("jobs.form.budget")}</legend>
        <div className="mt-1 grid grid-cols-2 gap-3">
          {(["budgetMin", "budgetMax"] as const).map((key) => (
            <div key={key} className="min-w-0">
              <label htmlFor={`job-${key}`} className="block text-xs font-semibold text-gray-700">{t(key === "budgetMin" ? "jobs.form.budgetMin" : "jobs.form.budgetMax")}</label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 mt-0.5 -translate-y-1/2 text-gray-500">{symbol}</span>
                <input id={`job-${key}`} inputMode="decimal" value={draft[key]} onChange={(e) => update(key, e.target.value.replace(/[^\d.]/g, "").slice(0, 9))} aria-invalid={invalid("budget")} className={`${withError("budget")} pl-8`} />
              </div>
            </div>
          ))}
        </div>
      </fieldset>

      <div>
        <p className={labelClass}>{t("jobs.form.photos", { count: JOB_MAX_PHOTOS })}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {draft.photos.map((url) => (
            <div key={url} className="relative h-20 w-20 overflow-hidden rounded-xl border border-gray-200">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="" className="h-full w-full object-cover" />
              <button
                type="button"
                onClick={() => update("photos", draft.photos.filter((photo) => photo !== url))}
                aria-label={t("jobs.form.removePhoto")}
                className="absolute right-0 top-0 flex h-11 w-11 items-start justify-end p-1"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-white"><X size={14} /></span>
              </button>
            </div>
          ))}
          {draft.photos.length < JOB_MAX_PHOTOS && (
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={uploading}
              className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-gray-300 text-xs font-semibold text-gray-600 disabled:opacity-50 btn-hover"
            >
              {uploading ? <Loader2 size={18} className="animate-spin" /> : <ImagePlus size={18} aria-hidden="true" />}
              {uploading ? t("jobs.form.uploading") : t("jobs.form.addPhoto")}
            </button>
          )}
        </div>
        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handlePhoto} />
        <p className="mt-1 text-xs text-gray-500">{t("jobs.form.photoHint")}</p>
      </div>

      <p className="flex items-start gap-2 rounded-xl bg-cream p-3 text-xs leading-relaxed text-gray-700">
        <Lock size={14} className="mt-0.5 shrink-0 text-accent-ink" aria-hidden="true" /> {t("jobs.form.privacy")}
      </p>

      {error && (
        <div role="alert" data-job-error className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">
          <p>{error}</p>
          {errorList.length > 1 && (
            <ul className="mt-1.5 list-disc space-y-1 pl-5 font-medium">
              {errorList.map((message) => <li key={message}>{message}</li>)}
            </ul>
          )}
        </div>
      )}

      <div>
        <button
          type="submit"
          disabled={submitting || uploading || loading && previewSignedIn === undefined}
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-accent px-6 font-bold text-black transition disabled:opacity-50 btn-hover-gold"
        >
          {submitting && <Loader2 size={18} className="animate-spin" />}
          {submitting ? t("jobs.form.submitting") : signedIn ? t("jobs.form.submit") : t("jobs.form.signInSubmit")}
        </button>
        {!signedIn && <p className="mt-2 text-center text-xs text-gray-600">{t("jobs.form.signInNote")}</p>}
        {!signedIn && savedAt > 0 && (
          <p role="status" className="mt-2 flex items-center justify-center gap-1.5 text-center text-xs font-semibold text-green-700">
            <CheckCircle2 size={14} aria-hidden="true" /> {t("jobs.draft.saved")}
          </p>
        )}
      </div>
    </form>
  );
}
