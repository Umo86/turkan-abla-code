import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  JOB_DRAFT_COOKIE,
  JOB_DRAFT_TTL_DAYS,
  JOB_FORM_POST_PATH,
  emptyDraft,
  isEmptyJobDraft,
  isJobPostReturn,
  jobDraftToBody,
  jobPhotoUrlFolder,
  jobPhotoUrlName,
  sanitizeJobDraft,
  toMinor,
} from "../src/lib/jobDraft.ts";
import { JOB_MAX_PHOTOS, londonToday, validateJobInput } from "../src/lib/jobs.ts";
import { jobsMessages } from "../src/lib/i18n/messages/jobs.ts";
import { customerMessages } from "../src/lib/i18n/messages/customer.ts";

// "Post a job" drafts: nothing a visitor typed is lost on the way through
// sign-in or registration, and one draft becomes exactly one job.

const read = (path) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), "utf8");

const DRAFT_FOLDER = "a".repeat(32);
const CUSTOMER_FOLDER = "b".repeat(32);
const photo = (folder, name) => `https://store1.public.blob.vercel-storage.com/job-photos/${folder}/${name}.jpg`;

const filled = () => ({
  ...emptyDraft("GB", "Nails"),
  description: "Gel nails for a wedding, natural look please",
  flexible: true,
  city: "London",
  budgetMax: "45",
  photos: [photo(DRAFT_FOLDER, "1700000000000-abcd1234")],
});

test("a draft keeps every field of the form, including photos", () => {
  const draft = filled();
  const stored = sanitizeJobDraft(JSON.parse(JSON.stringify(draft)));
  assert.deepEqual(stored, draft);
  // What comes back from storage restores the same form (create -> resume).
  assert.deepEqual(sanitizeJobDraft(stored), stored);
});

test("a half-typed form still saves; it is bounded, not judged", () => {
  const partial = sanitizeJobDraft({ description: "Bal" });
  assert.equal(partial.description, "Bal");
  assert.equal(partial.category, "");
  assert.equal(partial.country, "GB");
  assert.equal(partial.timeOfDay, "any");
  assert.equal(isEmptyJobDraft(partial), false);
  assert.equal(isEmptyJobDraft(emptyDraft()), true);
  assert.equal(isEmptyJobDraft(sanitizeJobDraft(null)), true);
  assert.equal(isEmptyJobDraft(sanitizeJobDraft("nonsense")), true);
});

test("stored drafts are bounded and carry no foreign content", () => {
  const hostile = sanitizeJobDraft({
    category: "x".repeat(500),
    description: "y".repeat(5000),
    city: "z".repeat(500),
    area: ["not", "text"],
    wantedDate: "tomorrow",
    timeOfDay: "midnight",
    country: "<script>",
    locationType: "moon",
    budgetMin: "12abc.5!",
    budgetMax: 99,
    photos: [
      photo(DRAFT_FOLDER, "ok-1"),
      photo(DRAFT_FOLDER, "ok-1"),
      "https://evil.example.com/job-photos/aaaaaaaaaaaaaaaa/x.jpg",
      "javascript:alert(1)",
      photo(DRAFT_FOLDER, "../../etc/passwd"),
      42,
      photo(DRAFT_FOLDER, "ok-2"),
      photo(DRAFT_FOLDER, "ok-3"),
      photo(DRAFT_FOLDER, "ok-4"),
    ],
    extra: "dropped",
    customer_id: "someone-else",
  });
  assert.equal(hostile.category.length, 60);
  assert.equal(hostile.description.length, 500);
  assert.equal(hostile.city.length, 80);
  assert.equal(hostile.area, "");
  assert.equal(hostile.wantedDate, "");
  assert.equal(hostile.timeOfDay, "any");
  assert.equal(hostile.country, "GB");
  assert.equal(hostile.locationType, "salon");
  assert.equal(hostile.budgetMin, "12.5");
  assert.equal(hostile.budgetMax, "");
  assert.deepEqual(hostile.photos, [photo(DRAFT_FOLDER, "ok-1"), photo(DRAFT_FOLDER, "ok-2"), photo(DRAFT_FOLDER, "ok-3")]);
  assert.equal(hostile.photos.length, JOB_MAX_PHOTOS);
  assert.deepEqual(Object.keys(hostile).sort(), Object.keys(emptyDraft()).sort());
});

