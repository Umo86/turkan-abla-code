import "server-only";

import { createHmac } from "crypto";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { hasEmailMarketingConsent } from "@/lib/marketingConsent";
import { withoutKeepConfirmPending } from "@/lib/keepConfirmGate";

/**
 * Mailing-list plumbing shared by the unsubscribe route, the admin campaign
 * sender and (later) the CRM outreach: who is opted in, and how a recipient
 * opts out from their inbox without signing in.
 */

export function unsubscribeSignature(uid: string): string {
  const secret = process.env.EMAIL_UNSUBSCRIBE_SECRET || "";
  if (!secret) throw new Error("EMAIL_UNSUBSCRIBE_SECRET is not configured. Set it to a long random string.");
  return createHmac("sha256", secret).update(uid).digest("hex");
}

export function unsubscribeUrl(origin: string, uid: string): string {
  return `${origin}/api/email/unsubscribe?uid=${encodeURIComponent(uid)}&sig=${unsubscribeSignature(uid)}`;
}

export interface CampaignRecipient {
  id: string;
  email: string;
  displayName: string;
}

/**
 * Everyone who has GIVEN email marketing consent. Consent is opt-in: absence
 * of a record means OUT, full stop.
 *
 * This used to be the reverse - `marketingOptIn !== false` counted a MISSING
 * key as opted in, so people who had never seen any checkbox were in the
 * audience. That is the opposite of what UK GDPR requires consent to be, and
 * the box that did exist was pre-ticked (also invalid - ICO / Planet49).
 *
 * `includeLegacy` re-admits those old pre-ticked records under PECR's soft
 * opt-in basis. That basis has CONDITIONS - existing customers, similar
 * services, an opt-out offered at collection and in every message - so it is
 * the owner's explicit call, never a default. See the note at the call site in
 * api/admin/campaigns.
 */
export async function campaignAudience(options?: { includeLegacy?: boolean }): Promise<CampaignRecipient[]> {
  const includeLegacy = options?.includeLegacy === true;
  const admin = getSupabaseAdmin();
  const { data, error } = await admin
    .from("profiles")
    .select("id, email, display_name, extra")
    .eq("role", "customer")
    .not("email", "is", null)
    .limit(10000);
  if (error) throw new Error(error.message);

  // "Is this you?" still unanswered: the consent may have been planted by
  // whoever pre-registered her address (keepConfirmGate).
  const rows = await withoutKeepConfirmPending(admin, (data ?? []) as Record<string, unknown>[], (row) => row.id);
  return rows
    .filter((row) => {
      const extra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Record<string, unknown>;
      return hasEmailMarketingConsent(extra, { includeLegacy }) && typeof row.email === "string" && row.email.includes("@");
    })
    .map((row) => ({
      id: String(row.id),
      email: String(row.email),
      displayName: String(row.display_name || ""),
    }));
}
