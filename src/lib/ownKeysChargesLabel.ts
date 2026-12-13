/**
 * r58 round 6 (H4): what the owner's "Card payments" line says for saved own
 * Stripe keys. "On" only when the keys really take card payments on THIS
 * server (status.usable) - never from the stored Stripe flag alone, which
 * stays true for keys this server cannot use (feature off, keys of the other
 * Stripe mode, keys it can no longer decrypt).
 *
 * Dependency-free, for `node --test` and the client component.
 */

export type OwnKeysChargesLabelKey =
  | "ownKeys.status.chargesOn"
  | "ownKeys.status.chargesReentry"
  | "ownKeys.status.chargesOffFeature"
  | "ownKeys.status.chargesOffMode"
  | "ownKeys.status.chargesOff"
  | "ownKeys.status.chargesOffUnusable";

export function ownKeysChargesLabelKey(status: {
  featureOn: boolean;
  chargesEnabled: boolean;
  modeMismatch: boolean;
  needsReentry?: boolean;
  usable?: boolean;
}): OwnKeysChargesLabelKey {
  if (status.usable === true) return "ownKeys.status.chargesOn";
  if (status.needsReentry) return "ownKeys.status.chargesReentry";
  if (!status.featureOn) return "ownKeys.status.chargesOffFeature";
  if (status.modeMismatch) return "ownKeys.status.chargesOffMode";
  if (!status.chargesEnabled) return "ownKeys.status.chargesOff";
  return "ownKeys.status.chargesOffUnusable";
}
