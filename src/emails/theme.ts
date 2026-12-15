import type { CSSProperties } from "react";

export const emailOrigin = (
  process.env.NEXT_PUBLIC_APP_URL || "https://turkanabla.com"
).replace(/\/$/, "");
export type Seller = { name: string; logo?: string };
const serif = '"Playfair Display", Georgia, "Times New Roman", serif';
export const theme = {
  main: {
    backgroundColor: "#eeeae4",
    fontFamily: "Inter, Arial, sans-serif",
    color: "#201e19",
    margin: 0,
    padding: 0,
  },
  container: {
    margin: "20px auto",
    maxWidth: "600px",
    width: "100%",
    backgroundColor: "#ffffff",
  },
  heroImage: {
    display: "block",
    width: "100%",
    height: "auto",
    maxHeight: "220px",
    objectFit: "cover",
  },
  titleBanner: {
    backgroundColor: "#ffffff",
    padding: "26px 24px 8px",
    textAlign: "center",
  },
  eyebrow: {
    fontSize: "11px",
    fontWeight: 600,
    lineHeight: "16px",
    letterSpacing: "2px",
    color: "#805922",
    textTransform: "uppercase",
    margin: "0 0 8px",
  },
  heroHeading: {
    fontFamily: serif,
    fontSize: "30px",
    fontWeight: 400,
    lineHeight: "1.25",
    color: "#201e19",
    margin: "0 0 10px",
    whiteSpace: "pre-line",
  },
  heroSubtext: {
    color: "#51483e",
    fontSize: "15px",
    lineHeight: "1.5",
    margin: 0,
  },
  bodySection: { padding: "12px 24px 24px" },
  card: {
    backgroundColor: "#faf7f1",
    borderTop: "1px solid #d5ba91",
    padding: "18px",
    marginBottom: "22px",
    overflowWrap: "anywhere",
  },
  ctaButton: {
    display: "block",
    backgroundColor: "#0b0b0b",
    fontSize: "15px",
    fontWeight: 600,
    textAlign: "center",
    color: "#ffffff",
    textDecoration: "none",
    padding: "14px 18px",
  },
} satisfies Record<string, CSSProperties>;
