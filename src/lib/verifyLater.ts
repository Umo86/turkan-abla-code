/**
 * "Verify later" for CUSTOMER accounts - the rules, in one import-free module
 * (node --test loads it directly).
 *
 * A new customer registers on one short screen and is signed in at once with
 * an UNVERIFIED email. She confirms it later with the emailed 6-digit code.
 * Until then the server lets her do the low-risk things and refuses the rest.
 *
 * WHERE IT IS ENFORCED
 *   requireServerUser (src/lib/serverAuth.ts) looks up every authenticated API
 *   request in UNVERIFIED_CAPABILITIES below. A request from a signed-in
 *   account whose email is not verified is refused with EMAIL_UNVERIFIED_CODE
 *   unless its method + route is listed here as "allow". A route that is not
 *   in the table is BLOCKED, so a new route is safe by default.
 *
 *   Routes that do several things under one method (PATCH /api/jobs: close,
 *   decline, accept) are "allow" here and refuse the risky sub-action
 *   themselves (accept checks the verified email again) - those rows carry a
 *   `note` and are covered by tests.
 */

// ---------------------------------------------------------------------------
// Job visibility for unverified customers. ONE switch.
//
//   "hold"        - the job is created and shown to her as "Posted - confirm
//                   your email to send it to professionals". Businesses do not
//                   see it and cannot bid until she confirms; it is released
//                   the moment she does. Protects businesses from fake jobs.
//   "show_marked" - businesses see it at once with a small "email not yet
//                   confirmed" mark, and never any customer contact details
//                   (job feeds never include them anyway).
// ---------------------------------------------------------------------------
export type UnverifiedJobVisibility = "hold" | "show_marked";
export const UNVERIFIED_JOB_VISIBILITY: UnverifiedJobVisibility = "hold";

/** The flags a new job from this customer gets (the DB trigger sets the held-safe default). */
export function jobFlagsFor(mode: UnverifiedJobVisibility, customerVerified: boolean): { held: boolean; customerUnverified: boolean } {
  if (customerVerified) return { held: false, customerUnverified: false };
  return { held: mode === "hold", customerUnverified: true };
}

/** May a business see this job in its feed / bid on it? */
export function jobVisibleToBusinesses(job: { held?: unknown }): boolean {
  return job.held !== true;
}

// ---------------------------------------------------------------------------
// Limits for unverified accounts (tighter than for verified customers).
// ---------------------------------------------------------------------------
export const UNVERIFIED_LIMITS = {
  /** Open jobs at once (verified customers: MAX_OPEN_JOBS_PER_CUSTOMER). */
  openJobs: 1,
  /** Job posts per account per 24 h (verified: 5). */
  jobPostsPerDay: 2,
  /** Job posts per IP per 24 h, across unverified accounts. */
  jobPostsPerIpPerDay: 3,
  /** Verification emails per account per 24 h, and the gap between two. */
  sendsPerAccountPerDay: 5,
  sendIntervalSeconds: 60,
  /** Verification emails to one address per 24 h, whoever asks. */
  sendsPerEmailPerDay: 5,
  /** Verification emails asked for from one IP per hour. */
  sendsPerIpPerHour: 10,
  /** Address corrections while unverified, per account, ever. */
  emailChanges: 3,
  /** Customer registrations completed from one IP per 24 h. */
  registrationsPerIpPerDay: 5,
} as const;

// ---------------------------------------------------------------------------
// Clean-up: accounts still unverified are removed after 30 days, with ONE
// reminder before that. The address may belong to someone who never signed up
// (anyone can type any address), so we email it as little as possible: the
// code she asked for, and a single service reminder that says the account will
// be removed and that we will not write again - which is then true.
// ---------------------------------------------------------------------------
export const UNVERIFIED_CLEANUP_DAYS = 30;
export const UNVERIFIED_REMINDER_DAYS = [2] as const;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface UnverifiedAccountTimes {
  createdAt: number;
  reminder1SentAt: number | null;
  /** Legacy column (two-reminder design): a sent second reminder also counts as "reminded". */
  reminder2SentAt: number | null;
}

