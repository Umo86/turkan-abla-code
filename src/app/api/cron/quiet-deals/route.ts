import React from "react";
import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isLocalContactVerificationBypassEnabled, isLocalDevEnvironment } from "@/lib/localEnvironment";
import { safeEqual } from "@/lib/serverAuth";
import { hasEmailMarketingConsent } from "@/lib/marketingConsent";
import { withoutKeepConfirmPending } from "@/lib/keepConfirmGate";
import { unsubscribeUrl as buildUnsubscribeUrl } from "@/lib/marketingEmail";
import { getEmailFrom, getResend } from "@/lib/resendServer";
import { isPublishedBusinessRow } from "@/lib/publicDataSafety.mjs";
import type { BusinessMatchingProfile } from "@/lib/onboarding";
import { storedOffPeakRules, type OffPeakDiscountRule } from "@/lib/offPeakDiscounts";
import { toLocale } from "@/lib/i18n/config";
import { makeT } from "@/lib/i18n/t";
import { quietDealsMessages } from "@/lib/i18n/messages/quietDeals";
import { categoryLabelKey, homeMessages } from "@/lib/i18n/messages/home";
import { QuietDealsDigestEmail } from "@/emails/QuietDealsDigestEmail";
import {
  DIGEST_EXTRA_KEY,
  addDaysToDateString,
  DIGEST_MIN_GAP_DAYS,
  isDigestDue,
  londonDateString,
  matchQuietDeals,
  readDigestSentOn,
  type QuietDealBusiness,
  type QuietDealCustomerPrefs,
} from "@/lib/quietDealAlerts";

export const dynamic = "force-dynamic";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://turkanabla.com";

// Quiet-time deal alerts (see vercel.json crons). Once a day we look for
// customers whose onboarding preferences (services, city, preferred times)
// overlap a published business's quiet-time discount rules, and send them a
// digest - at most once every 7 London calendar days.
//
// MARKETING EMAIL, so:
//   - only customers with recorded, un-withdrawn email marketing consent
//     (hasEmailMarketingConsent, legacy pre-ticked records EXCLUDED);
//   - every message carries the signed one-click unsubscribe link in the
//     footer AND the List-Unsubscribe / List-Unsubscribe-Post headers, exactly
//     as the admin campaign sender does.
// Email only - no SMS credits are touched.
//
// Weekly cap: the London date of the last digest is kept in
// profiles.extra.quietDealsDigest.sentOn. No schema change. The claim is a
// single atomic jsonb_set UPDATE guarded by the previous value, so overlapping
// runs cannot double-send and the write never clobbers other extra keys (e.g. a
// concurrent unsubscribe).
//
// Auth: Vercel Cron sends `Authorization: Bearer ${CRON_SECRET}`.

const MAX_SENDS_PER_SWEEP = 500;
const MAX_DEALS_PER_EMAIL = 5;

function isAuthorized(request: Request): boolean {
  if (isLocalDevEnvironment()) return true;
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // fail closed in production if unconfigured
  const header = request.headers.get("authorization") || "";
  return safeEqual(header, `Bearer ${secret}`);
}

interface BusinessRow {
  id: string;
  business_name: string | null;
  company_name: string | null;
  slug: string | null;
  borough: string | null;
  listing_status: string;
  trust_state: string;
  rating_sum: number | null;
  rating_count: number | null;
  matching_profile: unknown;
  settings: Record<string, unknown> | null;
  extra: Record<string, unknown> | null;
}

/** Same reader the bookings routes price with (storedOffPeakRules: extra, then settings). */
function rulesOf(row: BusinessRow): OffPeakDiscountRule[] {
  return storedOffPeakRules(row.settings, row.extra);
}

async function loadDealBusinesses(): Promise<QuietDealBusiness[]> {
  const admin = getSupabaseAdmin();
  const { data, error } = await admin
    .from("businesses")
    .select("id, business_name, company_name, slug, borough, listing_status, trust_state, rating_sum, rating_count, matching_profile, settings, extra")
    .eq("listing_status", "published")
    .limit(5000);
  if (error) throw new Error(error.message);

  const out: QuietDealBusiness[] = [];
  for (const row of (data ?? []) as BusinessRow[]) {
    if (!isPublishedBusinessRow(row)) continue;
    const rules = rulesOf(row);
    if (rules.length === 0) continue;
    const profile = (row.matching_profile && typeof row.matching_profile === "object" ? row.matching_profile : {}) as Partial<BusinessMatchingProfile>;
    const services = Array.isArray(profile.services) ? profile.services : [];
    const ratingCount = Number(row.rating_count) || 0;
    out.push({
      id: row.id,
      name: row.business_name || row.company_name || "",
      slug: row.slug,
      country: profile.country || "GB",
      city: profile.city || row.borough || "",
      serviceAreaCity: profile.serviceArea?.city || null,
      serviceCategories: services.map((service) => String(service?.category || "")).filter(Boolean),
      rules,
      rating: ratingCount > 0 ? (Number(row.rating_sum) || 0) / ratingCount : 0,
    });
  }
  return out;
}

