// Account-scoped client state: what has to be forgotten when the signed-in
// account changes or signs out in the SAME tab.
//
// The providers in the root layout (BusinessProvider, DelightProvider), the
// navbar's user hook and a few module-level caches live for the whole page
// load. Neon's auth adapter does not report a sign-in made in the same tab to
// onAuthStateChange, so "someone else is signed in now" is noticed here: every
// place that learns who is signed in (the auth helpers in supabaseAuth.ts, the
// user hook, the business provider) reports it with observeAccount(), and
// whatever holds an account's data subscribes with onAccountReset().
//
// Device storage that is not keyed by the account id is cleared when a
// DIFFERENT account signs in on this device (a short hash of the last
// account is kept, never the id itself), so the same person signing out and
// back in keeps her own "not now" choices. Drafts are never cleared just for a
// sign-in: a job form or sign-up form typed while signed OUT carries no owner
// and survives sign-in and registration ("do not lose the info"); one typed
// while signed in as A carries A's id and is shown to A only
// (jobDraftVisibleTo in jobDraft.ts, signupDraftBelongsTo below).
//
// Pure and import-free, so node --test can pin the rules.

/** The slice of the Web Storage API used here (tests pass a fake). */
export interface ScopeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length?: number;
  key?(index: number): string | null;
}

/** localStorage: a short hash of the last account seen signed in on this device. */
export const LAST_ACCOUNT_KEY = "ta_last_account";

/** The business sign-up form (BusinessStartWizard) - typed before the account exists. */
export const SIGNUP_DRAFT_KEY = "ta_business_start_draft";
/** The old wizard's draft (it held the date of birth): removed on sight. */
export const LEGACY_SIGNUP_DRAFT_KEY = "ta_business_signup_draft";
/** sessionStorage: the date of birth typed into the sign-up form, this tab only. */
export const SIGNUP_DOB_KEY = "ta_business_start_dob";

/**
 * localStorage items that belong to whoever was signed in but are not keyed
 * by the account id. Cleared when a different account signs in here.
 */
export const ACCOUNT_SCOPED_LOCAL_KEYS: readonly string[] = [
  // "Complete your profile" banner: "Not now" (ProfileCompletionBanner).
  "profileNudgeDismissedAt",
  // Install-the-app card: dismissed / last shown (InstallPrompt). Whether the
  // app IS installed ("pwa-installed") is a fact about the device: kept.
  "pwa-install-dismissed-at",
  "pwa-install-shown-at",
];

/** sessionStorage items cleared on sign-out and on an account change. */
export const ACCOUNT_SCOPED_SESSION_KEYS: readonly string[] = [
  // A celebration waiting for the next page (DelightContext) is for the
  // account that earned it.
  "ta_delight_flash",
];

/**
 * Once-only celebration flags (DelightContext, `ta_delight_once:<id>`) whose
 * id belongs to an account. "Your job is live" used to be keyed by the
 * customer's EMAIL ADDRESS (`job_released:<email>`): it is keyed by a hash of
 * the account now, any old email-keyed flag is removed on sight, and the
 * account-keyed ones go when another account signs in.
 */
export const ACCOUNT_SCOPED_ONCE_PREFIXES: readonly string[] = ["ta_delight_once:job_released:"];

/** Cache Storage names (public/sw.js) holding pages as they were rendered. */
export const ACCOUNT_SCOPED_CACHE_PREFIXES: readonly string[] = ["turkan-abla-pages-"];

