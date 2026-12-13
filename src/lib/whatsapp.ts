import { sanitizeAndFormatPhone } from "./validation.ts";
import { worldCallingCode } from "./worldCountries.ts";

/**
 * Plain wa.me click-to-chat links. No WhatsApp API: the link just opens the
 * customer's own WhatsApp with the text pre-filled, and they press send.
 */

/** International digits only ("447700900123"), or "" when the number is unusable. */
export function whatsappDigits(rawPhone: string, country: string = "GB"): string {
  const formatted = sanitizeAndFormatPhone(rawPhone, worldCallingCode(country) || "+44");
  return formatted ? formatted.replace(/\D/g, "") : "";
}

/**
 * Can this number have WhatsApp? Landlines cannot (QA L8: the button was
 * built from a salon's 020 number). UK mobiles are 07..., Turkish 05...;
 * other countries' plans are not checked, so they are allowed.
 */
export function isLikelyMobile(digits: string): boolean {
  if (digits.startsWith("44")) return /^447\d{9}$/.test(digits);
  if (digits.startsWith("90")) return /^905\d{9}$/.test(digits);
  return digits.length >= 8;
}

/** Chat with a business. "" when there is no usable (mobile) number. */
export function whatsappChatUrl(rawPhone: string, message: string, country: string = "GB"): string {
  const digits = whatsappDigits(rawPhone, country);
  return digits && isLikelyMobile(digits) ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}` : "";
}

/** Share text with anyone: WhatsApp opens its own contact picker. */
export function whatsappShareUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

/**
 * Business-support chat link (onboarding help). The number comes ONLY from
 * NEXT_PUBLIC_WHATSAPP_NUMBER (inlined at build); "" when unset, so callers
 * hide the link. Pass `raw` in tests.
 */
export function supportWhatsappUrl(message: string, raw: string | undefined = process.env.NEXT_PUBLIC_WHATSAPP_NUMBER): string {
  const digits = (raw || "").replace(/\D/g, "");
  return digits ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}` : "";
}