/** Is the one reminder due now? Never more than one email in all. */
export function reminderDue(account: UnverifiedAccountTimes, now: number): 1 | null {
  const age = now - account.createdAt;
  if (age >= UNVERIFIED_CLEANUP_DAYS * DAY_MS) return null;
  if (account.reminder1SentAt || account.reminder2SentAt) return null;
  return age >= UNVERIFIED_REMINDER_DAYS[0] * DAY_MS ? 1 : null;
}

export function isPastCleanup(createdAt: number, now: number): boolean {
  return now - createdAt >= UNVERIFIED_CLEANUP_DAYS * DAY_MS;
}

/** The day the account will be removed, for the reminder email. */
export function cleanupDate(createdAt: number): Date {
  return new Date(createdAt + UNVERIFIED_CLEANUP_DAYS * DAY_MS);
}

// ---------------------------------------------------------------------------
// Error codes the client understands.
// ---------------------------------------------------------------------------
export const EMAIL_UNVERIFIED_CODE = "email_unverified";
export const SESSION_REFRESH_CODE = "session_refresh";
/** Set on <html> by UnverifiedEmailBanner while her email is unconfirmed or
 * "Is this you?" waits for an answer; the install prompt stays away (r27). */
export const VERIFY_ATTENTION_ATTR = "data-verify-attention";

// ---------------------------------------------------------------------------
// How long the browser waits before refreshing after "session_refresh" (r27).
// Tokens whose iat (whole seconds) is below the floor are refused, and the
// floor is "the next whole second" after the transition, so a token fetched
// at once is refused again. The answer says how long until the floor is
// reached (plus a small margin for the auth server's clock); the browser
// waits that long - never more than MAX_REFRESH_WAIT_MS - and refreshes once.
// The floor itself is unchanged.
// ---------------------------------------------------------------------------
export const REFRESH_WAIT_MARGIN_MS = 150;
export const MAX_REFRESH_WAIT_MS = 1200;

export function refreshWaitMs(floorSeconds: number | null | undefined, nowMs: number): number {
  if (typeof floorSeconds !== "number" || !Number.isFinite(floorSeconds)) return 0;
  const wait = floorSeconds * 1000 - nowMs + REFRESH_WAIT_MARGIN_MS;
  return Math.min(MAX_REFRESH_WAIT_MS, Math.max(0, Math.ceil(wait)));
}

// ---------------------------------------------------------------------------
// The capability table.
// ---------------------------------------------------------------------------
export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export type Access = "allow" | "block";

export interface Capability {
  method: HttpMethod;
  /** Path under /api, with [param] for dynamic segments. */
  path: string;
  access: Access;
  /** What the route does, in plain words (also the test's label). */
  what: string;
  note?: string;
}

