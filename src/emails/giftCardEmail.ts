import type { Locale } from "@/lib/i18n/config";
import { formatLongDate, formatMoney } from "@/lib/i18n/format";
import { makeT } from "@/lib/i18n/t";
import { emailMessages } from "@/lib/i18n/messages/emails";
import { formatGiftCardCode } from "@/lib/giftCards";
import type { LifecycleEmailProps } from "@/emails/LifecycleEmail";

/**
 * The gift-card email's words and layout (LifecycleEmail props), with no
 * database or mail calls, so the dev preview renders exactly what is sent.
 *
 * The code is the first detail row (easy to find and copy), and the callout
 * says how a card is used today: shown at the business, or entered at the
 * business's shop checkout. Booking payments do not take gift cards yet, so
 * nothing here promises that.
 */
export function giftCardEmailContent(input: {
  locale: Locale;
  businessName: string;
  businessUrl: string;
  code: string;
  amountMinor: number;
  currency: string;
  expiresAt: number | null;
  kind: "issued" | "bought" | "gift";
  recipientName?: string;
  fromName?: string;
  message?: string;
}): { subject: string; props: LifecycleEmailProps } {
  const { locale, businessName } = input;
  const t = makeT(emailMessages, locale);
  const amount = formatMoney(input.amountMinor, input.currency);
  const code = formatGiftCardCode(input.code);
  const intro =
    input.kind === "issued"
      ? t("giftCard.introIssued", { business: businessName, amount })
      : input.kind === "gift" && input.fromName
        ? t("giftCard.introGift", { from: input.fromName, business: businessName, amount })
        : t("giftCard.introBought", { business: businessName, amount });
  return {
    subject: t("subject.giftCard", { amount, business: businessName }),
    props: {
      locale,
      previewText: t("giftCard.preview", { amount, business: businessName }),
      heroImage: "vogue_voucher_purchased.jpg",
      heroAlt: t("giftCard.heroAlt"),
      eyebrow: t("giftCard.eyebrow"),
      heading: t("giftCard.heading"),
      subheading: t("giftCard.subheading", { amount, business: businessName }),
      greetingName: input.recipientName || t("shell.defaultName"),
      intro,
      // Without this the shared layout titles the box "Booking details".
      detailsTitle: t("giftCard.detailsTitle"),
      details: [
        { label: t("giftCard.detail.code"), value: code },
        { label: t("giftCard.detail.value"), value: amount },
        { label: t("giftCard.detail.business"), value: businessName },
        ...(input.expiresAt ? [{ label: t("giftCard.detail.expires"), value: formatLongDate(locale, new Date(input.expiresAt)) }] : []),
        ...(input.message ? [{ label: t("giftCard.detail.message"), value: input.message.slice(0, 500) }] : []),
      ],
      note: t("giftCard.howToUse", { business: businessName }),
      ctaLabel: t("giftCard.cta", { business: businessName }),
      ctaUrl: input.businessUrl,
      outro: t("giftCard.outro"),
      businessName,
    },
  };
}
