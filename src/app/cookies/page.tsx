import type { Metadata } from "next";
import StaticPage, { Section } from "@/components/StaticPage";
import { publishedPage } from "@/lib/siteContent";
import { getServerLocale } from "@/utils/locale";

import { intlLocale, type Locale } from "@/lib/i18n/config";

/**
 * Revision date, same convention as /privacy: formatted per locale, never
 * stored as prose. 8 August 2026 is the first publication - the date the
 * consent banner, the AnalyticsScripts gate and this disclosure shipped
 * together. It matches CONSENT_VERSION in src/lib/cookieConsent.ts on purpose:
 * a material change here means new wording, which means a version bump, which
 * re-asks every visitor.
 */
const LAST_UPDATED = new Date(Date.UTC(2026, 7, 8)); // 8 August 2026

function publishedOn(locale: Locale, date: Date): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { day: "numeric", month: "long", year: "numeric" }).format(date);
}

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await publishedPage("cookiePolicy");
  return {
    title: t("cookiePolicy.metaTitle"),
    description: t("cookiePolicy.metaDescription"),
  };
}

interface Row {
  /** Technical identifier - data, never translated. */
  name: string;
  purpose: string;
  duration: string;
  party: string;
}

function CookieTable({ headers, rows }: { headers: [string, string, string, string]; rows: Row[] }) {
  // Phones: each cookie is a card (the shared `table-stack` layout), so the
  // four columns never need a sideways scroll. From 768px it is a table again.
  return (
    <div className="rounded-xl border border-gray-200 md:overflow-x-auto">
      <table className="table-stack min-w-full text-sm text-left">
        <thead className="bg-gray-50 text-gray-900">
          <tr>
            {headers.map((header) => (
              <th key={header} scope="col" className="px-4 py-3 font-semibold whitespace-nowrap">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {rows.map((row) => (
            <tr key={row.name} className="align-top">
              <td className="px-4 py-3 md:whitespace-nowrap">
                <code className="break-all text-xs bg-gray-100 rounded px-1.5 py-0.5">{row.name}</code>
              </td>
              <td data-label={headers[1]} data-stack="block" className="px-4 py-3 md:min-w-[16rem]">{row.purpose}</td>
              <td data-label={headers[2]} className="px-4 py-3 md:whitespace-nowrap">{row.duration}</td>
              <td data-label={headers[3]} data-stack="block" className="px-4 py-3 md:whitespace-nowrap">{row.party}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function CookiePolicyPage() {
  const locale = await getServerLocale();
  const { t } = await publishedPage("cookiePolicy");

  const headers: [string, string, string, string] = [
    t("cookiePolicy.table.name"),
    t("cookiePolicy.table.purpose"),
    t("cookiePolicy.table.duration"),
    t("cookiePolicy.table.party"),
  ];

  // Cookie names, localStorage keys and cache names are technical identifiers
  // (data), so they are literals here rather than translated strings. The
  // sign-in session cookies are set by Neon Auth on its own domain
  // (NEXT_PUBLIC_NEON_AUTH_URL), so they are listed as third party.
  const essentialRows: Row[] = [
    {
      name: "__Secure-neon-auth.session_token (and related __Secure-neon-auth.* cookies)",
      purpose: t("cookiePolicy.row.authPurpose"),
      duration: t("cookiePolicy.dur.session"),
      party: t("cookiePolicy.party.thirdNeon"),
    },
    {
      name: "ta_locale",
      purpose: t("cookiePolicy.row.localePurpose"),
      duration: t("cookiePolicy.dur.oneYear"),
      party: t("cookiePolicy.party.first"),
    },
    {
      name: "ta_cookie_consent",
      purpose: t("cookiePolicy.row.consentPurpose"),
      duration: t("cookiePolicy.dur.oneHundredEightyDays"),
      party: t("cookiePolicy.party.first"),
    },
    // httpOnly, set by the server: src/lib/jobDraft.ts (JOB_DRAFT_TTL_DAYS).
    {
      name: "ta_job_draft",
      purpose: t("cookiePolicy.row.jobDraftPurpose"),
      duration: t("cookiePolicy.dur.sevenDays"),
      party: t("cookiePolicy.party.first"),
    },
    // httpOnly, set by the server: src/lib/verifyLaterServer.ts (DEVICE_MAX_AGE_S).
    {
      name: "ta_reg_device",
      purpose: t("cookiePolicy.row.regDevicePurpose"),
      duration: t("cookiePolicy.dur.thirtyOneDays"),
      party: t("cookiePolicy.party.first"),
    },
    // Pre-launch preview bypass: src/proxy.ts (BYPASS_COOKIE).
    {
      name: "ta_preview",
      purpose: t("cookiePolicy.row.previewPurpose"),
      duration: t("cookiePolicy.dur.thirtyDays"),
      party: t("cookiePolicy.party.first"),
    },
    // Stripe.js (loaded by SaveCardForm on the saved-card screens) sets these
    // two for fraud prevention - strictly necessary for the payment function
    // the visitor requested, but PECR still requires naming them here.
    {
      name: "__stripe_mid",
      purpose: t("cookiePolicy.row.stripeMidPurpose"),
      duration: t("cookiePolicy.dur.oneYear"),
      party: t("cookiePolicy.party.thirdStripe"),
    },
    {
      name: "__stripe_sid",
      purpose: t("cookiePolicy.row.stripeSidPurpose"),
      duration: t("cookiePolicy.dur.thirtyMinutes"),
      party: t("cookiePolicy.party.thirdStripe"),
    },
  ];

  const analyticsRows: Row[] = [
    {
      name: "_ga",
      purpose: t("cookiePolicy.row.gaPurpose"),
      duration: t("cookiePolicy.dur.twoYears"),
      party: t("cookiePolicy.party.thirdGoogle"),
    },
    {
      name: "_ga_*",
      purpose: t("cookiePolicy.row.gaContainerPurpose"),
      duration: t("cookiePolicy.dur.twoYears"),
      party: t("cookiePolicy.party.thirdGoogle"),
    },
    {
      name: "_fbp",
      purpose: t("cookiePolicy.row.fbpPurpose"),
      duration: t("cookiePolicy.dur.ninetyDays"),
      party: t("cookiePolicy.party.thirdMeta"),
    },
    {
      name: "_fbc",
      purpose: t("cookiePolicy.row.fbcPurpose"),
      duration: t("cookiePolicy.dur.ninetyDays"),
      party: t("cookiePolicy.party.thirdMeta"),
    },
  ];

  const storageRows: Row[] = [
    {
      name: "pwa-install-dismissed-at",
      purpose: t("cookiePolicy.row.pwaDismissedPurpose"),
      duration: t("cookiePolicy.dur.untilCleared"),
      party: t("cookiePolicy.party.first"),
    },
    {
      name: "pwa-installed",
      purpose: t("cookiePolicy.row.pwaInstalledPurpose"),
      duration: t("cookiePolicy.dur.untilCleared"),
      party: t("cookiePolicy.party.first"),
    },
    {
      name: "profileNudgeDismissedAt",
      purpose: t("cookiePolicy.row.profileNudgePurpose"),
      duration: t("cookiePolicy.dur.untilCleared"),
      party: t("cookiePolicy.party.first"),
    },
    {
      name: "turkan-abla-static-v1, turkan-abla-pages-v1",
      purpose: t("cookiePolicy.row.swCachePurpose"),
      duration: t("cookiePolicy.dur.untilUpdated"),
      party: t("cookiePolicy.party.first"),
    },
  ];

  return (
    <StaticPage
      eyebrow={t("cookiePolicy.eyebrow")}
      title={t("cookiePolicy.title")}
      updated={publishedOn(locale, (await publishedPage("cookiePolicy")).date ?? LAST_UPDATED)}
      intro={t("cookiePolicy.intro")}
    >
      {/* Same convention as /privacy: English is the operative document. */}
      {locale === "tr" && (
        <p className="text-sm font-semibold text-gray-500">{t("staticPage.turkishNotice")}</p>
      )}

      <Section title={t("cookiePolicy.what.title")}>
        <p>{t("cookiePolicy.what.body")}</p>
      </Section>

      <Section title={t("cookiePolicy.choices.title")}>
        <p>{t("cookiePolicy.choices.body")}</p>
      </Section>

      <Section title={t("cookiePolicy.essential.title")}>
        <p>{t("cookiePolicy.essential.body")}</p>
        <CookieTable headers={headers} rows={essentialRows} />
      </Section>

      <Section title={t("cookiePolicy.analytics.title")}>
        <p>{t("cookiePolicy.analytics.body")}</p>
        <CookieTable headers={headers} rows={analyticsRows} />
      </Section>

      <Section title={t("cookiePolicy.storage.title")}>
        <p>{t("cookiePolicy.storage.body")}</p>
        <CookieTable headers={headers} rows={storageRows} />
      </Section>

      <Section title={t("cookiePolicy.changes.title")}>
        <p>{t("cookiePolicy.changes.body")}</p>
      </Section>

    </StaticPage>
  );
}
