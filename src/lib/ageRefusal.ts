// Remembers, for this browser tab only, that a registration was refused for
// age - so the form stays refused instead of accepting a second, older date
// straight afterwards.
//
// What it is NOT: it is not a record of the applicant. It is one flag in
// sessionStorage on their own device (no date of birth, no email, nothing sent
// to the server) and it disappears when the tab is closed. The server stores
// and logs nothing about a refused applicant.

import type { RegistrationAccountType } from "./ageCheck.ts";

const key = (accountType: RegistrationAccountType) => `ta_age_refused_${accountType}`;

export function rememberAgeRefusal(accountType: RegistrationAccountType): void {
  try {
    window.sessionStorage.setItem(key(accountType), "1");
  } catch {
    /* private mode: the refusal still holds for this page load */
  }
}

export function wasAgeRefused(accountType: RegistrationAccountType): boolean {
  try {
    return window.sessionStorage.getItem(key(accountType)) === "1";
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// One honest correction per tab
//
// An adult who mistypes the year (2008 for 1998) used to have to close the
// tab to try again, and nothing said so. After a refusal the form shows the
// date that was entered and offers ONE "That's not right - edit my date of
// birth" per tab; a second refusal is final for the tab. Nothing here is a
// security boundary - the server check (/api/account/bootstrap) decides.
// ---------------------------------------------------------------------------

const correctionKey = (accountType: RegistrationAccountType) => `ta_age_correction_used_${accountType}`;

export function canCorrectAgeRefusal(accountType: RegistrationAccountType): boolean {
  try {
    return window.sessionStorage.getItem(correctionKey(accountType)) !== "1";
  } catch {
    return false;
  }
}

/** Uses up the tab's one correction and re-opens the date of birth. */
export function startAgeCorrection(accountType: RegistrationAccountType): boolean {
  if (!canCorrectAgeRefusal(accountType)) return false;
  try {
    window.sessionStorage.setItem(correctionKey(accountType), "1");
    window.sessionStorage.removeItem(key(accountType));
    return true;
  } catch {
    return false;
  }
}