export const UNVERIFIED_CAPABILITIES: readonly Capability[] = [
  // --- account: allowed ----------------------------------------------------
  { method: "POST", path: "/api/account/bootstrap", access: "allow", what: "create the account (customers; businesses still verify first)" },
  { method: "GET", path: "/api/account/verification", access: "allow", what: "read her verification status" },
  { method: "POST", path: "/api/account/verification", access: "allow", what: "resend the code, correct the address, finish verification", note: "rate-limited per account, address and IP" },
  { method: "POST", path: "/api/account/sync-verification", access: "allow", what: "mirror verification onto the profile" },
  { method: "POST", path: "/api/account/onboarding", access: "allow", what: "complete onboarding", note: "customers only; a business account still needs a verified email" },
  { method: "POST", path: "/api/account/profile", access: "allow", what: "edit profile basics (name, phone, area, photo)" },
  { method: "POST", path: "/api/account/locale", access: "allow", what: "save language" },
  { method: "POST", path: "/api/account/delete", access: "allow", what: "delete her own account" },
  { method: "GET", path: "/api/account/export", access: "allow", what: "download her own data" },
  { method: "GET", path: "/api/account/salon-card", access: "allow", what: "preview her own profile as salons see it (r39)" },
  { method: "PATCH", path: "/api/account/salon-card", access: "allow", what: "edit or delete her notes for salons (r39)" },
  // --- jobs: allowed (held until verified) ---------------------------------
  { method: "GET", path: "/api/jobs", access: "allow", what: "read her own jobs" },
  { method: "POST", path: "/api/jobs", access: "allow", what: "post a job (held or marked)", note: "1 open job, 2 per day, 3 per IP per day" },
  { method: "PATCH", path: "/api/jobs", access: "allow", what: "close her job / decline a quote", note: "accepting a quote is refused inside the route (acceptBid)" },
  { method: "POST", path: "/api/jobs/draft/submit", access: "allow", what: "post the saved job draft (held or marked)" },
  { method: "POST", path: "/api/uploads/job-photo", access: "allow", what: "add inspiration photos to her job" },
  // --- browsing / personalisation: allowed ---------------------------------
  { method: "POST", path: "/api/recommendations", access: "allow", what: "personalised recommendations" },
  { method: "GET", path: "/api/businesses", access: "allow", what: "browse businesses" },
  { method: "GET", path: "/api/loyalty", access: "allow", what: "read loyalty points" },
  { method: "GET", path: "/api/gift-cards", access: "allow", what: "read her gift cards (read-only)" },
  { method: "GET", path: "/api/orders", access: "allow", what: "read her orders (read-only)" },
  { method: "GET", path: "/api/stripe/list-payment-methods", access: "allow", what: "read saved cards (read-only)" },

  // --- blocked until verified ----------------------------------------------
  { method: "POST", path: "/api/bookings", access: "block", what: "make or confirm a booking that commits a business's time" },
  { method: "GET", path: "/api/bookings", access: "block", what: "booking reads (staff and business only)" },
  { method: "POST", path: "/api/payments/booking-intent", access: "block", what: "pay or pay a deposit" },
  { method: "POST", path: "/api/checkout", access: "block", what: "buy an offer or voucher" },
  { method: "POST", path: "/api/checkout/quote", access: "block", what: "price a basket (gift cards, products)" },
  { method: "POST", path: "/api/promotions/preview", access: "block", what: "check a discount code before booking (booking needs a confirmed email too)" },
  { method: "POST", path: "/api/checkout/session", access: "block", what: "pay for gift cards or products" },
  { method: "POST", path: "/api/checkout/confirm", access: "block", what: "confirm a purchase" },
  { method: "PATCH", path: "/api/gift-cards", access: "block", what: "send or redeem a gift card" },
  { method: "PATCH", path: "/api/orders", access: "block", what: "change an order" },
  { method: "POST", path: "/api/reviews", access: "block", what: "leave a review" },
  { method: "POST", path: "/api/waitlist", access: "block", what: "join a waitlist (the business contacts her)" },
  { method: "POST", path: "/api/stripe/create-setup-intent", access: "block", what: "save a card" },
  { method: "POST", path: "/api/stripe/detach-payment-method", access: "block", what: "remove a saved card" },
  { method: "POST", path: "/api/account/marketing-consent", access: "block", what: "subscribe the address to marketing" },
  { method: "POST", path: "/api/welcome-customer", access: "block", what: "send the welcome email (sent after verification)" },
  { method: "POST", path: "/api/account/accept-staff-invite", access: "block", what: "join a business as staff" },
  { method: "GET", path: "/api/jobs/bids", access: "block", what: "business bids (business only)" },
  { method: "GET", path: "/api/jobs/feed", access: "block", what: "business job feed (business only)" },
  { method: "GET", path: "/api/payouts/payments", access: "block", what: "payout reads (business only)" },
  { method: "POST", path: "/api/jobs/bids", access: "block", what: "send a quote (business only)" },
  { method: "PATCH", path: "/api/jobs/bids", access: "block", what: "withdraw a quote (business only)" },
  { method: "POST", path: "/api/products", access: "block", what: "add a product (business only)" },
  { method: "PATCH", path: "/api/products", access: "block", what: "change a product (business only)" },
  { method: "DELETE", path: "/api/products", access: "block", what: "remove a product (business only)" },
  { method: "POST", path: "/api/stripe/express-dashboard-link", access: "block", what: "payout dashboard (business only)" },
  { method: "POST", path: "/api/admin/bootstrap", access: "block", what: "become an admin" },
  // --- business sign-up (r22), classified on the r24 merge: never for an unverified account ---
  { method: "GET", path: "/api/account/business-setup", access: "block", what: "read the go-live checklist (business only)" },
  { method: "PATCH", path: "/api/account/business-setup", access: "block", what: "edit go-live checklist answers (business only)" },
  { method: "POST", path: "/api/account/go-live", access: "block", what: "publish the business page (business only)" },
  { method: "POST", path: "/api/admin/business-review", access: "block", what: "approve or reject a business (admin only)" },
  // --- r39: a customer's private profile, for businesses she booked with ---
  { method: "GET", path: "/api/business/customer-card", access: "block", what: "read a customer's salon card (business only)" },
  // --- r58: the business's own Stripe keys (business owner only) ---
  { method: "GET", path: "/api/stripe/own-keys", access: "block", what: "read own Stripe keys status (business only)" },
  { method: "POST", path: "/api/stripe/own-keys", access: "block", what: "save own Stripe keys (business only)" },
  { method: "DELETE", path: "/api/stripe/own-keys", access: "block", what: "remove own Stripe keys (business only)" },
  { method: "POST", path: "/api/stripe/setup-service", access: "block", what: "buy the Stripe set-up service (business only)" },
  // --- r57: replies to reviews (business owner only) ---
  { method: "GET", path: "/api/business/reviews", access: "block", what: "read the business's reviews with replies (business only)" },
  { method: "PUT", path: "/api/business/reviews", access: "block", what: "write or edit a reply to a review (business only)" },
  { method: "DELETE", path: "/api/business/reviews", access: "block", what: "delete a reply to a review (business only)" },
];

