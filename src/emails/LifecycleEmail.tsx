import {
  Body,
  Button,
  Column,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Img,
  Link,
  Preview,
  Row,
  Section,
  Text,
} from "@react-email/components";
import * as React from "react";

import type { Locale } from "@/lib/i18n/config";
import { makeT } from "@/lib/i18n/t";
import { emailMessages } from "@/lib/i18n/messages/emails";
import { BrandHeader } from "./BrandHeader";

// Shared luxe lifecycle-email shell (roadmap Phase 2). The confirmation and
// reminder emails predate this and keep their own bespoke files; every newer
// lifecycle message (cancellation, reschedule, thank-you/review, rebook,
// win-back, birthday) is composed from this one parametrized template so the
// Turkan Abla visual language stays identical without copy-pasting ~430 lines
// of inline styles per email.

export interface LifecycleDetail {
  label: string;
  value: string;
}

export interface LifecycleEmailProps {
  /**
   * The RECIPIENT's language, not the sender's request. Cron jobs and webhooks
   * have no cookie, so bookingEmails.ts reads it off the stored preference and
   * hands it down. Defaults to English.
   */
  locale?: Locale;
  previewText?: string;
  heroImage: string; // filename under /public/emails, e.g. "vogue_booking_confirm.jpg"
  heroAlt?: string;
  eyebrow?: string;
  heading?: string; // "\n" allowed for a deliberate line break
  subheading?: string;
  greetingName?: string;
  intro?: string;
  detailsTitle?: string;
  details?: LifecycleDetail[];
  note?: string; // highlighted callout box
  ctaLabel?: string;
  ctaUrl?: string;
  reviewUrl?: string; // when set, renders a 5-star review prompt row
  outro?: string;
  businessName?: string;
  businessEmail?: string;
  businessPhone?: string;
  /** Marketing sends must carry a one-click opt-out in the footer. */
  unsubscribeUrl?: string;
}

const APP_URL = "https://turkanabla.com";

