/**
 * "Post a job" (customers) and bids (businesses): the pure rules.
 *
 * Who may bid, how many bids are left, when a job expires, what status a job
 * or a bid shows, which jobs a business sees, and input validation. Every API
 * route under src/app/api/jobs reads these, and tests/jobs.test.mjs pins them.
 *
 * Dependency-free with RELATIVE .ts imports only, so `node --test` can load
 * the real module - the same rule as plans.ts, payouts.ts and onlineCharge.ts.
 * Copy lives in src/lib/i18n/messages/jobs.ts, keyed by the ids returned here.
 */

import { JOB_BIDS_PER_MONTH, toPlanId, type PlanId } from "./plans.ts";
import { BUSINESS_COUNTRY_CODES, currencyForCountry, normalizeCountry, type SupportedCurrency } from "./markets.ts";
import { serviceCategories } from "./constants.ts";
import { cityNames } from "./locations.ts";
import { londonSlotMillis, venueSlotMillis } from "./londonTime.ts";

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

export const JOB_DESCRIPTION_MIN = 10;
export const JOB_DESCRIPTION_MAX = 500;
export const BID_MESSAGE_MAX = 500;
export const JOB_MAX_PHOTOS = 3;
/** Bytes, after the browser has re-encoded the photo to JPEG. */
export const JOB_PHOTO_MAX_BYTES = 4 * 1024 * 1024;
/** A job closes on its own this long after it was posted, at the latest. */
export const JOB_LIFETIME_DAYS = 14;
/** How far ahead a wanted date or a proposed bid date may be. */
export const JOB_MAX_DAYS_AHEAD = 90;
/** Open jobs one customer may have at once. */
export const MAX_OPEN_JOBS_PER_CUSTOMER = 5;
/** Largest price or budget accepted, in minor units (100,000.00). */
export const JOB_MAX_MONEY_MINOR = 10_000_000;

/**
 * Daily posting cap (QA C5). Counts jobs actually CREATED in the last 24
 * hours - not submit attempts. The old limiter ran before validation, so four
 * mistakes and one real post locked a customer out for a day. Raw attempts
 * have their own, generous short-window limit against abuse.
 */
export const JOB_POSTS_PER_DAY = 5;
export const JOB_POST_WINDOW_MS = 24 * 60 * 60 * 1000;
export const JOB_POST_ATTEMPTS_PER_HOUR = 30;

export type JobDailyCap = { allowed: true } | { allowed: false; retryAtMs: number };

/** `createdAtMs`: creation times of the customer's jobs (any status). */
/** `limit`: JOB_POSTS_PER_DAY, or the tighter verify-later limit for an unverified customer. */
export function jobDailyCap(createdAtMs: readonly number[], now: number = Date.now(), limit: number = JOB_POSTS_PER_DAY): JobDailyCap {
  const cap = Math.max(1, Math.floor(limit));
  const recent = createdAtMs.filter((ms) => Number.isFinite(ms) && ms > now - JOB_POST_WINDOW_MS && ms <= now).sort((a, b) => a - b);
  if (recent.length < cap) return { allowed: true };
  // Posting is possible again once enough of them leave the window to drop
  // the count below the cap.
  return { allowed: false, retryAtMs: recent[recent.length - cap] + JOB_POST_WINDOW_MS };
}

