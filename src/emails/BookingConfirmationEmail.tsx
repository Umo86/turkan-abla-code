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
import { formatMoney } from "@/lib/i18n/format";
import { makeT } from "@/lib/i18n/t";
import { emailMessages } from "@/lib/i18n/messages/emails";
import { BrandHeader } from "./BrandHeader";

interface BookingConfirmationEmailProps {
  /** The recipient's language, resolved by the sender. */
  locale?: Locale;
  customerName?: string;
  businessName?: string;
  serviceName?: string;
  staffName?: string;
  appointmentDate: string;
  appointmentTime: string;
  businessAddress: string;
  businessEmail?: string;
  businessPhone?: string;
  contactPreference?: "email" | "phone" | "either";
  depositAmount?: number;
  /** The booking's currency (GBP, EUR or TRY). Defaults to GBP. */
  currency?: string;
  rescheduleUrl: string;
  rescheduleDeadline?: string;
}

const APP_URL = "https://turkanabla.com";

export const BookingConfirmationEmail = ({
  locale = "en",
  customerName,
  businessName,
  serviceName,
  staffName,
  appointmentDate = "Monday, 14 July 2026",
  appointmentTime = "2:30 PM",
  businessAddress = "London, UK",
  businessEmail,
  businessPhone,
  contactPreference = "either",
  depositAmount,
  currency = "GBP",
  rescheduleUrl = "https://turkanabla.com/reschedule",
  rescheduleDeadline,
}: BookingConfirmationEmailProps) => {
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
        {t("confirm.preview", { service, business, date: appointmentDate })}
      </Preview>
      <Body style={main}>
        <Container style={container}>
          <BrandHeader />
          {/* ── Hero Image ── */}
          {/* www host, not the apex: turkanabla.com 308-redirects to www and
              some email image proxies refuse to follow it. */}
          <Img
            src={`${APP_URL}/emails/vogue_booking_confirm.jpg`}
            width={600}
            alt={t("confirm.heroAlt")}
            style={heroImage}
          />

          {/* ── Overlay Title Banner ── */}
          <Row>
            <Column style={titleBanner}>
              <Text style={eyebrow}>{t("shell.defaultEyebrow")}</Text>
              <Heading style={heroHeading}>{t("confirm.heading")}</Heading>
              <Text style={heroSubtext}>{t("confirm.subheading", { name: customer })}</Text>
            </Column>
          </Row>

          {/* ── Rose Accent Bar ── */}
          <Section style={accentBar} />

          {/* ── Body Content ── */}
          <Row>
            <Column style={bodySection}>
            <Text style={greetingText}>{t("shell.greeting", { name: customer })}</Text>
            <Text style={bodyText}>{t("confirm.intro")}</Text>

            {/* ── Appointment Details Card ── */}
            <Row>
              <Column style={card}>
              <Text style={cardTitle}>{t("confirm.detailsTitle")}</Text>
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
                <Column style={detailValue}>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(businessAddress)}`}
                    style={detailLink}
                  >
                    {businessAddress}
                  </a>
                  {"  "}
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(businessAddress)}`}
                    style={mapHint}
                  >
                    {t("shell.openInMaps")}
                  </a>
                </Column>
              </Row>

              {(contactPreference === "phone" || contactPreference === "either") && businessPhone && (
                <>
                  <Hr style={thinDivider} />
                  <Row style={detailRow}>
                    <Column style={detailLabel}>{t("detail.phone")}</Column>
                    <Column style={detailValue}>
                      <a href={`tel:${businessPhone.replace(/\s+/g, "")}`} style={detailLink}>
                        {businessPhone}
                      </a>
                    </Column>
                  </Row>
                </>
              )}

              {(contactPreference === "email" || contactPreference === "either") && businessEmail && (
                <>
                  <Hr style={thinDivider} />
                  <Row style={detailRow}>
                    <Column style={detailLabel}>{t("detail.email")}</Column>
                    <Column style={detailValue}>
                      <a href={`mailto:${businessEmail}`} style={detailLink}>
                        {businessEmail}
                      </a>
                    </Column>
                  </Row>
                </>
              )}

              {depositAmount != null && depositAmount > 0 && (
                <>
                  <Hr style={thinDivider} />
                  <Row style={detailRow}>
                    <Column style={detailLabel}>{t("detail.deposit")}</Column>
                    <Column style={detailValue}>
                      <Text style={depositBadge}>
                        {t("confirm.depositPaid", {
                          amount: formatMoney(Math.round(depositAmount * 100), currency),
                        })}
                      </Text>
                    </Column>
                  </Row>
                </>
              )}
              </Column>
            </Row>

            {/* ── CTA Button ── */}
            <Section style={buttonContainer}>
              <Button style={ctaButton} href={rescheduleUrl}>
                {t("confirm.cta")}
              </Button>
            </Section>

            {rescheduleDeadline && (
              <Text style={deadlineNote}>
                {t("confirm.deadlineNote", { deadline: rescheduleDeadline })}
              </Text>
            )}

            <Text style={bodyText}>{t("confirm.outro", { business })}</Text>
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
            {/* ── Business Contact Details ── */}
            {(contactPreference === "email" || contactPreference === "either") && businessEmail && (
              <Text style={contactLine}>
                {t("shell.contactEmail", { business })}{" "}
                <a href={`mailto:${businessEmail}`} style={footerLink}>{businessEmail}</a>
              </Text>
            )}
            {(contactPreference === "phone" || contactPreference === "either") && businessPhone && (
              <Text style={contactLine}>
                {t("shell.contactPhone", { business })}{" "}
                <a href={`tel:${businessPhone}`} style={footerLink}>{businessPhone}</a>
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
            </Text>
            </Column>
          </Row>
        </Container>
      </Body>
    </Html>
  );
};

export default BookingConfirmationEmail;

/* ─────────────────────────────────────────────────────────────────
   Styles — inline for maximum email-client compatibility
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
  padding: "32px 40px 24px",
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

const detailLink: React.CSSProperties = {
  color: "#222222",
  textDecoration: "underline",
  textDecorationColor: "#F2BE71",
};

const mapHint: React.CSSProperties = {
  color: "#8A6414",
  fontSize: "12px",
  fontWeight: "600",
  textDecoration: "none",
  whiteSpace: "nowrap" as const,
};

const depositBadge: React.CSSProperties = {
  display: "inline-block" as const,
  backgroundColor: "#e8f5e9",
  color: "#2e7d32",
  fontSize: "13px",
  fontWeight: "700",
  padding: "4px 10px",
  borderRadius: "20px",
  border: "1px solid #c8e6c9",
  margin: "0",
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

const deadlineNote: React.CSSProperties = {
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