export const LifecycleEmail = ({
  locale = "en",
  previewText,
  heroImage = "vogue_booking_confirm.jpg",
  heroAlt,
  eyebrow,
  heading,
  subheading,
  greetingName,
  intro = "",
  detailsTitle,
  details,
  note,
  ctaLabel,
  ctaUrl,
  reviewUrl,
  outro,
  businessName = "Turkan Abla",
  businessEmail,
  businessPhone,
  unsubscribeUrl,
}: LifecycleEmailProps) => {
  // Defaults live in the dictionary rather than in the parameter list, so an
  // omitted prop is still rendered in the recipient's language.
  const t = makeT(emailMessages, locale);
  const resolvedPreview = previewText ?? t("shell.defaultPreview");
  const resolvedHeroAlt = heroAlt ?? t("shell.defaultHeroAlt");
  const resolvedEyebrow = eyebrow ?? t("shell.defaultEyebrow");
  const resolvedHeading = heading ?? t("shell.defaultHeading");
  const resolvedGreetingName = greetingName ?? t("shell.defaultName");
  const resolvedDetailsTitle = detailsTitle ?? t("shell.defaultDetailsTitle");

  return (
    <Html>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      </Head>
      <Preview>{resolvedPreview}</Preview>
      <Body style={main}>
        <Container style={container}>
          <BrandHeader />
          <Img
            src={`${APP_URL}/emails/${heroImage}`}
            width={600}
            alt={resolvedHeroAlt}
            style={heroImageStyle}
          />

          <Row>
            <Column style={titleBanner}>
              <Text style={eyebrowStyle}>{resolvedEyebrow}</Text>
              <Heading style={heroHeading}>{resolvedHeading}</Heading>
              {subheading && <Text style={heroSubtext}>{subheading}</Text>}
            </Column>
          </Row>

          <Section style={accentBar} />

          <Row>
            <Column style={bodySection}>
              <Text style={greetingText}>{t("shell.greeting", { name: resolvedGreetingName })}</Text>
              {intro && <Text style={bodyText}>{intro}</Text>}

              {details && details.length > 0 && (
                <Row>
                  <Column style={card}>
                    <Text style={cardTitle}>{resolvedDetailsTitle}</Text>
                    <Hr style={cardDivider} />
                    {details.map((detail, index) => (
                      <React.Fragment key={detail.label}>
                        {index > 0 && <Hr style={thinDivider} />}
                        <Row style={detailRow}>
                          <Column style={detailLabel}>{detail.label}</Column>
                          <Column style={detailValue}>{detail.value}</Column>
                        </Row>
                      </React.Fragment>
                    ))}
                  </Column>
                </Row>
              )}

              {reviewUrl && (
                <Row>
                  <Column style={reviewContainer}>
                    <Text style={reviewPrompt}>{t("shell.reviewPrompt")}</Text>
                    <Link href={reviewUrl} style={starsLink}>
                      ⭐️ ⭐️ ⭐️ ⭐️ ⭐️
                    </Link>
                    <Text style={reviewHint}>{t("shell.reviewHint")}</Text>
                  </Column>
                </Row>
              )}

              {note && <Text style={noteBox}>{note}</Text>}

              {ctaLabel && ctaUrl && (
                <Section style={buttonContainer}>
                  <Button style={ctaButton} href={ctaUrl}>
                    {ctaLabel}
                  </Button>
                </Section>
              )}

              {outro && <Text style={bodyText}>{outro}</Text>}
            </Column>
          </Row>

          <Hr style={hr} />

          <Row>
            <Column style={footerSection}>
              <Text style={footerLogo}>TURKAN ABLA</Text>
              <Text style={footer}>
                {t("shell.footerPlatform")}
                <br />
                {t("shell.footerTagline")}
              </Text>
              {businessEmail && (
                <Text style={contactLine}>
                  {t("shell.contactEmail", { business: businessName })}{" "}
                  <a href={`mailto:${businessEmail}`} style={footerLink}>
                    {businessEmail}
                  </a>
                </Text>
              )}
              {businessPhone && (
                <Text style={contactLine}>
                  {t("shell.contactPhone", { business: businessName })}{" "}
                  <a href={`tel:${businessPhone}`} style={footerLink}>
                    {businessPhone}
                  </a>
                </Text>
              )}
              <Text style={footerLinks}>
                <a href={`${APP_URL}`} style={footerLink}>
                  {t("shell.website")}
                </a>
                {"  •  "}
                <a href={`${APP_URL}/customer`} style={footerLink}>
                  {t("shell.myAccount")}
                </a>
                {unsubscribeUrl && (
                  <>
                    {"  •  "}
                    <a href={unsubscribeUrl} style={footerLink}>
                      {t("shell.unsubscribe")}
                    </a>
                  </>
                )}
              </Text>
            </Column>
          </Row>
        </Container>
      </Body>
    </Html>
  );
};

export default LifecycleEmail;

/* ─────────────────────────────────────────────────────────────────
   Styles — mirrors BookingConfirmationEmail for a consistent look
───────────────────────────────────────────────────────────────── */

const main: React.CSSProperties = {
  backgroundColor: "#f7f7f7",
  fontFamily:
    '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif',
  margin: 0,
  padding: 0,
};

const container: React.CSSProperties = {
  margin: "0 auto",
  maxWidth: "600px",
  width: "100%",
  backgroundColor: "#ffffff",
  border: "1px solid #e5e5e5",
  borderRadius: "12px",
  marginTop: "40px",
  marginBottom: "40px",
  overflow: "hidden" as const,
  boxShadow: "0 4px 24px rgba(0, 0, 0, 0.08)",
};

const heroImageStyle: React.CSSProperties = {
  width: "100%",
  maxWidth: "600px",
  height: "auto",
  display: "block",
  objectFit: "cover" as const,
};

const titleBanner: React.CSSProperties = {
  backgroundColor: "#0a0a0a",
  padding: "36px 40px 28px",
  textAlign: "center" as const,
};

const eyebrowStyle: React.CSSProperties = {
  fontSize: "11px",
  letterSpacing: "3px",
  color: "#F2BE71",
  textTransform: "uppercase" as const,
  marginBottom: "12px",
  marginTop: "0",
};

const heroHeading: React.CSSProperties = {
  fontSize: "30px",
  lineHeight: "1.2",
  fontWeight: "700",
  color: "#ffffff",
  fontFamily: '"Playfair Display", Georgia, "Times New Roman", serif',
  margin: "0 0 12px",
  whiteSpace: "pre-line" as const,
};

const heroSubtext: React.CSSProperties = {
  fontSize: "15px",
  color: "#d4d4d4",
  margin: "0",
  lineHeight: "1.5",
};