/** Does a route pattern ("/api/businesses/[id]/logo") match a concrete path? */
export function routeMatches(pattern: string, pathname: string): boolean {
  const a = pattern.replace(/\/+$/, "").split("/");
  const b = pathname.replace(/\/+$/, "").split("/");
  if (a.length !== b.length) return false;
  return a.every((part, index) => (part.startsWith("[") && part.endsWith("]") ? b[index] !== "" : part === b[index]));
}

/**
 * What an UNVERIFIED account may do on this request. Anything not listed as
 * "allow" is blocked - including routes added after this table was written.
 */
export function unverifiedAccess(method: string, pathname: string): { access: Access; what: string } {
  const upper = method.toUpperCase();
  const entry = UNVERIFIED_CAPABILITIES.find((row) => row.method === upper && routeMatches(row.path, pathname));
  if (entry) return { access: entry.access, what: entry.what };
  return { access: "block", what: "not listed: blocked by default" };
}

// ---------------------------------------------------------------------------
// The verification transition (account-takeover safety).
//
// The account becomes verified in Neon Auth by EITHER her entering the code
// from the verification email, OR someone signing in with an emailed sign-in
// code (which also marks the address verified). Only the inbox owner can do
// either. But the account may have been REGISTERED by someone else (a
// "squatter" typing a stranger's address). So, when the server first sees the
// account verified:
//
//   phase 1  every session that existed before the verification is deleted,
//            the throwaway password is removed (the creator chose it, so it
//            must not open the now-verified account), and tokens issued before
//            now are refused. The current request is answered "refresh your
//            session"; only a browser holding a session created by proving the
//            inbox can get a new token.
//   phase 2  the next request therefore comes from the inbox owner. If it also
//            carries the registering browser's device cookie, she IS the
//            person who registered: everything is kept and her held jobs are
//            released. Otherwise the inbox owner gets a clean account and the
//            unverified data (profile details, jobs, photos, consent) is deleted
//            without being shown.
// ---------------------------------------------------------------------------
export interface TransitionInput {
  /** neon_auth says the email is verified. */
  authVerified: boolean;
  /** There is an account_verification row (verify-later customer). */
  hasRow: boolean;
  rowVerified: boolean;
  /** Phase 1 already ran. */
  pending: boolean;
  /** Token issued-at (seconds) and the floor (seconds) it must reach. */
  tokenIatSeconds: number | null;
  floorSeconds: number | null;
  /** The request carries the registering browser's device cookie. */
  deviceMatches: boolean;
}

