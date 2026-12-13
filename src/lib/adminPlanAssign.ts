import { toPlanId, type PlanId, type PlanInterval } from "./plans.ts";

/**
 * Pure validation for the admin plan-assignment route (/api/admin/plan PATCH).
 *
 * Deliberately dependency-free (relative import of the equally dependency-free
 * plans.ts only, no `@/` aliases, no server-only): `node --test` type-strips
 * these modules and cannot resolve aliases, so this is what makes the route's
 * validation testable without a server.
 *
 * The returned patch is the EXACT set of columns the route may write. It can
 * only ever contain plan_id / plan_interval / plan_expires_at - never a
 * stripe_* column - so the invariant "manual assignment never touches Stripe's
 * mirror" is enforced by construction, not by discipline.
 */

export interface PlanAssignmentPatch {
  plan_id: PlanId;
  plan_interval: PlanInterval | null;
  plan_expires_at: string | null;
}

export type PlanAssignmentReason =
  | "missing_business"
  | "invalid_plan"
  | "interval_required"
  | "invalid_interval"
  | "invalid_expiry"
  | "expiry_in_past";

export type PlanAssignmentResult =
  | { ok: true; businessId: string; patch: PlanAssignmentPatch; force: boolean }
  | { ok: false; reason: PlanAssignmentReason };

function isPlanInterval(value: unknown): value is PlanInterval {
  return value === "monthly" || value === "annual";
}

/**
 * Validates a raw request body into a safe vendor_subscriptions patch.
 *
 * Rules:
 *  - planId must survive a toPlanId round-trip: anything the normaliser would
 *    quietly turn into "free" ("gold", "Small", 3) is rejected rather than
 *    silently downgrading the business;
 *  - a paid plan requires an interval (monthly/annual) - it prices the tier;
 *  - planExpiresAt is optional. Absent/null means open-ended (the row is then
 *    judged by its status). When present it must parse and lie in the future;
 *  - downgrading to free clears both interval and expiry - a free row carries
 *    no billing shape.
 */
export function validatePlanAssignment(input: unknown, nowMs: number = Date.now()): PlanAssignmentResult {
  const body = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;

  const businessId = typeof body.businessId === "string" ? body.businessId.trim() : "";
  if (!businessId) return { ok: false, reason: "missing_business" };

  const rawPlan = body.planId;
  if (typeof rawPlan !== "string" || toPlanId(rawPlan) !== rawPlan) {
    return { ok: false, reason: "invalid_plan" };
  }
  const planId = rawPlan as PlanId;

  const force = body.force === true;

  if (planId === "free") {
    // Free carries no billing shape: clearing expiry here is what makes a
    // downgrade final rather than "free until the old expiry date".
    return {
      ok: true,
      businessId,
      force,
      patch: { plan_id: "free", plan_interval: null, plan_expires_at: null },
    };
  }

  const rawInterval = body.planInterval;
  if (rawInterval === undefined || rawInterval === null || rawInterval === "") {
    return { ok: false, reason: "interval_required" };
  }
  if (!isPlanInterval(rawInterval)) return { ok: false, reason: "invalid_interval" };

  let expiresAt: string | null = null;
  const rawExpiry = body.planExpiresAt;
  if (rawExpiry !== undefined && rawExpiry !== null && rawExpiry !== "") {
    if (typeof rawExpiry !== "string") return { ok: false, reason: "invalid_expiry" };
    const parsed = Date.parse(rawExpiry);
    if (!Number.isFinite(parsed)) return { ok: false, reason: "invalid_expiry" };
    if (parsed <= nowMs) return { ok: false, reason: "expiry_in_past" };
    expiresAt = new Date(parsed).toISOString();
  }

  return {
    ok: true,
    businessId,
    force,
    patch: { plan_id: planId, plan_interval: rawInterval, plan_expires_at: expiresAt },
  };
}