interface CustomerRow {
  id: string;
  email: string | null;
  display_name: string | null;
  nickname: string | null;
  extra: Record<string, unknown> | null;
  recommendation_preferences: unknown;
}

/**
 * Atomically claim this week's digest for one customer. Returns the previous
 * sentOn (for rollback) when claimed, or `false` when another run got there
 * first / the customer is not due.
 */
async function claimDigest(customerId: string, todayLondon: string): Promise<{ claimed: true; previous: string | null } | { claimed: false }> {
  const admin = getSupabaseAdmin();
  const dueOnOrBefore = addDaysToDateString(todayLondon, -DIGEST_MIN_GAP_DAYS);
  const rows = await admin.sql(
    `with prev as (
       select extra -> '${DIGEST_EXTRA_KEY}' ->> 'sentOn' as sent_on
         from public.profiles where id = $1::uuid
     )
     update public.profiles p
        set extra = jsonb_set(coalesce(p.extra, '{}'::jsonb), '{${DIGEST_EXTRA_KEY}}',
                              jsonb_build_object('sentOn', $2::text, 'sentAt', $3::bigint), true)
       from prev
      where p.id = $1::uuid
        -- Guard on the LIVE row (p), not the CTE snapshot: a concurrent run
        -- blocked on the row lock re-checks this against the committed value
        -- and drops out, which is what makes the claim exactly-once.
        and (p.extra -> '${DIGEST_EXTRA_KEY}' ->> 'sentOn' is null
             or p.extra -> '${DIGEST_EXTRA_KEY}' ->> 'sentOn' !~ '^\\d{4}-\\d{2}-\\d{2}$'
             or p.extra -> '${DIGEST_EXTRA_KEY}' ->> 'sentOn' <= $4::text)
     returning prev.sent_on as previous`,
    [customerId, todayLondon, Date.now(), dueOnOrBefore]
  );
  if (!rows[0]) return { claimed: false };
  const previous = rows[0].previous;
  return { claimed: true, previous: typeof previous === "string" ? previous : null };
}

/** Undo a claim after a failed send so tomorrow's run can retry. */
async function releaseDigest(customerId: string, todayLondon: string, previous: string | null): Promise<void> {
  const admin = getSupabaseAdmin();
  if (previous) {
    await admin.sql(
      `update public.profiles
          set extra = jsonb_set(extra, '{${DIGEST_EXTRA_KEY},sentOn}', to_jsonb($2::text), true)
        where id = $1::uuid and extra -> '${DIGEST_EXTRA_KEY}' ->> 'sentOn' = $3::text`,
      [customerId, previous, todayLondon]
    );
  } else {
    await admin.sql(
      `update public.profiles
          set extra = extra - '${DIGEST_EXTRA_KEY}'
        where id = $1::uuid and extra -> '${DIGEST_EXTRA_KEY}' ->> 'sentOn' = $2::text`,
      [customerId, todayLondon]
    );
  }
}

function businessUrl(slug: string | null, id: string): string {
  return `${APP_URL}/business/${encodeURIComponent(slug || id)}`;
}

