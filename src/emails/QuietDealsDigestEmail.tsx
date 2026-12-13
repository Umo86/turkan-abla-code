import {
  Body,
  Button,
  Column,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Link,
  Preview,
  Row,
  Section,
  Text,
} from "@react-email/components";
import * as React from "react";

import type { Locale } from "@/lib/i18n/config";
import { makeT } from "@/lib/i18n/t";
import { formatTime } from "@/lib/i18n/format";
import { quietDealsMessages, type QuietDealsKey } from "@/lib/i18n/messages/quietDeals";
import type { OffPeakDiscountRule } from "@/lib/offPeakDiscounts";
import { BrandHeader } from "./BrandHeader";

/**
 * Weekly "quiet-time deals near you" digest (api/cron/quiet-deals).
 *
 * A MARKETING email: it is only ever sent to customers with recorded email
 * marketing consent, and it always carries the signed one-click unsubscribe
 * link in the footer (plus the List-Unsubscribe headers the sender sets).
 *
 * Brand palette: Black #0a0a0a (headline band, CTA), Gold #F2BE71
 * (accents), light grey #f7f7f7 (canvas). Business names and rule labels are the
 * business's own words and are rendered as-is, never translated.
 */

export interface QuietDealsDigestItem {
  businessName: string;
  city: string;
  url: string;
  bestPercent: number;
  rules: OffPeakDiscountRule[];
  matchedServices: string[];
}

export interface QuietDealsDigestEmailProps {
  locale?: Locale;
  greetingName?: string;
  city: string;
  deals: QuietDealsDigestItem[];
  browseUrl: string;
  preferencesUrl: string;
  unsubscribeUrl: string;
}

const ROSE = "#0a0a0a"; // legacy name: brand black (banner, CTA)
const GOLD = "#F2BE71";
const GOLD_INK = "#8A6414"; // gold for small text on white (AA)
const CREAM = "#f7f7f7";
const INK = "#0a0a0a";

const WEEK_ORDER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const WEEKDAYS = WEEK_ORDER.slice(0, 5);

/** "Mon–Fri", "Every day", or "Mon, Wed, Sat" in the reader's language. */
export function describeDays(days: string[], t: (key: QuietDealsKey) => string): string {
  const set = new Set(days);
  const ordered = WEEK_ORDER.filter((day) => set.has(day));
  if (ordered.length === 7) return t("day.everyDay");
  if (ordered.length === 5 && WEEKDAYS.every((day) => set.has(day))) return t("day.weekdays");
  return ordered.map((day) => t(`day.${day}` as QuietDealsKey)).join(", ");
}