/** "Sun 14:05" / "Paz 14:05", London time - when the cap lifts. */
export function formatJobRetryAt(retryAtMs: number, locale: string): string {
  return new Intl.DateTimeFormat(locale === "tr" ? "tr-TR" : "en-GB", {
    timeZone: "Europe/London",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(retryAtMs));
}

/**
 * Countries where customers may POST a job: every country (5 Dec 2026).
 * Turkey was switched off in Nov 2026 because Turkish businesses could not
 * then be on Silver/Gold (the plans that quote); since 5 Dec 2026 the same
 * plans apply everywhere, so that reason is gone, and anyone in any country
 * may sign up. Still the ONE switch: the form's country list, the entry
 * points (homepage, discover, customer dashboard) and POST /api/jobs all read
 * jobsEnabledIn().
 */
export const JOBS_ENABLED_COUNTRIES: readonly string[] = BUSINESS_COUNTRY_CODES;

/** May a customer post a job in this country (ISO code, any case)? */
export function jobsEnabledIn(country: unknown): boolean {
  return typeof country === "string" && JOBS_ENABLED_COUNTRIES.includes(country.trim().toUpperCase());
}

/** Is this a city on a country's closed list where jobs are switched off (e.g. "Istanbul")? */
export function isJobsDisabledCity(city: unknown): boolean {
  if (typeof city !== "string" || city.trim() === "") return false;
  return Object.entries(cityNames).some(
    ([country, names]) => !jobsEnabledIn(country) && (names ?? []).some((name) => sameCity(name, city)),
  );
}

/**
 * Should a customer be OFFERED "Post a job" (a button, a card, an empty
 * state)? Only the two rules above, combined: not when her saved country has
 * jobs switched off, and not for a city on such a country's list. An unknown
 * country (not saved yet) is not a reason to hide it - the form's own country
 * list still only offers JOBS_ENABLED_COUNTRIES.
 */
export function jobsOfferedTo(where: { country?: unknown; city?: unknown }): boolean {
  const country = typeof where.country === "string" ? where.country.trim() : "";
  if (country && !jobsEnabledIn(country)) return false;
  return !isJobsDisabledCity(where.city);
}

export const TIMES_OF_DAY = ["morning", "afternoon", "evening", "any"] as const;
export type TimeOfDay = (typeof TIMES_OF_DAY)[number];
export const LOCATION_TYPES = ["salon", "home"] as const;
export type LocationType = (typeof LOCATION_TYPES)[number];

/** Categories a job may name: the search list, minus the catch-all. */
export const JOB_CATEGORIES: readonly string[] = serviceCategories.filter((category) => category !== "Other");

const DAY_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Dates (Europe/London, like every other date the platform stores)
// ---------------------------------------------------------------------------

/** Today's date on the London calendar, as yyyy-MM-dd. */
export function londonToday(now: number = Date.now()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now));
}

/** yyyy-MM-dd plus n days (calendar arithmetic, no timezone involved). */
export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

