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

interface VoucherPurchaseEmailProps {
  /** The recipient's language, resolved by the sender. */
  locale?: Locale;
  customerName?: string;
  offerTitle: string;
  businessName: string;
  code: string;
  amountPaid: number;
  /** The offer's currency (GBP, EUR or TRY). Defaults to GBP. */
  currency?: string;
}

const APP_URL = "https://turkanabla.com";

export const VoucherPurchaseEmail = ({
  locale = "en",
  customerName,
  offerTitle,
  businessName,
  code,
  amountPaid,
  currency = "GBP",
}: VoucherPurchaseEmailProps) => {
  const t = makeT(emailMessages, locale);
  const customer = customerName || t("shell.defaultName");
  // GBP/EUR keep UK digit grouping in both languages - see format.ts.
  const amount = formatMoney(Math.round(amountPaid * 100), currency);

  return (
    <Html>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      </Head>
      <Preview>{t("voucher.preview", { title: offerTitle, code })}</Preview>
      <Body style={main}>
        <Container style={container}>
          <BrandHeader />
          {/* ── Hero Image ── */}
          <Img
            src={`${APP_URL}/emails/vogue_voucher_purchased.jpg`}
            width={600}
            alt={t("voucher.heroAlt")}
            style={heroImage}
          />

          {/* ── Title Banner ── */}
          <Row>
            <Column style={titleBanner}>
              <Text style={eyebrow}>{t("shell.defaultEyebrow")}</Text>
              <Heading style={heroHeading}>{t("voucher.heading")}</Heading>
              <Text style={heroSubtext}>{t("voucher.subheading")}</Text>
            </Column>
          </Row>

          {/* ── Rose Accent Bar ── */}
          <Section style={accentBar} />

          {/* ── Body Content ── */}
          <Row>
            <Column style={bodySection}>
              <Text style={greetingText}>{t("shell.greetingHi", { name: customer })}</Text>
              <Text style={bodyText}>
                {t("voucher.intro", { title: offerTitle, business: businessName, amount })}
              </Text>

              {/* ── Voucher Code Card ── */}
              <Row>
                <Column style={codeCard}>
                  <Text style={codeLabel}>{t("voucher.codeLabel")}</Text>
                  <Text style={codeText}>{code}</Text>
                  <Text style={codeHint}>{t("voucher.codeHint", { business: businessName })}</Text>
                </Column>
              </Row>

              {/* ── Purchase Summary Card ── */}
              <Row>
                <Column style={summaryCard}>
                  <Text style={summaryTitle}>{t("voucher.summaryTitle")}</Text>
                  <Hr style={cardDivider} />
                  <table style={summaryTable} cellPadding={0} cellSpacing={0}>
                    <tr>
                      <td style={summaryLabel}>{t("detail.voucher")}</td>
                      <td style={summaryValue}>{offerTitle}</td>
                    </tr>
                    <tr>
                      <td colSpan={2}>
                        <Hr style={thinDivider} />
                      </td>
                    </tr>
                    <tr>
                      <td style={summaryLabel}>{t("detail.salon")}</td>
                      <td style={summaryValue}>{businessName}</td>
                    </tr>
                    <tr>
                      <td colSpan={2}>
                        <Hr style={thinDivider} />
                      </td>
                    </tr>
                    <tr>
                      <td style={summaryLabel}>{t("detail.amountPaid")}</td>
                      <td style={summaryValueHighlight}>{amount}</td>
                    </tr>
                  </table>
                </Column>
              </Row>

              {/* ── CTA Button ── */}
              <Section style={buttonContainer}>
                <Button
                  style={ctaButton}
                  href={`${APP_URL}/customer/dashboard?tab=vouchers`}
                >
                  {t("voucher.cta")}
                </Button>
              </Section>

              <Text style={bodyText}>{t("voucher.outro")}</Text>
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

export default VoucherPurchaseEmail;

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

/* Voucher code card */
const codeCard: React.CSSProperties = {
  backgroundColor: "#0a0a0a",
  borderRadius: "12px",
  padding: "28px 24px",
  textAlign: "center" as const,
  marginBottom: "24px",
};

const codeLabel: React.CSSProperties = {
  fontSize: "10px",
  letterSpacing: "3px",
  color: "#F2BE71",
  textTransform: "uppercase" as const,
  margin: "0 0 12px",
};

const codeText: React.CSSProperties = {
  fontSize: "32px",
  fontWeight: "700",
  letterSpacing: "4px",
  color: "#ffffff",
  fontFamily: '"Courier New", Courier, monospace',
  margin: "0 0 8px",
};

const codeHint: React.CSSProperties = {
  fontSize: "12px",
  color: "#a3a3a3",
  margin: "0",
};

/* Purchase summary card */
const summaryCard: React.CSSProperties = {
  backgroundColor: "#f7f7f7",
  border: "1px solid #e5e5e5",
  borderRadius: "10px",
  padding: "24px",
  marginBottom: "28px",
};

const summaryTitle: React.CSSProperties = {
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

const summaryTable: React.CSSProperties = {
  width: "100%",
};

const summaryLabel: React.CSSProperties = {
  fontSize: "13px",
  color: "#999999",
  fontWeight: "500",
  paddingRight: "12px",
  verticalAlign: "top" as const,
  width: "35%",
};

const summaryValue: React.CSSProperties = {
  fontSize: "14px",
  color: "#222222",
  fontWeight: "600",
  verticalAlign: "top" as const,
  textAlign: "right" as const,
};

const summaryValueHighlight: React.CSSProperties = {
  fontSize: "16px",
  color: "#8A6414",
  fontWeight: "700",
  verticalAlign: "top" as const,
  textAlign: "right" as const,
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