export type TransitionStep =
  | "stale_token"   // refuse: issued before the floor
  | "unverified"    // still unverified: capability table applies
  | "verified"      // nothing to do
  | "phase1"        // end old sessions, then ask for a refresh
  | "keep"          // phase 2: same browser - keep data, release jobs
  | "wipe";         // phase 2: different browser - delete unverified data

export function decideTransition(input: TransitionInput): TransitionStep {
  if (input.floorSeconds !== null) {
    if (input.tokenIatSeconds === null || input.tokenIatSeconds < input.floorSeconds) return "stale_token";
  }
  if (!input.authVerified) return "unverified";
  if (!input.hasRow || input.rowVerified) return "verified";
  if (!input.pending) return "phase1";
  return input.deviceMatches ? "keep" : "wipe";
}

/** The floor written in phase 1: the next whole second, so a token minted in this second is refused too. */
export function sessionFloorSeconds(nowMs: number): number {
  return Math.floor(nowMs / 1000) + 1;
}

// ---------------------------------------------------------------------------
// Session binding (which ONE session survives the verification transition).
//
// Neon Auth's access token is a JWT whose payload is the user (Better Auth's
// jwt plugin default): it names the user, not the session. So the browser
// names its session itself, in SESSION_HEADER (the Better Auth session id
// from getSession()). A session id is an identifier, not a secret: naming a
// session can only ever KEEP that session, so the server additionally checks,
// in one SQL statement, that
//   - the named session exists, belongs to this user, has not expired, and
//     was created at or after the verification moment (the cutoff), and
//   - no password could have opened it: the account has no credential
//     password and none was removed at/after the cutoff ("password safe").
// With no password before the cutoff, a session created after it can only
// come from proving the inbox (emailed code) or Google. If the password was
// still there, nobody can tell whose session is whose: EVERY session is
// ended and the inbox owner signs in again with a new code (fail closed).
// ---------------------------------------------------------------------------
export const SESSION_HEADER = "x-ta-session";
/** Sent when the browser has a token but cannot read its session id: the server then keeps nothing. */
export const NO_SESSION_ID = "none";
export const SESSION_ENDED_CODE = "session_ended";

const SESSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The request's session claim: absent (header missing), "none", or a well-formed id. */
export type SessionClaim = { kind: "absent" } | { kind: "none" } | { kind: "id"; id: string };

export function parseSessionClaim(value: string | null | undefined): SessionClaim {
  if (value === null || value === undefined) return { kind: "absent" };
  const clean = value.trim();
  if (clean === NO_SESSION_ID) return { kind: "none" };
  if (SESSION_ID_RE.test(clean)) return { kind: "id", id: clean.toLowerCase() };
  // Anything else names no session we could keep: the same as "none".
  return { kind: "none" };
}

export interface SessionProof {
  claim: SessionClaim;
  /** The named session exists for this user and has not expired. */
  live: boolean;
  createdAtMs: number | null;
}

/**
 * Phase 1 / orphan hardening: may this request run the transition now?
 *   "defer"     do nothing yet, answer "refresh your session" (header missing,
 *               or the named session is not live, or it predates the cutoff -
 *               a browser that just verified may still name its old session
 *               until it re-reads it). Nothing is released while deferred.
 *   "bind"      run it, keeping the named session if the SQL agrees.
 *   "end_all"   run it and keep nothing (the browser named no session).
 */