export const QuietDealsDigestEmail = ({
  locale = "en",
  greetingName,
  city,
  deals,
  browseUrl,
  preferencesUrl,
  unsubscribeUrl,
}: QuietDealsDigestEmailProps) => {
  const t = makeT(quietDealsMessages, locale);

  return (
    <Html lang={locale}>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      </Head>
      <Preview>{t("digest.preview")}</Preview>
      <Body style={main}>
        <Container style={container}>
          <BrandHeader />
          <Section style={banner}>
            <Text style={eyebrow}>{t("digest.eyebrow")}</Text>
            <Heading style={heading}>{t("digest.heading")}</Heading>
          </Section>
          <Section style={goldBar} />

          <Section style={bodySection}>
            <Text style={greeting}>{t("digest.greeting", { name: greetingName || t("digest.defaultName") })}</Text>
            <Text style={bodyText}>{t("digest.intro", { city })}</Text>

            {deals.map((deal) => (
              <Section key={deal.url} style={card}>
                <Row>
                  <Column>
                    <Text style={dealName}>{deal.businessName}</Text>
                    <Text style={dealCity}>{deal.city}</Text>
                  </Column>
                  <Column align="right" style={{ verticalAlign: "top", width: "40%" }}>
                    <Text style={badge}>{t("digest.upTo", { percent: deal.bestPercent })}</Text>
                  </Column>
                </Row>
                <Hr style={thinRule} />
                {deal.rules.slice(0, 3).map((rule) => (
                  <Text key={rule.id || `${rule.startTime}-${rule.endTime}-${rule.days.join("")}`} style={ruleLine}>
                    {t("digest.ruleLine", {
                      percent: Math.round(Number(rule.discountPercent)),
                      days: describeDays(rule.days, t),
                      start: formatTime(locale, rule.startTime),
                      end: formatTime(locale, rule.endTime),
                    })}
                  </Text>
                ))}
                {deal.matchedServices.length > 0 && (
                  <Text style={servicesLine}>{t("digest.services", { services: deal.matchedServices.join(", ") })}</Text>
                )}
                <Section style={{ marginTop: "12px" }}>
                  <Button href={deal.url} style={ctaButton}>
                    {t("digest.cta")}
                  </Button>
                </Section>
              </Section>
            ))}

            <Section style={{ textAlign: "center" as const, marginTop: "8px" }}>
              <Link href={browseUrl} style={goldLink}>
                {t("digest.browseAll")}
              </Link>
            </Section>
          </Section>

          <Hr style={footerRule} />
          <Section style={footerSection}>
            <Text style={footerLogo}>✦ TURKAN ABLA</Text>
            <Text style={footerText}>{t("digest.footerTagline")}</Text>
            <Text style={footerText}>{t("digest.why")}</Text>
            <Text style={footerLinks}>
              <Link href={preferencesUrl} style={footerLink}>
                {t("digest.preferences")}
              </Link>
              {"  •  "}
              <Link href={unsubscribeUrl} style={footerLink}>
                {t("digest.unsubscribe")}
              </Link>
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
};

export default QuietDealsDigestEmail;

/* ───────────────────────── styles ───────────────────────── */

const main: React.CSSProperties = {
  backgroundColor: CREAM,
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  margin: 0,
  padding: "24px 0",
};

const container: React.CSSProperties = {
  margin: "0 auto",
  maxWidth: "600px",
  width: "100%",
  backgroundColor: "#ffffff",
  border: `1px solid #e5e5e5`,
  borderRadius: "12px",
  overflow: "hidden" as const,
};

const banner: React.CSSProperties = {
  backgroundColor: ROSE,
  padding: "36px 32px 28px",
  textAlign: "center" as const,
};

const eyebrow: React.CSSProperties = {
  fontSize: "11px",
  letterSpacing: "3px",
  color: GOLD,
  margin: "0 0 12px",
};

const heading: React.CSSProperties = {
  fontSize: "28px",
  lineHeight: "1.25",
  fontWeight: 700,
  color: "#ffffff",
  fontFamily: '"Playfair Display", Georgia, "Times New Roman", serif',
  margin: 0,
  whiteSpace: "pre-line" as const,
};

const goldBar: React.CSSProperties = { backgroundColor: GOLD, height: "4px", width: "100%" };

const bodySection: React.CSSProperties = { padding: "28px 32px 12px" };

const greeting: React.CSSProperties = { fontSize: "18px", fontWeight: 600, color: INK, margin: "0 0 8px" };

const bodyText: React.CSSProperties = { fontSize: "15px", lineHeight: "24px", color: "#555555", margin: "0 0 20px" };

const card: React.CSSProperties = {
  backgroundColor: CREAM,
  border: "1px solid #e5e5e5",
  borderLeft: `4px solid ${GOLD}`,
  borderRadius: "10px",
  padding: "18px 20px",
  marginBottom: "16px",
};

const dealName: React.CSSProperties = {
  fontSize: "18px",
  fontWeight: 700,
  color: INK,
  fontFamily: '"Playfair Display", Georgia, serif',
  margin: 0,
};

const dealCity: React.CSSProperties = { fontSize: "13px", color: "#737373", margin: "2px 0 0" };

const badge: React.CSSProperties = {
  display: "inline-block",
  backgroundColor: ROSE,
  color: "#ffffff",
  fontSize: "12px",
  fontWeight: 700,
  borderRadius: "999px",
  padding: "4px 10px",
  margin: 0,
};

const thinRule: React.CSSProperties = { borderColor: "#e5e5e5", margin: "12px 0" };

const ruleLine: React.CSSProperties = { fontSize: "14px", color: INK, margin: "0 0 4px", lineHeight: "20px" };

const servicesLine: React.CSSProperties = { fontSize: "13px", color: "#737373", margin: "6px 0 0" };

const ctaButton: React.CSSProperties = {
  backgroundColor: ROSE,
  borderRadius: "8px",
  color: "#ffffff",
  fontSize: "14px",
  fontWeight: 600,
  textDecoration: "none",
  display: "inline-block" as const,
  padding: "10px 20px",
};

const goldLink: React.CSSProperties = { color: ROSE, fontSize: "14px", fontWeight: 600, textDecoration: "underline" };

const footerRule: React.CSSProperties = { borderColor: "#e5e5e5", margin: "8px 0 20px" };

const footerSection: React.CSSProperties = { padding: "0 32px 28px", textAlign: "center" as const };

const footerLogo: React.CSSProperties = { fontSize: "12px", fontWeight: 700, letterSpacing: "2px", color: GOLD_INK, margin: "0 0 8px" };

const footerText: React.CSSProperties = { fontSize: "12px", lineHeight: "18px", color: "#737373", margin: "0 0 8px" };

const footerLinks: React.CSSProperties = { fontSize: "12px", color: "#737373", margin: 0 };

const footerLink: React.CSSProperties = { color: ROSE, textDecoration: "underline" };
