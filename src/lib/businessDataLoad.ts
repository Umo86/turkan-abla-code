/**
 * When BusinessProvider (root layout) must (re)load a user's business data.
 * Pure, so the rule is unit tested (tests/r27-live-fixes.test.mjs).
 *
 * - a load already running for this user (and not superseded) is reused;
 * - a finished load for this user that found the business row is reused
 *   unless `force` (fresh from the sign-up wizard);
 * - a finished load that found NO business row (signed in on wizard step 1,
 *   before the business existed), a load for another user, or nothing at all
 *   means: load now.
 */
export interface BusinessLoadState {
  inFlight: { userId: string; generation: number } | null;
  currentGeneration: number;
  loadedFor: { userId: string; hadBusiness: boolean } | null;
}

export function shouldLoadBusinessData(state: BusinessLoadState, userId: string, force = false): boolean {
  const { inFlight, currentGeneration, loadedFor } = state;
  if (inFlight && inFlight.userId === userId && inFlight.generation === currentGeneration) return false;
  if (!force && loadedFor && loadedFor.userId === userId && loadedFor.hadBusiness) return false;
  return true;
}
