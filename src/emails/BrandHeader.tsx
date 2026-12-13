import { Column, Img, Row, Section, Text } from "@react-email/components";
import * as React from "react";

// Shared black header band for every Turkan Abla email: gold T mark + white
// wordmark. Absolute URL because email clients cannot resolve relative paths.
// See docs/BRAND.md ("Email shell").
export const BRAND_LOGO_URL = "https://www.turkanabla.com/icons/icon-192.png";

export const BrandHeader = () => (
  <Section style={band}>
    <Row>
      <Column align="center" style={cell}>
        <Img src={BRAND_LOGO_URL} width={40} height={40} alt="Turkan Abla" style={logo} />
        <Text style={wordmark}>Turkan Abla</Text>
      </Column>
    </Row>
  </Section>
);

export default BrandHeader;

const band: React.CSSProperties = {
  backgroundColor: "#0a0a0a",
  borderBottom: "3px solid #F2BE71",
};

const cell: React.CSSProperties = {
  padding: "16px 24px",
  textAlign: "center" as const,
};

const logo: React.CSSProperties = {
  display: "inline-block",
  verticalAlign: "middle",
  margin: "0 10px 0 0",
};

const wordmark: React.CSSProperties = {
  display: "inline-block",
  verticalAlign: "middle",
  margin: "0",
  fontSize: "22px",
  lineHeight: "40px",
  color: "#ffffff",
  fontFamily: '"Playfair Display", Georgia, "Times New Roman", serif',
  letterSpacing: "0.5px",
};
