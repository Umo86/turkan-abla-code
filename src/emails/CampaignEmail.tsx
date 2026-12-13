import * as React from "react";
import LifecycleEmail from "./LifecycleEmail";

/**
 * The £50 business email blast, composed from the shared luxe LifecycleEmail
 * shell (AI hero image, Playfair headline, gold accents) so a paid campaign
 * looks exactly as premium as the platform's own emails. The body is the
 * business's plain text, rendered as paragraphs - no HTML injection surface.
 */
export interface CampaignEmailProps {
  subject: string;
  body: string;
  businessName: string;
  businessId: string;
  greetingName: string;
  unsubscribeUrl: string;
}

export const CampaignEmail = ({ subject, body, businessName, businessId, greetingName, unsubscribeUrl }: CampaignEmailProps) => {
  const [intro, ...paragraphs] = body
    .split(/\n{2,}|\r\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  return (
    <LifecycleEmail
      previewText={subject}
      heroImage="vogue_customer_welcome.jpg"
      heroAlt={businessName}
      eyebrow={businessName.toUpperCase()}
      heading={subject}
      greetingName={greetingName || "there"}
      intro={intro || ""}
      outro={paragraphs.join("\n\n") || undefined}
      ctaLabel={`View ${businessName} on Turkan Abla`}
      ctaUrl={`https://turkanabla.com/business/${businessId}`}
      businessName={businessName}
      unsubscribeUrl={unsubscribeUrl}
    />
  );
};

export default CampaignEmail;