test("a posted draft goes through the same validation as a normal post", () => {
  const today = londonToday();
  const good = validateJobInput({ ...jobDraftToBody(filled()), photos: [photo(CUSTOMER_FOLDER, "p1")] }, { today, photoFolder: CUSTOMER_FOLDER });
  assert.equal(good.ok, true);
  assert.equal(good.value.budgetMaxMinor, 4500);
  assert.equal(good.value.budgetMinMinor, null);
  assert.equal(good.value.wantedDate, null);

  const field = (patch) => {
    const result = validateJobInput({ ...jobDraftToBody({ ...filled(), ...patch }), photos: [] }, { today, photoFolder: CUSTOMER_FOLDER });
    return result.ok ? null : result.field;
  };
  assert.equal(field({ category: "" }), "category");
  assert.equal(field({ description: "too short" }), "description");
  assert.equal(field({ flexible: false, wantedDate: "" }), "when");
  assert.equal(field({ city: "Atlantis" }), "city");
  assert.equal(field({ budgetMin: "90", budgetMax: "45" }), "budget");
  // 5 Dec 2026: posting is open in every country, Turkey included.
  assert.equal(field({ country: "TR", city: "Istanbul" }), null);
  assert.equal(field({ country: "XX" }), "country");
  // A photo that is not in the customer's own folder is refused.
  const foreign = validateJobInput({ ...jobDraftToBody(filled()) }, { today, photoFolder: CUSTOMER_FOLDER });
  assert.equal(foreign.ok, false);
  assert.equal(foreign.field, "photos");
});

test("money typed in the form converts once, the same way everywhere", () => {
  assert.equal(toMinor(""), null);
  assert.equal(toMinor("  "), null);
  assert.equal(toMinor("25"), 2500);
  assert.equal(toMinor("25.5"), 2550);
  assert.equal(toMinor("25.50"), 2550);
  assert.ok(Number.isNaN(toMinor("25.555")));
  assert.ok(Number.isNaN(toMinor("abc")));
  const body = jobDraftToBody({ ...filled(), flexible: false, wantedDate: "2026-12-20", timeOfDay: "evening" });
  assert.equal(body.wantedDate, "2026-12-20");
  assert.equal(body.timeOfDay, "evening");
  assert.equal(jobDraftToBody(filled()).timeOfDay, "any");
});

test("photo URLs name their folder and file, for moving them to the customer's folder", () => {
  const url = photo(DRAFT_FOLDER, "1700000000000-abcd1234");
  assert.equal(jobPhotoUrlFolder(url), DRAFT_FOLDER);
  assert.equal(jobPhotoUrlName(url), "1700000000000-abcd1234");
  assert.equal(jobPhotoUrlFolder("https://example.com/x.jpg"), "");
  assert.equal(jobPhotoUrlName("nonsense"), "");
});

