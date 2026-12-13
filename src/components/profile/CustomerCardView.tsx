"use client";

import { CalendarCheck, CalendarX, Clock3, Globe2, Lock } from "lucide-react";
import { useLocale, useT } from "@/context/LocaleContext";
import { profilesMessages } from "@/lib/i18n/messages/profiles";
import { formatMonthYear } from "@/lib/i18n/format";
import { cardDisplayName, type CustomerCard } from "@/lib/customerCard";
import PersonAvatar from "./PersonAvatar";

/**
 * The salon card as drawn for a business (Clients panel) and for the
 * customer's own "Preview what salons see" - the SAME component both times,
 * so the preview is exactly what a salon sees. It only ever receives a
 * CustomerCard (src/lib/customerCard.ts), which cannot carry a phone number,
 * email, date of birth, address or another salon's bookings.
 */
export default function CustomerCardView({ card, mode }: { card: CustomerCard; mode: "business" | "preview" }) {
  const t = useT(profilesMessages);
  const { locale } = useLocale();
  const name = cardDisplayName(card);
  const since = card.memberSince ? formatMonthYear(locale, new Date(`${card.memberSince}T00:00:00Z`)) : "";
  const language = card.preferredLanguage === "tr" ? t("card.language.tr") : card.preferredLanguage === "en" ? t("card.language.en") : "";
  const stats = [
    { key: "visits", label: t("card.record.visits"), value: card.record.visits, icon: CalendarCheck, tone: "text-black" },
    { key: "noShows", label: t("card.record.noShows"), value: card.record.noShows, icon: CalendarX, tone: card.record.noShows > 0 ? "text-red-700" : "text-black" },
    { key: "late", label: t("card.record.lateCancellations"), value: card.record.lateCancellations, icon: Clock3, tone: card.record.lateCancellations > 0 ? "text-amber-800" : "text-black" },
  ];
  return (
    <article data-customer-card={mode} className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5">
      <div className="flex items-center gap-4">
        <PersonAvatar value={card.avatar} name={name || "T"} size={56} alt={t("card.avatarAlt")} />
        <div className="min-w-0">
          <p className="truncate font-playfair text-xl font-bold text-gray-900">{name}</p>
          {since && <p className="text-sm text-gray-600">{t("card.memberSince", { date: since })}</p>}
          {language && (
            <p className="mt-0.5 inline-flex items-center gap-1.5 text-sm text-gray-600">
              <Globe2 size={14} aria-hidden="true" className="text-accent-ink" /> {t("card.language", { language })}
            </p>
          )}
        </div>
      </div>

      <h3 className="mt-5 text-xs font-bold uppercase tracking-wide text-gray-600">{t(mode === "business" ? "card.record.business" : "card.record.preview")}</h3>
      <dl className="mt-2 grid grid-cols-3 gap-2">
        {stats.map(({ key, label, value, icon: Icon, tone }) => (
          <div key={key} className="rounded-xl bg-gray-50 p-3 text-center">
            <dt className="flex min-h-[2.5rem] items-center justify-center gap-1 text-xs font-medium leading-tight text-gray-600">
              <Icon size={13} aria-hidden="true" className="hidden shrink-0 sm:block" /> {label}
            </dt>
            <dd className={`mt-1 text-lg font-bold ${tone}`}>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-gray-500">{t("card.record.lateHelp")}</p>

      <h3 className="mt-5 text-xs font-bold uppercase tracking-wide text-gray-600">{t("card.notes.title")}</h3>
      {card.notes ? (
        <p className="mt-1.5 whitespace-pre-line break-words text-sm leading-relaxed text-gray-800">{card.notes}</p>
      ) : (
        <p className="mt-1.5 text-sm text-gray-500">{t("card.notes.none")}</p>
      )}

      {mode === "business" && (
        <p className="mt-4 flex items-start gap-1.5 border-t border-gray-100 pt-3 text-xs text-gray-500">
          <Lock size={13} aria-hidden="true" className="mt-0.5 shrink-0" /> {t("card.business.private")}
        </p>
      )}
    </article>
  );
}
