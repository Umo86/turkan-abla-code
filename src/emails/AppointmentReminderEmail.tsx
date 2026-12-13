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

interface AppointmentReminderEmailProps {
  /** The recipient's language, resolved by the sender. */
  locale?: Locale;
  customerName?: string;
  businessName?: string;
  serviceName?: string;
  staffName?: string;
  appointmentDate: string;
  appointmentTime: string;
  businessAddress: string;
  dashboardUrl: string;
}

const APP_URL = "https://turkanabla.com";

export const AppointmentReminderEmail = ({
  locale = "en",
  customerName,
  businessName,
  serviceName,
  staffName,
  appointmentDate = "Tuesday, 15 July 2026",
  appointmentTime = "2:30 PM",
  businessAddress = "London, UK",
  dashboardUrl = "https://turkanabla.com/customer/dashboard?tab=bookings",
}: AppointmentReminderEmailProps) => {
  const t = makeT(emailMessages, locale);
  const customer = customerName || t("shell.defaultName");
  const business = businessName || t("value.theSalon");
  const service = serviceName || t("value.appointment");
  const staff = staffName || t("value.yourSpecialist");

  return (
    <Html>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      </Head>
      <Preview>
        {t("reminderEmail.preview", { service, business, time: appointmentTime })}
      </Preview>
      <Body style={main}>
        <Container style={container}>
          <BrandHeader />
          {/* ── Hero Image ── */}
          <Img
            src={`${APP_URL}/emails/vogue_booking_reminder.jpg`}
            width={600}
            alt={t("reminderEmail.heroAlt")}
            style={heroImage}
          />

          {/* ── Title Banner ── */}
          {/* Row+Column so the padding lands on a <td>; padding on a <Section>
              table is dropped by React Email's cellPadding=0 and the text ends
              up flush against the edge. */}
          <Row>
            <Column style={titleBanner}>
              <Text style={eyebrow}>{t("reminderEmail.eyebrow")}</Text>
              <Heading style={heroHeading}>{t("reminderEmail.heading")}</Heading>
              <Text style={heroSubtext}>{t("reminderEmail.subheading", { name: customer })}</Text>
            </Column>
          </Row>

          {/* ── Rose Accent Bar ── */}
          <Section style={accentBar} />

          {/* ── Body Content ── */}
          <Row>
            <Column style={bodySection}>
              <Text style={greetingText}>{t("shell.greetingHi", { name: customer })}</Text>
              <Text style={bodyText}>{t("reminderEmail.intro")}</Text>

              {/* ── Appointment Details Card ── */}
              <Row>
                <Column style={card}>
                  <Text style={cardTitle}>{t("reminderEmail.detailsTitle")}</Text>
                  <Hr style={cardDivider} />

                  <Row style={detailRow}>
                    <Column style={detailLabel}>{t("detail.service")}</Column>
                    <Column style={detailValue}>{service}</Column>
                  </Row>
                  <Hr style={thinDivider} />

                  <Row style={detailRow}>
                    <Column style={detailLabel}>{t("detail.specialist")}</Column>
                    <Column style={detailValue}>{staff}</Column>
                  </Row>
                  <Hr style={thinDivider} />

                  <Row style={detailRow}>
                    <Column style={detailLabel}>{t("detail.salon")}</Column>
                    <Column style={detailValue}>{business}</Column>
                  </Row>
                  <Hr style={thinDivider} />

                  <Row style={detailRow}>
                    <Column style={detailLabel}>{t("detail.date")}</Column>
                    <Column style={detailValue}>{appointmentDate}</Column>
                  </Row>
                  <Hr style={thinDivider} />

                  <Row style={detailRow}>
                    <Column style={detailLabel}>{t("detail.time")}</Column>
                    <Column style={detailValue}>{appointmentTime}</Column>
                  </Row>
                  <Hr style={thinDivider} />

                  <Row style={detailRow}>
                    <Column style={detailLabel}>{t("detail.address")}</Column>
                    <Column style={detailValue}>{businessAddress}</Column>
                  </Row>
                </Column>
              </Row>

              {/* ── CTA Button ── */}
              <Section style={buttonContainer}>
                <Button style={ctaButton} href={dashboardUrl}>
                  {t("reminderEmail.cta")}
                </Button>
              </Section>

              <Text style={bodyText}>{t("reminderEmail.outro", { business })}</Text>

              <Text style={signoff}>{t("reminderEmail.signoff")}</Text>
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
                <a href={`${APP_URL}`} style={footerLink}>
                  {t("shell.website")}
                </a>
                {"  •  "}
                <a href={`${APP_URL}/customer`} style={footerLink}>
                  {t("shell.myAccount")}
                </a>
              </Text>
            </Column>
          </Row>
        </Container>
      </Body>
    </Html>
  );
};

export default AppointmentReminderEmail;

/* ─────────────────────────────────────────────────────────────────
   Styles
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

const heroImage: React.CSSProperties = {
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

const eyebrow: React.CSSProperties = {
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

const signoff: React.CSSProperties = {
  fontSize: "16px",
  lineHeight: "24px",
  color: "#0a0a0a",
  fontWeight: "600",
  marginBottom: "8px",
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

const buttonContainer: React.CSSProperties = {
  textAlign: "center" as const,
  marginTop: "8px",
  marginBottom: "24px",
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