export function isDateStr(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function isTimeStr(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/**
 * When a job stops taking bids: 14 days after posting, or the end of the
 * wanted day, whichever comes first. A flexible job just gets the 14 days.
 */
export function jobExpiresAt(createdAtMs: number, wantedDate: string | null | undefined): number {
  const lifetime = createdAtMs + JOB_LIFETIME_DAYS * DAY_MS;
  if (!wantedDate || !isDateStr(wantedDate)) return lifetime;
  const endOfWantedDay = londonSlotMillis(addDays(wantedDate, 1), "00:00");
  return Math.min(lifetime, endOfWantedDay);
}

// ---------------------------------------------------------------------------
// Who may bid, and how many bids are left
// ---------------------------------------------------------------------------

/** Which allowance a business bids under. null = cannot bid (Bronze). The same in every country. */
export type JobBidTier = "small" | "big";

export function jobBidTier(input: { plan: PlanId | string | null | undefined }): JobBidTier | null {
  const plan = toPlanId(input.plan);
  if (plan === "big") return "big";
  if (plan === "small") return "small";
  return null;
}

/** Monthly bid allowance: a number, null for unlimited, 0 when the tier cannot bid. */
export function jobBidLimit(tier: JobBidTier | null): number | null {
  if (tier === null) return JOB_BIDS_PER_MONTH.free;
  return JOB_BIDS_PER_MONTH[tier];
}

/** Bids left this month; null = unlimited. Never negative. */
export function bidsRemaining(limit: number | null, used: number): number | null {
  if (limit === null) return null;
  const spent = Number.isFinite(used) ? Math.max(0, Math.floor(used)) : 0;
  return Math.max(0, limit - spent);
}

/**
 * May this business see job requests AT ALL (any job content, counts or
 * photos)? Small and Big only, today - see JOB_BIDS_PER_MONTH. Every jobs
 * route checks this before it reads a single job row.
 */
export function canSeeJobs(tier: JobBidTier | null): boolean {
  return tier !== null && jobBidLimit(tier) !== 0;
}

/**
 * May this account send a bid at all? Business OWNERS only - staff never, and
 * customers never. The plan decides through the tier; banned accounts are
 * refused earlier, by requireServerUser.
 */
export function canSendBids(input: { role: string | null | undefined; tier: JobBidTier | null }): boolean {
  return input.role === "business" && canSeeJobs(input.tier);
}

/** The Jobs tab exists for every business owner; the content is plan-gated (others see a locked upgrade card, no job data). */
export function jobsTabVisible(input: { role: string | null | undefined }): boolean {
  return input.role === "business";
}

// ---------------------------------------------------------------------------
// Statuses
// ---------------------------------------------------------------------------

export type JobStatus = "open" | "booked" | "closed" | "expired";
export type BidStatus = "pending" | "accepted" | "declined" | "withdrawn";
/** What the business sees on its "My bids" list. */
export type BidDisplayStatus = BidStatus | "job_closed" | "not_chosen";

export interface JobStatusInput {
  status?: unknown;
  expires_at?: unknown;
}

function millisOf(value: unknown): number {
  if (typeof value === "number") return value;
  const parsed = Date.parse(String(value ?? ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Open jobs past their expiry read as expired, whether or not the cron has run yet. */
export function jobDisplayStatus(job: JobStatusInput, now: number = Date.now()): JobStatus {
  const status = String(job.status ?? "");
  if (status === "booked" || status === "closed" || status === "expired") return status;
  return millisOf(job.expires_at) > now ? "open" : "expired";
}

export function isJobOpen(job: JobStatusInput, now: number = Date.now()): boolean {
  return jobDisplayStatus(job, now) === "open";
}

export function bidDisplayStatus(bid: { status?: unknown }, job: JobStatusInput, now: number = Date.now()): BidDisplayStatus {
  const status = String(bid.status ?? "");
  if (status === "accepted" || status === "declined" || status === "withdrawn") return status;
  // The customer booked another quote. Shown, not stored: if that booking is
  // released unpaid the job reopens and this bid is pending again.
  if (String(job.status ?? "") === "booked") return "not_chosen";
  return isJobOpen(job, now) ? "pending" : "job_closed";
}

/** Bids that count towards "n bids so far" - a withdrawn bid is gone. */
export function countsAsLiveBid(bid: { status?: unknown }): boolean {
  return bid.status === "pending" || bid.status === "accepted" || bid.status === "declined";
}

// ---------------------------------------------------------------------------
// State transitions: who may do what, when
// ---------------------------------------------------------------------------

export type JobAction = "close" | "accept" | "decline" | "bid" | "editBid" | "withdrawBid";

/**
 * The transition table, pure. The database enforces the same rules again
 * (place_job_bid / accept_job_bid in migration 0037, conditional updates in
 * the routes) - this is what the UI and the routes ask first.
 */
export function mayPerform(
  action: JobAction,
  input: { job: JobStatusInput; bid?: { status?: unknown } | null; isOwner?: boolean; isBidder?: boolean },
  now: number = Date.now(),
): boolean {
  const open = isJobOpen(input.job, now);
  const bidStatus = String(input.bid?.status ?? "");
  switch (action) {
    case "close":
      return input.isOwner === true && open;
    case "accept":
    case "decline":
      return input.isOwner === true && open && bidStatus === "pending";
    case "bid":
      return input.isOwner !== true && open && (!input.bid || bidStatus === "withdrawn");
    case "editBid":
      return input.isBidder === true && open && bidStatus === "pending";
    case "withdrawBid":
      return input.isBidder === true && open && bidStatus === "pending";
  }
}

// ---------------------------------------------------------------------------
// Which jobs a business sees
// ---------------------------------------------------------------------------

export interface BusinessMatchInput {
  country: unknown;
  city: unknown;
  /** Categories of the business's ACTIVE services. */
  categories: readonly string[];
  /** Offers mobile visits (matching_profile.deliveryModes includes "mobile"). */
  mobile: boolean;
}

export interface JobMatchInput {
  country?: unknown;
  city?: unknown;
  category?: unknown;
  location_type?: unknown;
}

export function sameCity(a: unknown, b: unknown): boolean {
  const left = String(a ?? "").trim().toLowerCase();
  return left !== "" && left === String(b ?? "").trim().toLowerCase();
}

/**
 * Same country, same city, a service in that category - and for "at my home"
 * jobs, a business that does mobile visits.
 */
export function jobMatchesBusiness(job: JobMatchInput, business: BusinessMatchInput): boolean {
  if (normalizeCountry(job.country) !== normalizeCountry(business.country)) return false;
  if (!sameCity(job.city, business.city)) return false;
  if (!business.categories.includes(String(job.category ?? ""))) return false;
  if (job.location_type === "home" && !business.mobile) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Photos
// ---------------------------------------------------------------------------

/**
 * A job photo must be one this customer uploaded through /api/uploads/job-photo:
 * an https Vercel Blob URL under job-photos/<their folder>/, ending .jpg. The
 * folder is a one-way hash of the customer id (jobsServer.ts), so the URL a
 * business sees does not carry the customer's id.
 */
export function isAllowedJobPhotoUrl(value: unknown, folder: string): boolean {
  if (typeof value !== "string" || !/^[a-f0-9]{16,64}$/.test(folder)) return false;
  const match = /^https:\/\/([a-z0-9-]+)\.public\.blob\.vercel-storage\.com\/job-photos\/([a-f0-9]{16,64})\/[A-Za-z0-9_-]{1,80}\.jpg$/.exec(value);
  return Boolean(match) && match![2] === folder;
}

/**
 * Drops the metadata segments from a JPEG - EXIF (camera GPS position, device,
 * time), XMP, ICC-less vendor blocks and comments: APP1-APP13, APP15 and COM.
 * APP0 (JFIF) and APP14 (Adobe colour transform) are kept, and the image data
 * from SOS on is copied untouched. Job photos are shown to every matching
 * business, and a phone photo of "my hair at home" can carry the customer's
 * home coordinates; the browser's canvas re-encode normally strips them, but
 * the server must not rely on that. Returns null when the bytes are not a
 * well-formed JPEG header.
 */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const keep: Uint8Array[] = [bytes.subarray(0, 2)];
  let i = 2;
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    let marker = bytes[i + 1];
    // Fill bytes (0xFF padding) before a marker.
    while (marker === 0xff && i + 2 < bytes.length) {
      i += 1;
      marker = bytes[i + 1];
    }
    if (marker === undefined) return null;
    if (marker === 0xd9) {
      keep.push(bytes.subarray(i, i + 2));
      break;
    }
    // Standalone markers (TEM, RSTn) carry no length.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      keep.push(bytes.subarray(i, i + 2));
      i += 2;
      continue;
    }
    if (i + 3 >= bytes.length) return null;
    const length = (bytes[i + 2] << 8) | bytes[i + 3];
    if (length < 2 || i + 2 + length > bytes.length) return null;
    if (marker === 0xda) {
      // Start of scan: the rest is entropy-coded image data.
      keep.push(bytes.subarray(i));
      break;
    }
    const metadata = (marker >= 0xe1 && marker <= 0xed) || marker === 0xef || marker === 0xfe;
    if (!metadata) keep.push(bytes.subarray(i, i + 2 + length));
    i += 2 + length;
  }
  const total = keep.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of keep) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export type JobField =
  | "category"
  | "description"
  | "when"
  | "timeOfDay"
  | "country"
  | "countryUnavailable"
  | "city"
  | "area"
  | "locationType"
  | "budget"
  | "photos";

export interface JobInput {
  category: string;
  description: string;
  flexible: boolean;
  wantedDate: string | null;
  timeOfDay: TimeOfDay;
  country: string;
  city: string;
  area: string | null;
  locationType: LocationType;
  currency: SupportedCurrency;
  budgetMinMinor: number | null;
  budgetMaxMinor: number | null;
  photos: string[];
}

export type Validation<T, F extends string> = { ok: true; value: T } | { ok: false; field: F };

function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  // Collapse control characters (kept: newlines in the description).
  return value.replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ").trim().slice(0, max + 1);
}

function optionalMoney(value: unknown): number | null | undefined {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isSafeInteger(n) || n < 0 || n > JOB_MAX_MONEY_MINOR) return undefined;
  return n;
}

export function validateJobInput(raw: unknown, options: { today: string; photoFolder: string }): Validation<JobInput, JobField> {
  const { problems, value } = inspectJobInput(raw, options);
  return problems.length > 0 || !value ? { ok: false, field: problems[0] } : { ok: true, value };
}

/**
 * EVERY problem with a job form, in form order - so the form can mark all of
 * them at once instead of one per press (QA C5). validateJobInput reports
 * the first of these.
 */
export function listJobInputProblems(raw: unknown, options: { today: string; photoFolder: string }): JobField[] {
  return inspectJobInput(raw, options).problems;
}

function inspectJobInput(raw: unknown, options: { today: string; photoFolder: string }): { problems: JobField[]; value: JobInput | null } {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const problems: JobField[] = [];
  const fail = (field: JobField) => { if (!problems.includes(field)) problems.push(field); };

  const category = typeof body.category === "string" ? body.category : "";
  if (!JOB_CATEGORIES.includes(category)) fail("category");

  const description = cleanText(body.description, JOB_DESCRIPTION_MAX);
  if (description.length < JOB_DESCRIPTION_MIN || description.length > JOB_DESCRIPTION_MAX) fail("description");

  const flexible = body.flexible === true;
  let wantedDate: string | null = null;
  if (!flexible) {
    if (!isDateStr(body.wantedDate)) fail("when");
    else if (body.wantedDate < options.today || body.wantedDate > addDays(options.today, JOB_MAX_DAYS_AHEAD)) fail("when");
    else wantedDate = body.wantedDate;
  }
  const timeOfDay = (TIMES_OF_DAY as readonly string[]).includes(String(body.timeOfDay)) ? (body.timeOfDay as TimeOfDay) : flexible ? "any" : null;
  if (!timeOfDay) fail("timeOfDay");

  const countryRaw = typeof body.country === "string" ? body.country.trim().toUpperCase() : "";
  let countryOk = true;
  if (!BUSINESS_COUNTRY_CODES.includes(countryRaw)) { fail("country"); countryOk = false; }
  else if (!jobsEnabledIn(countryRaw)) { fail("countryUnavailable"); countryOk = false; }

  const city = cleanText(body.city, 80);
  if (!city || city.length > 80) fail("city");
  // A Turkish city typed into a free-text (EU) country is still Turkey.
  else if (countryOk && countryRaw !== "GB" && isJobsDisabledCity(city)) fail("countryUnavailable");
  // The UK and Turkey have complete city lists: the job must name one of them,
  // or no business could ever match it. EU lists are suggestions (free text).
  else if (countryOk && (countryRaw === "GB" || countryRaw === "TR")) {
    const known = (cityNames[countryRaw] ?? []).find((name) => sameCity(name, city));
    if (!known) fail("city");
  }
  const canonicalCity =
    countryRaw === "GB" || countryRaw === "TR" ? (cityNames[countryRaw] ?? []).find((name) => sameCity(name, city)) ?? city : city;

  const area = cleanText(body.area, 80);
  if (area.length > 80) fail("area");

  const locationType = (LOCATION_TYPES as readonly string[]).includes(String(body.locationType)) ? (body.locationType as LocationType) : null;
  if (!locationType) fail("locationType");

  const budgetMinMinor = optionalMoney(body.budgetMinMinor);
  const budgetMaxMinor = optionalMoney(body.budgetMaxMinor);
  if (budgetMinMinor === undefined || budgetMaxMinor === undefined) fail("budget");
  else if (budgetMinMinor !== null && budgetMaxMinor !== null && budgetMinMinor > budgetMaxMinor) fail("budget");

  const photosRaw = body.photos === undefined ? [] : body.photos;
  if (!Array.isArray(photosRaw) || photosRaw.length > JOB_MAX_PHOTOS) fail("photos");
  else if (!photosRaw.every((url) => isAllowedJobPhotoUrl(url, options.photoFolder))) fail("photos");
  const photos = Array.isArray(photosRaw) ? [...new Set(photosRaw as string[])] : [];

  if (problems.length > 0 || !timeOfDay || !locationType || budgetMinMinor === undefined || budgetMaxMinor === undefined) {
    return { problems, value: null };
  }
  return {
    problems,
    value: {
      category,
      description,
      flexible,
      wantedDate,
      timeOfDay,
      country: countryRaw,
      city: canonicalCity,
      area: area || null,
      locationType,
      currency: currencyForCountry(countryRaw),
      budgetMinMinor,
      budgetMaxMinor,
      photos,
    },
  };
}

export type BidField = "service" | "price" | "date" | "time" | "message";

export interface BidInput {
  jobId: string;
  serviceId: string;
  priceMinor: number;
  date: string;
  time: string;
  message: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

export function validateBidInput(raw: unknown, options: { today: string; now?: number; timeZone?: string }): Validation<BidInput, BidField | "job"> {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (!isUuid(body.jobId)) return { ok: false, field: "job" };
  if (!isUuid(body.serviceId)) return { ok: false, field: "service" };
  const price = typeof body.priceMinor === "number" ? body.priceMinor : Number(body.priceMinor);
  if (!Number.isSafeInteger(price) || price < 1 || price > JOB_MAX_MONEY_MINOR) return { ok: false, field: "price" };
  if (!isDateStr(body.date) || body.date < options.today || body.date > addDays(options.today, JOB_MAX_DAYS_AHEAD)) {
    return { ok: false, field: "date" };
  }
  if (!isTimeStr(body.time)) return { ok: false, field: "time" };
  const start = venueSlotMillis(body.date, body.time, options.timeZone ?? "Europe/London");
  if (!Number.isFinite(start) || start <= (options.now ?? Date.now())) return { ok: false, field: "time" };
  const message = cleanText(body.message, BID_MESSAGE_MAX);
  if (message.length > BID_MESSAGE_MAX) return { ok: false, field: "message" };
  return { ok: true, value: { jobId: body.jobId, serviceId: body.serviceId, priceMinor: price, date: body.date, time: body.time, message } };
}

// ---------------------------------------------------------------------------
// Database errors -> message ids
// ---------------------------------------------------------------------------

export type JobErrorCode =
  | "job_not_found"
  | "job_not_open"
  | "bid_not_found"
  | "bid_not_pending"
  | "bid_locked"
  | "bid_limit_reached"
  | "bid_currency_mismatch"
  | "bid_booking_mismatch"
  | "slot_taken";

/** Maps a raised exception from migration 0037 (or create_booking) to a code; null when unknown. */
export function jobErrorCode(message: unknown): JobErrorCode | null {
  const text = String(message ?? "");
  if (/just been taken/i.test(text)) return "slot_taken";
  if (/job_bids_one_per_business/.test(text)) return "bid_locked";
  const known: JobErrorCode[] = [
    "job_not_found",
    "job_not_open",
    "bid_not_found",
    "bid_not_pending",
    "bid_locked",
    "bid_limit_reached",
    "bid_currency_mismatch",
    "bid_booking_mismatch",
  ];
  return known.find((code) => text.includes(code)) ?? null;
}

/** HTTP status for a job error code. */
export function jobErrorStatus(code: JobErrorCode): number {
  switch (code) {
    case "job_not_found":
    case "bid_not_found":
      return 404;
    case "bid_limit_reached":
      return 403;
    case "bid_currency_mismatch":
    case "bid_booking_mismatch":
      return 400;
    default:
      return 409;
  }
}

// ---------------------------------------------------------------------------
// Feed filters
// ---------------------------------------------------------------------------

export type FeedDateFilter = "any" | "week" | "flexible";

export function toFeedDateFilter(value: unknown): FeedDateFilter {
  return value === "week" || value === "flexible" ? value : "any";
}

export function passesDateFilter(job: { flexible?: unknown; wanted_date?: unknown }, filter: FeedDateFilter, today: string): boolean {
  if (filter === "any") return true;
  if (filter === "flexible") return job.flexible === true;
  const wanted = String(job.wanted_date ?? "").slice(0, 10);
  return isDateStr(wanted) && wanted >= today && wanted <= addDays(today, 7);
}