/** FNV-1a, 32-bit, hex: enough to tell "same account" from "another". */
export function accountMarker(userId: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < userId.length; index += 1) {
    hash ^= userId.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export type AccountTransition =
  /** Nothing changed. */
  | "same"
  /** Someone signed in where nobody's data was held (first sign-in, or after a sign-out). */
  | "signedIn"
  /** The account held in this tab signed out. */
  | "signedOut"
  /** A different account than the one held in this tab (or last seen on this device). */
  | "changed";

/**
 * What a new observation means.
 *  - `held`: the account whose data this tab holds (undefined: not known yet,
 *    null: signed out).
 *  - `lastMarker`: the device's last signed-in account (accountMarker), or null.
 *  - `next`: who is signed in now (null: nobody).
 */
export function accountTransition(held: string | null | undefined, lastMarker: string | null, next: string | null): AccountTransition {
  if (next === null) return held ? "signedOut" : "same";
  if (held && held !== next) return "changed";
  if (held === next) return "same";
  if (lastMarker && lastMarker !== accountMarker(next)) return "changed";
  return "signedIn";
}

/** Should in-memory state (providers, caches) be emptied for this transition? */
export function resetsMemory(transition: AccountTransition): boolean {
  return transition === "signedOut" || transition === "changed";
}

/**
 * A sign-up draft names the email it was typed for. It belongs to a
 * signed-in account only when the addresses match; signed out it belongs to
 * whoever is at the keyboard (it was typed signed out).
 */
export function signupDraftBelongsTo(draftEmail: unknown, accountEmail: string | null | undefined): boolean {
  if (!accountEmail) return true;
  const typed = typeof draftEmail === "string" ? draftEmail.trim().toLowerCase() : "";
  return !typed || typed === accountEmail.trim().toLowerCase();
}

function safely(action: () => void): void {
  try {
    action();
  } catch {
    // Storage disabled (private mode): nothing stored, nothing to clear.
  }
}

/**
 * Clears this device's storage for a transition. Returns the keys removed
 * (for tests). `accountEmail` is the newly signed-in account's address.
 */
export function clearAccountScopedStorage(
  transition: AccountTransition,
  local: ScopeStorage | null,
  session: ScopeStorage | null,
  accountEmail?: string | null,
): string[] {
  const removed: string[] = [];
  const remove = (storage: ScopeStorage | null, key: string) => {
    if (!storage) return;
    safely(() => {
      if (storage.getItem(key) !== null) {
        storage.removeItem(key);
        removed.push(key);
      }
    });
  };
  if (transition === "changed") {
    for (const key of ACCOUNT_SCOPED_LOCAL_KEYS) remove(local, key);
  }
  if (transition === "changed" || transition === "signedOut") {
    for (const key of ACCOUNT_SCOPED_SESSION_KEYS) remove(session, key);
  }
  // A sign-up form typed for another address is not this account's.
  if (accountEmail && transition !== "signedOut") {
    let draftEmail: unknown = "";
    safely(() => {
      const raw = local?.getItem(SIGNUP_DRAFT_KEY);
      draftEmail = raw ? (JSON.parse(raw) as { email?: unknown } | null)?.email ?? "" : "";
    });
    if (!signupDraftBelongsTo(draftEmail, accountEmail)) {
      remove(local, SIGNUP_DRAFT_KEY);
      remove(session, SIGNUP_DOB_KEY);
    }
  }
  remove(local, LEGACY_SIGNUP_DRAFT_KEY);
  // Once-only flags tied to an account: an email-keyed one always goes (it
  // held an email address); the rest when another account signs in.
  if (local && typeof local.length === "number" && typeof local.key === "function") {
    const keys: string[] = [];
    safely(() => {
      for (let index = 0; index < (local.length ?? 0); index += 1) {
        const key = local.key?.(index);
        if (key) keys.push(key);
      }
    });
    for (const key of keys) {
      if (!ACCOUNT_SCOPED_ONCE_PREFIXES.some((prefix) => key.startsWith(prefix))) continue;
      if (key.includes("@") || transition === "changed") remove(local, key);
    }
  }
  return removed;
}

// ---------------------------------------------------------------------------
// The tab's observer (browser only; every call is safe on the server).
// ---------------------------------------------------------------------------

export type AccountResetListener = (next: string | null, transition: AccountTransition) => void;

let heldAccount: string | null | undefined;
const listeners = new Set<AccountResetListener>();

/** Subscribe to "empty whatever you hold": called BEFORE the new account's data loads. */
export function onAccountReset(listener: AccountResetListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The account this tab holds data for (undefined until someone reports one). */
export function heldAccountId(): string | null | undefined {
  return heldAccount;
}

function browserStorage(kind: "local" | "session"): ScopeStorage | null {
  try {
    if (typeof window === "undefined") return null;
    return kind === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function clearPageCaches(): void {
  try {
    if (typeof caches === "undefined") return;
    void caches.keys().then((names) =>
      Promise.all(names.filter((name) => ACCOUNT_SCOPED_CACHE_PREFIXES.some((prefix) => name.startsWith(prefix))).map((name) => caches.delete(name))),
    ).catch(() => undefined);
  } catch {
    // No Cache Storage: nothing cached.
  }
}

/**
 * Reports who is signed in now. Pass null only for a real sign-out (the
 * explicit sign-out, or the auth client's SIGNED_OUT event) - a failed
 * lookup is not a sign-out. Returns the transition it caused.
 */
export function observeAccount(next: string | null, accountEmail?: string | null): AccountTransition {
  if (typeof window === "undefined") return "same";
  const local = browserStorage("local");
  let lastMarker: string | null = null;
  safely(() => {
    lastMarker = local?.getItem(LAST_ACCOUNT_KEY) ?? null;
  });
  const transition = accountTransition(heldAccount, lastMarker, next);
  if (transition !== "same" || accountEmail) {
    clearAccountScopedStorage(transition, local, browserStorage("session"), accountEmail);
  }
  if (transition === "changed" || transition === "signedOut") clearPageCaches();
  if (next) safely(() => local?.setItem(LAST_ACCOUNT_KEY, accountMarker(next)));
  heldAccount = next;
  if (resetsMemory(transition)) {
    for (const listener of [...listeners]) {
      try {
        listener(next, transition);
      } catch {
        // One holder failing must not stop the others emptying.
      }
    }
  }
  return transition;
}