const accentBar: React.CSSProperties = {
  backgroundColor: "#F2BE71",
  height: "4px",
  width: "100%",
};

const bodySection: React.CSSProperties = {
  padding: "32px 40px 28px",
};

const greetingText: React.CSSProperties = {
  fontSize: "18px",
  fontWeight: "600",
  color: "#0a0a0a",
  marginBottom: "8px",
  marginTop: "0",
};

const bodyText: React.CSSProperties = {
  fontSize: "15px",
  lineHeight: "24px",
  color: "#555555",
  marginBottom: "20px",
};

const card: React.CSSProperties = {
  backgroundColor: "#f7f7f7",
  border: "1px solid #e5e5e5",
  borderRadius: "10px",
  padding: "24px",
  marginBottom: "28px",
};

const cardTitle: React.CSSProperties = {
  fontSize: "13px",
  fontWeight: "700",
  color: "#8A6414",
  letterSpacing: "1px",
  textTransform: "uppercase" as const,
  margin: "0 0 12px",
};

const cardDivider: React.CSSProperties = {
  borderColor: "#e5e5e5",
  margin: "0 0 16px",
};

const thinDivider: React.CSSProperties = {
  borderColor: "#ececec",
  margin: "10px 0",
};

const detailRow: React.CSSProperties = {
  marginBottom: "0",
};

const detailLabel: React.CSSProperties = {
  fontSize: "13px",
  color: "#999999",
  fontWeight: "500",
  width: "35%",
  paddingRight: "12px",
  verticalAlign: "top" as const,
};

const detailValue: React.CSSProperties = {
  fontSize: "14px",
  color: "#222222",
  fontWeight: "600",
  verticalAlign: "top" as const,
};

const reviewContainer: React.CSSProperties = {
  textAlign: "center" as const,
  backgroundColor: "#f7f7f7",
  border: "1px solid #e5e5e5",
  borderRadius: "10px",
  padding: "24px",
  marginBottom: "28px",
};

const reviewPrompt: React.CSSProperties = {
  fontSize: "16px",
  fontWeight: "600",
  color: "#0a0a0a",
  margin: "0 0 12px",
};

const starsLink: React.CSSProperties = {
  fontSize: "26px",
  letterSpacing: "4px",
  textDecoration: "none",
  display: "block",
};

const reviewHint: React.CSSProperties = {
  fontSize: "12px",
  color: "#999999",
  margin: "12px 0 0",
};

const noteBox: React.CSSProperties = {
  fontSize: "13px",
  color: "#525252",
  textAlign: "center" as const,
  backgroundColor: "#f7f7f7",
  border: "1px solid #e5e5e5",
  borderRadius: "6px",
  padding: "10px 16px",
  marginBottom: "24px",
  lineHeight: "1.5",
};

const buttonContainer: React.CSSProperties = {
  textAlign: "center" as const,
  marginTop: "8px",
  marginBottom: "16px",
};

const ctaButton: React.CSSProperties = {
  backgroundColor: "#0a0a0a",
  borderRadius: "8px",
  color: "#ffffff",
  fontSize: "15px",
  fontWeight: "600",
  textDecoration: "none",
  textAlign: "center" as const,
  display: "inline-block" as const,
  padding: "14px 32px",
  letterSpacing: "0.3px",
};

const hr: React.CSSProperties = {
  borderColor: "#eeeeee",
  margin: "0 0 24px",
};

const footerSection: React.CSSProperties = {
  textAlign: "center" as const,
  padding: "0 40px 32px",
};

const footerLogo: React.CSSProperties = {
  margin: "0 auto 12px",
  fontSize: "12px",
  fontWeight: "700",
  letterSpacing: "2px",
  color: "#8A6414",
  textAlign: "center" as const,
};

const footer: React.CSSProperties = {
  color: "#737373",
  fontSize: "12px",
  textAlign: "center" as const,
  lineHeight: "20px",
  margin: "0 0 8px",
};

const footerLinks: React.CSSProperties = {
  color: "#737373",
  fontSize: "12px",
  textAlign: "center" as const,
  lineHeight: "20px",
  margin: "0",
};

const footerLink: React.CSSProperties = {
  color: "#8A6414",
  textDecoration: "none",
};

const contactLine: React.CSSProperties = {
  color: "#555555",
  fontSize: "12px",
  textAlign: "center" as const,
  lineHeight: "20px",
  margin: "0 0 4px",
};