test("only the fixed job-form path triggers posting, and the URL carries no job details", () => {
  assert.equal(JOB_FORM_POST_PATH, "/customer/jobs/new?post=1");
  assert.equal(isJobPostReturn(JOB_FORM_POST_PATH), true);
  for (const other of ["/customer/jobs/new", "/customer/dashboard", "/customer/jobs/new?post=1&x=1", "//evil.example/customer/jobs/new?post=1", null, undefined, ""]) {
    assert.equal(isJobPostReturn(other), false, String(other));
  }
  const form = read("src/components/jobs/JobForm.tsx");
  assert.match(form, /router\.push\(`\/customer\?redirect=\$\{encodeURIComponent\(JOB_FORM_POST_PATH\)\}`\)/);
  // Nothing typed is ever placed in a query string.
  assert.doesNotMatch(form, /encodeURIComponent\(draft\./);
  assert.doesNotMatch(form, /URLSearchParams\(.*draft/);
});

test("draft storage: token in an httpOnly cookie, only its hash in the database", () => {
  const server = read("src/lib/jobDraftServer.ts");
  assert.equal(JOB_DRAFT_COOKIE, "ta_job_draft");
  assert.match(server, /HttpOnly; SameSite=Lax/);
  assert.match(server, /randomBytes\(32\)/);
  assert.match(server, /token_hash: hashDraftToken\(token\)/);
  assert.match(server, /\.eq\("token_hash", hashDraftToken\(token\)\)/);
  // The draft is found from the cookie only - never from a body or the URL.
  const route = read("src/app/api/jobs/draft/route.ts");
  assert.doesNotMatch(route, /searchParams/);
  assert.doesNotMatch(route, /body\??\.(id|draftId|token)/);
  assert.match(route, /enforceDurableRateLimit\(`job-draft-save:\$\{ip\}`/);
  assert.match(route, /enforceDurableRateLimit\(`job-draft-new:\$\{ip\}`/);
  // An empty form never starts a draft.
  assert.match(route, /isEmptyJobDraft\(payload\) && !draftTokenFrom\(request\)/);
  // Client: every storage call is wrapped, and both copies are kept.
  const client = read("src/lib/jobDraftClient.ts");
  assert.equal((client.match(/try \{/g) || []).length >= 8, true);
  assert.match(client, /credentials: "same-origin"/);
});

test("one job per draft: the write is atomic and replays return the same job", () => {
  const sql = read("supabase/migrations/0042_job_drafts.sql");
  assert.match(sql, /select \* into v_draft from public\.job_drafts where id = p_draft for update;/);
  assert.match(sql, /if v_draft\.posted_at is not null then/);
  assert.match(sql, /v_draft\.posted_by is distinct from p_customer/);
  assert.match(sql, /set job_id = v_job\.id,\s+posted_by = p_customer,\s+posted_at = now\(\)/);
  // Server-only table and functions, like job_posts.
  assert.match(sql, /alter table public\.job_drafts enable row level security;/);
  assert.match(sql, /revoke all on public\.job_drafts from public;/);
  assert.match(sql, /revoke all on function public\.post_job_from_draft\(uuid, uuid, jsonb\) from public;/);
  assert.doesNotMatch(sql, /create policy/i);
  // Additive: nothing existing is altered or dropped.
  assert.doesNotMatch(sql, /alter table public\.(job_posts|profiles|businesses)/);
  assert.doesNotMatch(sql, /drop table/i);

  const submit = read("src/app/api/jobs/draft/submit/route.ts");
  assert.match(submit, /admin\.rpc\("post_job_from_draft"/);
  // A replay is answered before the daily limit is touched, to the same customer only.
  const replay = submit.indexOf("if (draft.jobId) {");
  // r23 (QA C5): the daily cap now counts jobs created (checkJobDailyCap) and
  // raw attempts have their own limiter; both still come after the replay.
  const limit = submit.indexOf("jobPostAttemptLimit(user.uid, t)");
  const cap = submit.indexOf("checkJobDailyCap(admin, user.uid");
  const ip = submit.indexOf("jobPostUnverifiedIpLimit(request, t)");
  assert.ok(replay > 0 && limit > replay && cap > replay && ip > cap);
  assert.match(submit, /if \(draft\.postedBy !== user\.uid\) return/);
  // The spent draft's cookie is kept, so a late repeat (second tab, retry
  // after a lost answer) still finds the draft and gets the same job.
  assert.doesNotMatch(submit, /Set-Cookie|clearedDraftCookie\(/);
  // The device-copy fallback is single-flight across tabs.
  const form = read("src/components/jobs/JobForm.tsx");
  // r28: also refused when the device copy was typed as another account.
  assert.match(form, /!local \|\| isEmptyJobDraft\(local\) \|\| !jobDraftVisibleTo\(local, user\.id\) \|\| !claimLocalJobPost\(\)/);
  // A spent draft is never reused for the next form.
  const server = read("src/lib/jobDraftServer.ts");
  assert.match(server, /if \(existing && !existing\.jobId\) \{/);
  assert.match(server, /\.is\("job_id", null\)/);
});

test("posting a draft applies the same rules as a normal post", () => {
  const submit = read("src/app/api/jobs/draft/submit/route.ts");
  const normal = read("src/app/api/jobs/route.ts");
  for (const rule of [
    /user\.role !== "customer"/,
    // Verify later: an unverified customer may post (held), nobody else.
    /!user\.email_confirmed_at && !unverified && !isLocalContactVerificationBypassEnabled\(\)/,
    /UNVERIFIED_LIMITS\.openJobs/,
    /applyUnverifiedJobVisibility\(admin/,
    /validateJobInput\(/,
    /MAX_OPEN_JOBS_PER_CUSTOMER/,
  ]) {
    assert.match(submit, rule);
    assert.match(normal, rule);
  }
  // The same daily cap (jobs created in 24h, QA C5; 2 instead of 5 while
  // unverified, verify later), the same attempt limiter and the same per-IP
  // cap for unverified accounts, so a draft is not a way round any of them.
  for (const route of [submit, normal]) {
    assert.match(route, /const dailyLimit = jobDailyLimitFor\(unverified\);/);
    assert.match(route, /const cap = await checkJobDailyCap\(admin, user\.uid, Date\.now\(\), dailyLimit\);/);
    assert.match(route, /if \(!cap\.allowed\) return jobDailyCapResponse\(cap\.retryAtMs, t, locale, dailyLimit\);/);
    assert.match(route, /await jobPostAttemptLimit\(user\.uid, t\)/);
    assert.match(route, /if \(unverified\) \{\s*const ipLimited = await jobPostUnverifiedIpLimit\(request, t\);\s*if \(ipLimited\) return ipLimited;/);
    // The old raw-attempt daily key must not come back alongside the C5 cap
    // (that would double count).
    assert.doesNotMatch(route, /job-post:\$\{user\.uid\}/);
  }
  // Photos end up in the customer's own folder before validation.
  assert.match(submit, /adoptDraftPhotos\(draft\.payload\.photos, draftFolder, customerFolder\)/);
  assert.match(submit, /validateJobInput\(\{ \.\.\.body, photos \}, \{ today, photoFolder: customerFolder \}\)/);
  // A refused draft is left as it is and names the field.
  assert.match(submit, /field: precheck\.field \}, \{ status: 400 \}/);
});

test("the form: autosave, sign-in round trip, auto-post once, problems highlighted", () => {
  const form = read("src/components/jobs/JobForm.tsx");
  // Autosave: this device at once, the server shortly after, while signed out.
  // r28: saved with its owner when typed signed in (see r28-account-scope).
  assert.match(form, /writeLocalJobDraft\(jobDraftOwnedBy\(draft, user\?\.id\)\);/);
  assert.match(form, /void saveServerJobDraft\(draft\)/);
  // Restore: local copy first, server draft otherwise.
  assert.match(form, /await fetchServerJobDraft\(\)/);
  // Signed out (or session expired): save, mark pending, go to sign-in.
  const save = form.slice(form.indexOf("const saveAndSignIn"));
  assert.ok(save.indexOf("saveServerJobDraft(current)") < save.indexOf("markJobPostPending()"));
  assert.ok(save.indexOf("markJobPostPending()") < save.indexOf("router.push("));
  assert.match(form, /if \(\(await postDirect\(draft\)\) === "signedOut"\) await saveAndSignIn\(draft\);/);
  // Auto-post: only with the flag she set by pressing Post, once per page.
  assert.match(form, /if \(!isJobPostPending\(\)\) return;\s+autoPostStarted\.current = true;/);
  assert.match(form, /await submitServerJobDraft\(\)/);
  // Validation failure after sign-in: back on the filled form, field marked.
  assert.match(form, /result\.status === 400 && result\.field/);
  assert.match(form, /aria-invalid=\{invalid\("description"\)\}/);
  // Signed-out visitors can add photos (they go to the draft).
  assert.doesNotMatch(form, /signedIn \? fileInput\.current\?\.click\(\)/);
  // The new-job page passes the flag through.
  assert.match(read("src/app/customer/jobs/new/page.tsx"), /autoPost=\{searchParams\.get\("post"\) === "1"\}/);
});

test("sign-in and register both lead back to the waiting job", () => {
  const page = read("src/app/customer/page.tsx");
  assert.match(page, /isJobPostReturn\(redirectTo\) && isJobPostPending\(\)/);
  // Sign-in (emailed code), an existing session, and a fresh registration.
  assert.equal((page.match(/afterSignIn\(/g) || []).length >= 3, true);
  // A fresh registration goes where afterSignIn(false) says (the waiting job
  // form, or onboarding). The destination is held in a local so the r19
  // "account created" welcome can be skipped on the job path, where the
  // job-posted milestone follows a moment later.
  assert.match(page, /const destination = afterSignIn\(false\);/);
  assert.match(page, /if \(destination === onboardingUrl\) celebrateAfterNavigation\("account_created"\);\s*window\.location\.href = destination;/);
  assert.match(page, /t\("auth\.jobSaved"\)/);
  assert.equal(customerMessages.en["auth.jobSaved"], "Your job is saved. Sign in or create an account to post it.");
  assert.equal(customerMessages.tr["auth.jobSaved"], "Talebiniz kaydedildi. Yayınlamak için giriş yapın veya hesap oluşturun.");
  for (const key of ["jobs.draft.saved", "jobs.draft.posting", "jobs.draft.posted", "jobs.draft.fix", "jobs.draft.retry", "jobs.api.draftMissing"]) {
    assert.ok(jobsMessages.en[key] && jobsMessages.tr[key] && jobsMessages.en[key] !== jobsMessages.tr[key], key);
  }
  assert.match(read("src/components/jobs/CustomerJobs.tsx"), /searchParams\.get\("posted"\) !== "1"/);
});

test("photos added while signed out are capped and belong to the draft", () => {
  const upload = read("src/app/api/uploads/job-photo/route.ts");
  assert.match(upload, /findJobDraft\(getSupabaseAdmin\(\), request\)/);
  assert.match(upload, /enforceDurableRateLimit\(`job-photo-draft:\$\{clientIp\(request\)\}`, 12, 60 \* 60 \* 1000\)/);
  assert.match(upload, /admin\.rpc\("count_job_draft_upload"/);
  assert.match(upload, /folder = jobDraftPhotoFolder\(draft\.id\)/);
  // Still JPEG-only, size-checked and metadata-stripped, signed in or not.
  assert.match(upload, /looksLikeJpeg/);
  assert.match(upload, /stripJpegMetadata/);
  const sql = read("supabase/migrations/0042_job_drafts.sql");
  assert.match(sql, /where id = p_draft and job_id is null and uploads_count < p_max/);
});

test("abandoned drafts and their photos are removed by the daily cron", () => {
  assert.equal(JOB_DRAFT_TTL_DAYS, 7);
  const cron = read("src/app/api/cron/expire-pending/route.ts");
  assert.match(cron, /cleanupExpiredJobDrafts\(admin\)/);
  const server = read("src/lib/jobDraftServer.ts");
  const cleanup = server.slice(server.indexOf("export async function cleanupExpiredJobDrafts"));
  assert.match(cleanup, /\.lte\("expires_at", new Date\(\)\.toISOString\(\)\)/);
  assert.ok(cleanup.indexOf("deleteDraftPhotos(id)") < cleanup.indexOf('.delete().in("id", ids)'));
  assert.match(read("vercel.json"), /\/api\/cron\/expire-pending/);
});
