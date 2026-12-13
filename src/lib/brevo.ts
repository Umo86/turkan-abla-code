/**
 * Brevo (formerly Sendinblue) contact sync for marketing consent.
 *
 * THE CONTRACT. The database is the source of truth for consent
 * (profiles.extra.marketing - see marketingConsent.ts); Brevo mirrors it.
 * Every route that WRITES consent calls syncMarketingConsentToBrevo after the
 * database write succeeds:
 *
 *   - email consent held  -> upsert the contact into the role's list
 *                            (customers and businesses NEVER share a list),
 *                            with the SMS attribute only when the person also
 *                            ticked the text-message box
 *   - email consent gone  -> unlink the contact from BOTH lists
 *
 * FIRE-AND-FORGET, always. A Brevo outage must never break a signup, an
 * onboarding save or a withdrawal - the local record already changed, and this
 * mirror can catch up on the next write (or via the admin backfill).
 *
 * The payload builder is pure and exported so node --test can pin the listing
 * rules without any network. Relative import only - the src/lib test rule.
 */

import { hasEmailMarketingConsent, type MarketingConsent } from "./marketingConsent.ts";

const BREVO_BASE = "https://api.brevo.com/v3";

export type MarketingRole = "customer" | "business";

export function isBrevoConfigured(): boolean {
  return Boolean(
    process.env.BREVO_API_KEY &&
      process.env.BREVO_LIST_ID_CUSTOMERS &&
      process.env.BREVO_LIST_ID_BUSINESSES
  );
}

/** The role decides the list. Staff never sync - they are not a marketing audience. */
export function brevoListIdFor(role: MarketingRole): number {
  const raw = role === "business" ? process.env.BREVO_LIST_ID_BUSINESSES : process.env.BREVO_LIST_ID_CUSTOMERS;
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : 0;
}

/**
 * Brevo's SMS attribute wants an international number. Ours are stored E.164
 * ("+447700900123"); anything that does not look like one is omitted rather
 * than risk a 400 failing the whole contact write.
 */
export function brevoSmsValue(phone: string | null | undefined): string | null {
  const cleaned = String(phone ?? "").trim();
  return /^\+[1-9]\d{6,14}$/.test(cleaned) ? cleaned : null;
}

export interface BrevoSyncInput {
  email: string;
  displayName?: string | null;
  phone?: string | null;
  role: MarketingRole;
  consent: MarketingConsent | null;
}

export type BrevoAction =
  | { kind: "upsert"; body: { email: string; updateEnabled: true; listIds: number[]; attributes: Record<string, string> } }
  | { kind: "unlink"; email: string }
  | { kind: "skip"; reason: string };

/**
 * Pure decision + payload. Legacy records are deliberately NOT synced into
 * Brevo (includeLegacy stays false here): the lists must only ever contain
 * people with valid, recorded opt-in consent - that is the whole point of
 * keeping them in a marketing tool.
 */
export function buildBrevoAction(input: BrevoSyncInput): BrevoAction {
  const email = String(input.email ?? "").trim().toLowerCase();
  if (!email.includes("@")) return { kind: "skip", reason: "no-email" };

  const extraShape = { marketing: input.consent as unknown } as Record<string, unknown>;
  const consented = input.consent ? hasEmailMarketingConsent(extraShape) : false;

  if (!consented) return { kind: "unlink", email };

  const listId = brevoListIdFor(input.role);
  if (!listId) return { kind: "skip", reason: "no-list-id" };

  const attributes: Record<string, string> = {};
  const name = String(input.displayName ?? "").trim();
  if (name) attributes.FIRSTNAME = name.slice(0, 100);
  // The SMS number is saved ONLY alongside SMS consent - collecting a channel
  // into the marketing tool without consent for that channel is exactly what
  // PECR fines are made of.
  const sms = input.consent?.sms === true ? brevoSmsValue(input.phone) : null;
  if (sms) attributes.SMS = sms;

  return {
    kind: "upsert",
    body: { email, updateEnabled: true, listIds: [listId], attributes },
  };
}

async function brevoRequest(path: string, method: string, body: unknown): Promise<Response> {
  return fetch(`${BREVO_BASE}${path}`, {
    method,
    headers: {
      "api-key": process.env.BREVO_API_KEY as string,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/**
 * Mirrors one person's consent state to Brevo. Never throws: failures are
 * logged (without the key and without the body) and swallowed - the caller's
 * database write already succeeded and must stand.
 */
export async function syncMarketingConsentToBrevo(input: BrevoSyncInput): Promise<void> {
  try {
    if (!isBrevoConfigured()) return;

    const action = buildBrevoAction(input);
    if (action.kind === "skip") return;

    if (action.kind === "upsert") {
      let response = await brevoRequest("/contacts", "POST", action.body);
      // Brevo validates the SMS attribute as a REAL mobile number and a value
      // it dislikes 400s the ENTIRE contact write. A phone problem must never
      // cost someone their email-list membership, so retry once without the
      // number - and say so in the log, with Brevo's stated reason.
      if (!response.ok && response.status !== 204 && action.body.attributes.SMS) {
        const reason = (await response.text().catch(() => "")).slice(0, 200);
        console.warn("[brevo] SMS attribute rejected, retrying without it:", response.status, reason, action.body.email);
        const attributes = { ...action.body.attributes };
        delete attributes.SMS;
        response = await brevoRequest("/contacts", "POST", { ...action.body, attributes });
      }
      // 201 created, 204 updated; 400 "Contact already exist" cannot happen
      // with updateEnabled. Anything else is logged for the ops eye.
      if (!response.ok && response.status !== 204) {
        const reason = (await response.text().catch(() => "")).slice(0, 200);
        console.warn("[brevo] contact upsert failed:", response.status, reason, action.body.email);
      }
      return;
    }

    // Withdrawal: take them out of BOTH lists. A 404 means Brevo never knew
    // them, which is the same end state - ignore it.
    const lists = [brevoListIdFor("customer"), brevoListIdFor("business")].filter(Boolean);
    const encoded = encodeURIComponent(action.email);
    const response = await brevoRequest(`/contacts/${encoded}`, "PUT", { unlinkListIds: lists });
    if (!response.ok && response.status !== 404 && response.status !== 204) {
      console.warn("[brevo] contact unlink failed:", response.status, action.email);
    }
  } catch (error) {
    console.warn("[brevo] sync error:", error instanceof Error ? error.message : "unknown");
  }
}
