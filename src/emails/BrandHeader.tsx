import { Img, Section, Text } from "@react-email/components";
import * as React from "react";
import { emailOrigin, type Seller } from "./theme";

export const BRAND_LOGO_URL = emailOrigin + "/icons/icon-192.png";

export function BrandHeader({ seller }: { seller?: Seller }) {
  const size = seller ? 22 : 36;
  return (
    <>
      {seller && (
        <Section
          style={{
            backgroundColor: "#ffffff",
            padding: "24px 16px 18px",
            textAlign: "center",
          }}
        >
          {seller.logo && (
            <Img
              src={seller.logo}
              alt={seller.name}
              width={88}
              height={88}
              style={{
                display: "block",
                margin: "0 auto 10px",
                objectFit: "contain",
              }}
            />
          )}
          <Text
            style={{
              fontFamily: '"Playfair Display", Georgia, serif',
              fontSize: "29px",
              lineHeight: "36px",
              margin: 0,
              color: "#201e19",
            }}
          >
            {seller.name}
          </Text>
        </Section>
      )}
      <Section
        style={{
          backgroundColor: "#080808",
          borderBottom: "2px solid #c9a368",
          padding: seller ? "7px" : "13px",
          textAlign: "center",
        }}
      >
        <Img
          src={BRAND_LOGO_URL}
          width={size}
          height={size}
          alt="T"
          style={{
            display: "inline-block",
            verticalAlign: "middle",
            marginRight: "9px",
          }}
        />
        <Text
          style={{
            display: "inline-block",
            verticalAlign: "middle",
            margin: 0,
            fontSize: seller ? "14px" : "22px",
            lineHeight: size + "px",
            color: "#ffffff",
            fontFamily: '"Playfair Display", Georgia, serif',
          }}
        >
          Turkan Abla
        </Text>
      </Section>
    </>
  );
}
export default BrandHeader;