export function bindingDecision(proof: SessionProof, cutoffMs: number | null): "defer" | "bind" | "end_all" {
  if (proof.claim.kind === "absent") return "defer";
  if (proof.claim.kind === "none") return "end_all";
  if (!proof.live || proof.createdAtMs === null) return "defer";
  if (cutoffMs === null) return "end_all";
  return proof.createdAtMs >= cutoffMs ? "bind" : "defer";
}

// ---------------------------------------------------------------------------
// Which accounts may have their credential password removed by the server.
//
// Neon Auth's sign-up API insists on a password; this app never signs anyone
// in with one it chose for them, and whoever registered an address (perhaps
// someone else, perhaps straight through Neon's API) chose it. The rule:
//
//   YES  an UNVERIFIED account with no profile row (a sign-up in progress,
//        whatever role it will become: customer, business, staff invitee);
//   YES  an UNVERIFIED customer (verify later: she never uses a password);
//   YES  a just-VERIFIED account with no profile row, at its first profile
//        creation (bootstrap or staff-invite acceptance) - done inside the
//        binding statement (bindProvingSession), together with ending every
//        other session;
//   NEVER a verified account whose profile is business, staff or admin: an
//        ESTABLISHED account may genuinely sign in by password (the e2e harness
//        signs business/admin in by password; some owners may have set one).
//   NEVER otherwise (a verified customer with a profile is left alone here;
//        migration 0045 is a separate, owner-approved step).
//
// An unverified account whose profile is business/staff/admin is also left
// alone (it cannot be made through our routes; legacy rows are not touched).
// ---------------------------------------------------------------------------
export type PasswordClearMoment = "before_proof" | "first_profile_binding";

export function passwordClearAllowed(input: {
  emailVerified: boolean;
  /** The role on public.profiles, or null when there is no profile row. */
  profileRole: string | null;
  moment: PasswordClearMoment;
}): boolean {
  const role = input.profileRole;
  if (role === "business" || role === "staff" || role === "admin") return false;
  if (!input.emailVerified) return role === null || role === "customer";
  return input.moment === "first_profile_binding" && role === null;
}

/**
 * Does the "bind to the proving session" step run before this request creates
 * the account's FIRST profile row? For every account type (customer, business,
 * staff invitee): the email is proved, there is no profile row and no
 * account_verification row yet (an unverified customer has a row and goes
 * through phase 1 / phase 2 instead; a row also means the binding already
 * ran). Never with the local verification bypass.
 */
export function firstProfileBindingApplies(input: { emailVerified: boolean; hasProfile: boolean; hasVerifyRow: boolean; localBypass: boolean }): boolean {
  return input.emailVerified && !input.hasProfile && !input.hasVerifyRow && !input.localBypass;
}

// ---------------------------------------------------------------------------
// Age refusal at the first profile (bootstrap). A refused applicant's account
// is removed so no email of theirs stays behind - but the request may come
// from a token minted BEFORE the inbox was proved (whoever pre-registered the
// address), and must not be able to delete the verified, profile-less account
// of the person who proved it. So:
//   unverified          remove (unchanged: only its creator's sessions exist);
//   verified + "bind"   remove only if the server confirms the named session is
//                       this user's, live, created at/after the verification
//                       moment, and no password could have opened it (the
//                       same test as the binding's "keep" + "safe");
//   verified otherwise  remove nothing.
// Either way the same refusal answer goes back and nothing is written.
// ---------------------------------------------------------------------------
export type AgeRefusalRemoval = "remove" | "confirm_session" | "keep";

export function ageRefusalRemoval(input: { emailVerified: boolean; decision: "defer" | "bind" | "end_all"; sessionId: string | null; cutoffMs: number | null }): AgeRefusalRemoval {
  if (!input.emailVerified) return "remove";
  if (input.decision !== "bind" || !input.sessionId || input.cutoffMs === null) return "keep";
  return "confirm_session";
}

