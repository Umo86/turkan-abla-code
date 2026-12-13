import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import type { PlanInterval } from "@/lib/plans";

/**
 * Starts (or changes) a Small/Big plan from the browser. Redirects to Stripe
 * Checkout when a payment method is needed; resolves "changed"/"unchanged"
 * when an existing plan subscription was switched in place (prorated).
 */
export async function requestPlanCheckout(
  planId: "small" | "big",
  interval: PlanInterval
): Promise<"redirecting" | "changed" | "unchanged"> {
  const token = await getSupabaseAccessToken();
  if (!token) throw new Error("Please sign in again.");
  const response = await fetch("/api/billing/plan", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(await getAppCheckHeader().catch(() => ({}))),
    },
    body: JSON.stringify({ planId, interval }),
  });
  const result = (await response.json().catch(() => ({}))) as { url?: string; status?: string; error?: string };
  if (!response.ok) throw new Error(result.error || "The plan could not be started.");
  if (result.url) {
    window.location.href = result.url;
    return "redirecting";
  }
  return result.status === "unchanged" ? "unchanged" : "changed";
}