async function runQuietDealsSweep() {
  const summary = { customersConsidered: 0, eligible: 0, matched: 0, sent: 0, skipped: 0, suppressed: 0, failed: 0, businessesWithRules: 0 };

  const businesses = await loadDealBusinesses();
  summary.businessesWithRules = businesses.length;
  if (businesses.length === 0) return summary;

  // Fail closed BEFORE claiming anyone: a marketing email without a working
  // unsubscribe link must never go out. unsubscribeUrl throws when
  // EMAIL_UNSUBSCRIBE_SECRET is missing.
  buildUnsubscribeUrl(APP_URL, "00000000-0000-0000-0000-000000000000");

  const admin = getSupabaseAdmin();
  const { data: customers, error } = await admin
    .from("profiles")
    .select("id, email, display_name, nickname, extra, recommendation_preferences")
    .eq("role", "customer")
    // Never to an address that has not been confirmed (verify later).
    .eq("email_verified", true)
    .not("email", "is", null)
    .limit(10000);
  if (error) throw new Error(error.message);
  // "Is this you?" still unanswered: the consent and name in the profile may
  // have been planted by whoever pre-registered her address (keepConfirmGate).
  const recipients = await withoutKeepConfirmPending(admin, (customers ?? []) as CustomerRow[], (row) => row.id);

  const now = Date.now();
  const todayLondon = londonDateString(now);
  const suppressAll = isLocalContactVerificationBypassEnabled();
  const resend = suppressAll ? null : getResend();

  summary.skipped += (customers?.length ?? 0) - recipients.length;
  for (const row of recipients) {
    summary.customersConsidered++;
    if (summary.sent >= MAX_SENDS_PER_SWEEP) {
      summary.skipped++;
      continue;
    }
    const extra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Record<string, unknown>;
    const email = String(row.email || "");
    // Consent first: no consent, no further work and no marker written, so a
    // later opt-in is picked up on the very next run.
    if (!email.includes("@") || !hasEmailMarketingConsent(extra)) {
      summary.skipped++;
      continue;
    }
    if (!isDigestDue(readDigestSentOn(extra), todayLondon)) {
      summary.skipped++;
      continue;
    }
    summary.eligible++;

    const prefs = (row.recommendation_preferences && typeof row.recommendation_preferences === "object"
      ? row.recommendation_preferences
      : null) as QuietDealCustomerPrefs | null;
    const deals = matchQuietDeals(prefs, businesses, { limit: MAX_DEALS_PER_EMAIL });
    if (deals.length === 0) {
      summary.skipped++;
      continue;
    }
    summary.matched++;

    if (suppressAll || !resend) {
      summary.suppressed++;
      continue;
    }

    let claim: Awaited<ReturnType<typeof claimDigest>>;
    try {
      claim = await claimDigest(row.id, todayLondon);
    } catch (claimError) {
      console.error("Quiet-deals claim failed for", row.id, claimError);
      summary.failed++;
      continue;
    }
    if (!claim.claimed) {
      summary.skipped++;
      continue;
    }

    const locale = toLocale(extra.locale);
    const t = makeT(quietDealsMessages, locale);
    const tCategory = makeT(homeMessages, locale);
    // Stored categories are English data values; only the label is translated.
    const categoryLabel = (value: string) => {
      const key = categoryLabelKey(value);
      return key ? tCategory(key) : value;
    };
    const unsubscribe = buildUnsubscribeUrl(APP_URL, row.id);
    const greetingName = String(row.nickname || row.display_name || "").split(" ")[0] || undefined;
    const city = deals[0].city || String(prefs?.city || "");

    try {
      const { error: sendError } = await resend.emails.send({
        from: `Turkan Abla <${getEmailFrom()}>`,
        to: [email],
        subject: t("digest.subject", { count: deals.length }),
        headers: {
          "List-Unsubscribe": `<${unsubscribe}>`,
          // RFC 8058 one-click: mail clients POST to the URL above.
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
        react: React.createElement(QuietDealsDigestEmail, {
          locale,
          greetingName,
          city,
          deals: deals.map((deal) => ({
            businessName: deal.businessName,
            city: deal.city,
            url: businessUrl(deal.slug, deal.businessId),
            bestPercent: deal.bestPercent,
            rules: deal.rules,
            matchedServices: deal.matchedServices.map(categoryLabel),
          })),
          browseUrl: `${APP_URL}/discover`,
          preferencesUrl: `${APP_URL}/customer/dashboard`,
          unsubscribeUrl: unsubscribe,
        }),
      });
      if (sendError) throw new Error(sendError.message);
      summary.sent++;
    } catch (sendError) {
      console.error("Quiet-deals send failed for", row.id, sendError);
      summary.failed++;
      try {
        await releaseDigest(row.id, todayLondon, claim.previous);
      } catch (rollbackError) {
        console.error("Quiet-deals rollback failed for", row.id, rollbackError);
      }
    }
  }

  return summary;
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorised." }, { status: 401 });
  }
  try {
    const summary = await runQuietDealsSweep();
    return NextResponse.json({ ok: true, ...summary });
  } catch (error: unknown) {
    console.error("Quiet-deals cron error:", error);
    const message = error instanceof Error ? error.message : "Quiet-deals sweep failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// Allow POST too, for external schedulers that only POST.
export const POST = GET;