// ---------------------------------------------------------------------------
// The late sweep (r24 checker). The binding statement deletes every session it
// can SEE. A password sign-in that read the password just before the binding
// committed (Better Auth: read user + password, verify the hash for tens of
// milliseconds, THEN insert the session) inserts its session after the
// statement's snapshot - that session is invisible to the delete and would
// survive, still holding the now-verified account. The person who chose the
// password can time this himself: after her proof his pre-proof token still
// works until the binding runs, so he can start a password sign-in and then
// trigger the binding (bootstrap with "none") a few milliseconds later.
//
// So whenever a password existed (or was removed after the cutoff) and nothing
// was kept, the server waits LATE_SWEEP_MS, ends every session of the account
// again and raises the token floor past that moment. Her browser is still
// waiting for this very answer ("sign in again"), so no session of hers can
// exist yet; any session found then was opened with the password.
// ---------------------------------------------------------------------------
export const LATE_SWEEP_MS = 3000;

export function lateSweepNeeded(result: { claimed: boolean; kept: boolean; safe: boolean }): boolean {
  return result.claimed && !result.kept && !result.safe;
}

/** Phase 2 (keep / wipe): only from a request that names a live session. */
export function phase2Allowed(proof: SessionProof): boolean {
  return proof.claim.kind === "id" && proof.live;
}

/**
 * True for a request a BROWSER sent from another site (a forged form post).
 * Browsers always send Sec-Fetch-Site and/or Origin on a POST; a request
 * without either is not from a browser and cannot act on anyone's cookies.
 */
export function isCrossSiteBrowserRequest(origin: string | null, secFetchSite: string | null, selfOrigin: string): boolean {
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") return true;
  if (origin && origin !== "null") {
    try {
      return new URL(origin).origin !== new URL(selfOrigin).origin;
    } catch {
      return true;
    }
  }
  return origin === "null";
}

// ---------------------------------------------------------------------------
// A first name: Unicode letters (Turkish included), spaces, hyphens and
// apostrophes - exactly what the error message says.
// ---------------------------------------------------------------------------
const FIRST_NAME_RE = /^[\p{L}\p{M}](?:[\p{L}\p{M}' ’-]*[\p{L}\p{M}])?$/u;
export const FIRST_NAME_MAX = 60;

export function isValidFirstName(value: string): boolean {
  const name = value.trim();
  return name.length > 0 && name.length <= FIRST_NAME_MAX && FIRST_NAME_RE.test(name) && !/ {2}|--|''/.test(name);
}

/**
 * The name as it may appear in an email SUBJECT: a valid first name of at
 * most 40 characters, otherwise "" (the caller then uses the neutral
 * greeting). No dots, slashes, colons or digits can pass, so a subject can
 * never carry a link or a made-up message.
 */
export function subjectSafeName(value: unknown): string {
  if (typeof value !== "string") return "";
  const name = value.trim().replace(/\s+/g, " ");
  if (name.length > 40 || !isValidFirstName(name)) return "";
  return name;
}

// ---------------------------------------------------------------------------
// Registration form (one screen): first name, email, date of birth, terms.
// ---------------------------------------------------------------------------
export type RegisterField = "firstName" | "email" | "dob" | "terms";
export type RegisterFieldError = "required" | "invalid" | "tooLong" | "unsafe";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Field-by-field errors for the short form (the date of birth is checked by ageCheck.ts). */
export function validateShortRegistration(input: { firstName: string; email: string; acceptedTerms: boolean }): Partial<Record<RegisterField, RegisterFieldError>> {
  const errors: Partial<Record<RegisterField, RegisterFieldError>> = {};
  const name = input.firstName.trim();
  if (!name) errors.firstName = "required";
  else if (name.length > FIRST_NAME_MAX) errors.firstName = "tooLong";
  else if (!isValidFirstName(name)) errors.firstName = "unsafe";
  const email = input.email.trim();
  if (!email) errors.email = "required";
  else if (!EMAIL_RE.test(email) || email.length > 254) errors.email = "invalid";
  if (!input.acceptedTerms) errors.terms = "required";
  return errors;
}

/** Order the form focuses the first problem in. */
export const REGISTER_FIELD_ORDER: readonly RegisterField[] = ["firstName", "email", "dob", "terms"];
