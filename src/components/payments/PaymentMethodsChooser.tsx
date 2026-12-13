"use client";

import { Banknote, CreditCard, Layers, Mail } from "lucide-react";
import WhatsAppIcon from "@/components/WhatsAppIcon";
import { useT } from "@/context/LocaleContext";
import { paymentMethodsMessages } from "@/lib/i18n/messages/paymentMethods";
import { PAYMENTS_SUPPORT_EMAIL, choicesForCountry, type PaymentMethodsChoice } from "@/lib/paymentMethods";
import { supportWhatsappUrl } from "@/lib/whatsapp";

/**
 * "How will your customers pay?" - the radio group, shared by the onboarding
 * step and the dashboard payment settings. Outside the Stripe Connect
 * countries (src/lib/markets.ts) it shows the plain explanation instead of a
 * choice.
 *
 * Presentational: the parent owns the value and saving. Each option is a
 * full-width label (well over the 44px touch target).
 */
const ICONS: Record<PaymentMethodsChoice, typeof Banknote> = { cash: Banknote, card: CreditCard, both: Layers };

export function PaymentMethodsOptions({
  country,
  value,
  onChange,
  error,
  name = "payment-methods",
}: {
  country: string;
  value: PaymentMethodsChoice | "";
  onChange: (value: PaymentMethodsChoice) => void;
  error?: string;
  name?: string;
}) {
  const t = useT(paymentMethodsMessages);
  const choices = choicesForCountry(country);

  if (choices.length === 1) {
    return (
      <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
        <p className="flex items-center gap-2 font-bold text-gray-900">
          <Banknote size={18} aria-hidden="true" className="text-accent-ink" /> {t("pm.noCard.title")}
        </p>
        <p className="mt-1 text-sm leading-relaxed text-gray-700">{t("pm.noCard.body")}</p>
      </div>
    );
  }

  return (
    <fieldset aria-describedby={error ? `${name}-error` : undefined}>
      <legend className="sr-only">{t("pm.title")}</legend>
      <div className="space-y-3">
        {choices.map((choice) => {
          const Icon = ICONS[choice];
          const selected = value === choice;
          return (
            <label
              key={choice}
              className={`flex min-h-[44px] cursor-pointer items-start gap-3 rounded-2xl border p-4 transition ${
                selected ? "border-black bg-accent/10" : "border-gray-200 bg-white hover:border-gray-400"
              }`}
            >
              <input
                type="radio"
                name={name}
                value={choice}
                checked={selected}
                onChange={() => onChange(choice)}
                className="mt-1 h-4 w-4 shrink-0 accent-black"
              />
              <span className="min-w-0">
                <span className="flex items-center gap-2 font-bold text-gray-900">
                  <Icon size={18} aria-hidden="true" className="text-accent-ink" /> {t(`pm.choice.${choice}`)}
                </span>
                <span className="mt-0.5 block text-sm leading-relaxed text-gray-600">{t(`pm.choice.${choice}.hint`)}</span>
              </span>
            </label>
          );
        })}
      </div>
      {(value === "card" || value === "both") && <p className="mt-3 text-xs leading-relaxed text-gray-600">{t("pm.cardNote")}</p>}
      {error && (
        <p id={`${name}-error`} role="alert" className="mt-2 text-sm font-semibold text-red-700">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** "Help me set this up": WhatsApp (only when NEXT_PUBLIC_WHATSAPP_NUMBER is set) and email. */
export function PaymentsHelp({ cardAvailable = true }: { cardAvailable?: boolean } = {}) {
  const t = useT(paymentMethodsMessages);
  // Outside the Stripe Connect countries there is no Stripe to connect, so the
  // help line must not promise it.
  const noCard = !cardAvailable;
  const waUrl = supportWhatsappUrl(t("pm.help.waMessage"));
  return (
    <div className="rounded-2xl border border-accent/40 bg-white p-4">
      <p className="font-bold text-gray-900">{t("pm.help.title")}</p>
      <p className="mt-0.5 text-sm text-gray-600">{t(noCard ? "pm.help.bodyNoCard" : "pm.help.body")}</p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {waUrl && (
          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#1FAF5A] px-4 text-sm font-bold text-white transition btn-hover"
          >
            <WhatsAppIcon className="h-4 w-4" /> {t("pm.help.whatsapp")}
          </a>
        )}
        <a
          href={`mailto:${PAYMENTS_SUPPORT_EMAIL}`}
          className="inline-flex min-h-[44px] max-w-full items-center justify-center gap-2 rounded-xl border border-gray-300 px-4 text-sm font-bold text-gray-800 [overflow-wrap:anywhere] transition btn-hover"
        >
          <Mail size={16} aria-hidden="true" /> {t("pm.help.email", { email: PAYMENTS_SUPPORT_EMAIL })}
        </a>
      </div>
    </div>
  );
}
