import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isBrevoConfigured } from "@/lib/brevo";
import { isSmsConfigured } from "@/lib/infobip";
import { isGooglePlacesServerConfigured } from "@/lib/googlePlacesServer";
import { safeEqual } from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

/**
 * Deployment health check: reports which REQUIRED env vars are present
 * (booleans only - never values) and whether the server's Neon connection can
 * actually reach the database. Public on purpose: it exposes nothing an
 * attacker can use, and it turns "some routes 503" into a one-request
 * diagnosis on any deployment.
 */

const REQUIRED_ENV = [
  "DATABASE_URL",
  "NEON_AUTH_BASE_URL",
  "NEXT_PUBLIC_NEON_AUTH_URL",
  "NEXT_PUBLIC_NEON_DATA_API_URL",
  "BLOB_READ_WRITE_TOKEN",
  "RESEND_API_KEY",
  "RESEND_FROM_EMAIL",
  "NEXT_PUBLIC_APP_URL",
  "CRON_SECRET",
  "STRIPE_SECRET_KEY",
  "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "ADMIN_EMAILS",
] as const;

/**
 * ?probe=brevo runs a LIVE check against the Brevo API: is the key valid, and
 * do both configured list ids exist? Booleans and HTTP statuses only - never
 * a key, never a list name. Opt-in via the query param so the routine health
 * ping does not call a third party.
 *
 * Exists because the sync is deliberately fire-and-forget: a wrong key or a
 * mistyped list id fails silently in a function log nobody reads, and the
 * only symptom is "contacts never arrive". This turns that into one request.
 */
async function probeBrevo(): Promise<Record<string, unknown>> {
  if (!isBrevoConfigured()) return { configured: false };
  const headers = { "api-key": process.env.BREVO_API_KEY as string, Accept: "application/json" };
  const result: Record<string, unknown> = { configured: true };
  try {
    const account = await fetch("https://api.brevo.com/v3/account", { headers });
    result.keyValid = account.ok;
    result.keyStatus = account.status;
    for (const [label, envName] of [
      ["customerList", "BREVO_LIST_ID_CUSTOMERS"],
      ["businessList", "BREVO_LIST_ID_BUSINESSES"],
    ] as const) {
      const raw = process.env[envName];
      const id = Number(raw);
      if (!Number.isInteger(id) || id <= 0) {
        // The commonest silent failure: whitespace or a stray character makes
        // Number() return NaN and the sync skips without a trace.
        result[label] = { valid: false, reason: "not a positive integer" };
        continue;
      }
      const list = await fetch(`https://api.brevo.com/v3/contacts/lists/${id}`, { headers });
      result[label] = { valid: list.ok, status: list.status, id };
    }
  } catch (caught) {
    result.error = caught instanceof Error ? caught.message : "unreachable";
  }
  return result;
}

/**
 * The write test - CRON_SECRET-gated because it performs writes. Answers the
 * question the read probe cannot: does an actual contact UPSERT succeed, and
 * if Brevo rejects a payload, what is its stated reason? Upserts a probe
 * contact on the platform's own domain into the customer list, deletes it
 * again, then attempts the QA business's exact payload shape and reports
 * Brevo's error body (Brevo error messages are generic validation sentences -
 * no secrets). Never returns the key; never touches real users.
 */
async function probeBrevoWrite(): Promise<Record<string, unknown>> {
  if (!isBrevoConfigured()) return { configured: false };
  const headers = {
    "api-key": process.env.BREVO_API_KEY as string,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const out: Record<string, unknown> = {};
  const customerList = Number(process.env.BREVO_LIST_ID_CUSTOMERS);
  const businessList = Number(process.env.BREVO_LIST_ID_BUSINESSES);
  try {
    // A: a clean, realistic contact into the customer list, then removed.
    const cleanBody = {
      email: "brevo-probe@turkanabla.com",
      updateEnabled: true,
      listIds: [customerList],
      attributes: { FIRSTNAME: "Probe" },
    };
    const a = await fetch("https://api.brevo.com/v3/contacts", { method: "POST", headers, body: JSON.stringify(cleanBody) });
    const aBody = (await a.json().catch(() => ({}))) as Record<string, unknown>;
    out.cleanUpsert = { status: a.status, ok: a.ok || a.status === 204, code: aBody.code, message: aBody.message };
    const del = await fetch(`https://api.brevo.com/v3/contacts/${encodeURIComponent("brevo-probe@turkanabla.com")}`, { method: "DELETE", headers });
    out.cleanDelete = { status: del.status };

    // B: the QA business's exact shape - example.com email + Ofcom fictional
    // SMS - to capture Brevo's rejection reason for the synthetic data.
    const qaBody = {
      email: "demo.hair.owner@example.com",
      updateEnabled: true,
      listIds: [businessList],
      attributes: { FIRSTNAME: "Demo Hair Owner", SMS: "+447700900020" },
    };
    const b = await fetch("https://api.brevo.com/v3/contacts", { method: "POST", headers, body: JSON.stringify(qaBody) });
    const bBody = (await b.json().catch(() => ({}))) as Record<string, unknown>;
    out.qaShapeUpsert = { status: b.status, ok: b.ok || b.status === 204, code: bBody.code, message: bBody.message };
  } catch (caught) {
    out.error = caught instanceof Error ? caught.message : "unreachable";
  }
  return out;
}

export async function GET(request: Request) {
  const env = Object.fromEntries(
    REQUIRED_ENV.map((name) => [name, Boolean(process.env[name])])
  ) as Record<(typeof REQUIRED_ENV)[number], boolean>;

  let database = "ok";
  try {
    const { error } = await getSupabaseAdmin().from("platform_config").select("key").limit(1);
    if (error) database = `query failed: ${error.message}`;
  } catch (caught) {
    database = caught instanceof Error ? caught.message : "admin client unavailable";
  }

  const missing = REQUIRED_ENV.filter((name) => !env[name]);
  const ok = missing.length === 0 && database === "ok";

  // OPTIONAL integrations: booleans only, never values. These do not affect
  // `ok` - the app runs without them - but "did the deploy actually see the
  // keys" is otherwise unanswerable from outside, because both syncs are
  // deliberately silent no-ops when unconfigured.
  const optional: Record<string, unknown> = {
    brevo: isBrevoConfigured(),
    infobipSms: isSmsConfigured(),
    googlePlaces: isGooglePlacesServerConfigured(),
  };

  const params = new URL(request.url).searchParams;
  // The Brevo probes make OUTBOUND calls, so both the read and the (mutating)
  // write probe are gated behind the cron secret — an anonymous caller must not
  // be able to drive traffic against our Brevo account from this endpoint.
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization") || "";
  const authorizedProbe = Boolean(secret) && safeEqual(auth, `Bearer ${secret}`);
  if (params.get("probe") === "brevo" && authorizedProbe) {
    optional.brevoProbe = await probeBrevo();
    if (params.get("write") === "1") {
      optional.brevoWriteProbe = await probeBrevoWrite();
    }
  }

  // Anonymous callers learn ok/degraded and nothing else. The detailed
  // breakdown (which env vars are missing, raw database errors, configured
  // integrations) is a map of the deployment's soft spots, so it needs the
  // same bearer secret as the probes.
  if (!authorizedProbe) {
    return NextResponse.json(
      { ok },
      { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    { ok, database, env, missing, optional },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  );
}
