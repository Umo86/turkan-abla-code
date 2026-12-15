import { theme, emailOrigin } from "./theme";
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

interface BusinessWelcomeEmailProps {
  /** The recipient's language, resolved by the sender. */
  locale?: Locale;
  businessName?: string;
  ownerName?: string;
  /**
   * The business's country can have a Stripe account (not Turkey). When it
   * cannot, the "take card payments" step becomes "customers pay at your
   * salon". Defaults to true.
   */
  cardAvailable?: boolean;
}

const APP_URL = emailOrigin;

export const BusinessWelcomeEmail = ({
  locale = "en",
  businessName,
  ownerName,
  cardAvailable = true,
}: BusinessWelcomeEmailProps) => {
  const t = makeT(emailMessages, locale);
  const business = businessName || t("value.yourBusiness");
  const owner = ownerName?.trim() || business;

  return (
    <Html>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      </Head>
      <Preview>{t("businessWelcome.preview", { business })}</Preview>
      <Body style={main}>
        <Container style={container}>
          <BrandHeader />
          {/* ── Hero Image ── */}
          <Img
            src={`${APP_URL}/emails/vogue_business_welcome.jpg`}
            width={600}
            alt={t("businessWelcome.heroAlt")}
            style={heroImage}
          />

          {/* ── Title Banner ── */}
          <Row>
            <Column style={titleBanner}>
              <Text style={eyebrow}>{t("businessWelcome.eyebrow")}</Text>
              <Heading style={heroHeading}>{t("businessWelcome.heading")}</Heading>
              <Text style={heroSubtext}>{t("businessWelcome.subheading", { business })}</Text>
            </Column>
          </Row>

          {/* ── Rose Accent Bar ── */}

          {/* ── Body Content ── */}
          <Row>
            <Column style={bodySection}>
              <Text style={greetingText}>{t("shell.greetingHi", { name: owner })}</Text>
              <Text style={bodyText}>{t("businessWelcome.intro", { business })}</Text>

              {/* ── Next Steps Card ── */}
              <Row>
                <Column style={card}>
                  <Text style={cardTitle}>{t("businessWelcome.cardTitle")}</Text>
                  <Hr style={cardDivider} />
                  <Text style={bulletItem}><strong>{t("businessWelcome.step1Label")}</strong> {t("businessWelcome.step1Body")}</Text>
                  <Text style={bulletItem}><strong>{t("businessWelcome.step2Label")}</strong> {t("businessWelcome.step2Body")}</Text>
                  <Text style={bulletItem}><strong>{t("businessWelcome.step3Label")}</strong> {t("businessWelcome.step3Body")}</Text>
                  <Text style={bulletItem}>
                    {!cardAvailable ? (
                      <><strong>{t("businessWelcome.step4Label")}</strong> {t("businessWelcome.step4BodyCash")}</>
                    ) : (
                      <><strong>{t("businessWelcome.step4Label")}</strong> {t("businessWelcome.step4Body")}</>
                    )}
                  </Text>
                </Column>
              </Row>

              {/* ── CTA Button ── */}
              {/* /dashboard, not /business/dashboard - the latter does not exist
                  and falls through to the salon-profile not-found page. */}
              <Section style={buttonContainer}>
                <Button style={ctaButton} href={`${APP_URL}/dashboard`}>
                  {t("businessWelcome.cta")}
                </Button>
              </Section>

              <Text style={bodyText}>{t("businessWelcome.outro")}</Text>
              <Text style={signoff}>{t("businessWelcome.signoff")}</Text>
            </Column>
          </Row>

          <Hr style={hr} />

          {/* ── Footer ── */}
          <Row>
            <Column style={footerSection}>
              <Text style={footerLogo}>TURKAN ABLA</Text>
              <Text style={footer}>
                {t("shell.footerPlatform")}
                <br />
                {t("shell.footerTagline")}
              </Text>
              <Text style={footerLinks}>
                <a href={`${APP_URL}`} style={footerLink}>{t("shell.website")}</a>
                {"  •  "}
                <a href={`${APP_URL}/dashboard`} style={footerLink}>{t("shell.businessDashboard")}</a>
              </Text>
            </Column>
          </Row>
        </Container>
      </Body>
    </Html>
  );
};

export default BusinessWelcomeEmail;

/* ─────────────────────────────────────────────────────────────────
   Styles
───────────────────────────────────────────────────────────────── */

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

const signoff: React.CSSProperties = {
  fontSize: "16px",
  lineHeight: "24px",
  color: "#0a0a0a",
  fontWeight: "600",
  marginBottom: "8px",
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

const bulletItem: React.CSSProperties = {
  fontSize: "14px",
  lineHeight: "22px",
  color: "#333333",
  margin: "0 0 12px",
  paddingLeft: "4px",
};

const buttonContainer: React.CSSProperties = {
  textAlign: "center" as const,
  marginTop: "8px",
  marginBottom: "24px",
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

const { main, container, heroImage, titleBanner, eyebrow, heroHeading, heroSubtext, bodySection, card, ctaButton } = theme;
