"use client";

import { useState } from "react";
import { trackEvent } from "@/lib/analytics";

type Locale = "en" | "tr";

const CATEGORY_KEYS = ["hair", "nails", "lashes_brows", "makeup", "skin", "massage", "other"] as const;

/** All the form's words, translated by the server page (marketing.ts partnersPage.form.*). */
export interface PartnerFormCopy {
  business: string;
  businessPh: string;
  name: string;
  namePh: string;
  email: string;
  emailPh: string;
  phone: string;
  phonePh: string;
  what: string;
  cats: Record<(typeof CATEGORY_KEYS)[number], string>;
  consent: string;
  cta: string;
  sending: string;
  fine: string;
  doneTitle: string;
  doneBody: string;
  doneWa: string;
  error: string;
}

const input =
  "w-full rounded-xl border border-white/20 bg-white/10 px-4 py-3.5 text-base text-white placeholder:text-gray-400 outline-none transition focus:border-[#F2BE71] focus:bg-white/15";

export default function PartnerForm({ locale, copy, refHandle, whatsapp }: { locale: Locale; copy: PartnerFormCopy; refHandle: string; whatsapp: string | null }) {
  const t = copy;
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState("");
  const [category, setCategory] = useState<string>("");

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setState("sending");
    setError("");
    try {
      const res = await fetch("/api/partner-leads", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          businessName: form.get("businessName"),
          contactName: form.get("contactName"),
          email: form.get("email"),
          phone: form.get("phone"),
          category,
          marketingConsent: form.get("consent") === "on",
          website: form.get("website"),
          ref: refHandle,
          source: refHandle ? "instagram_dm" : "partners_page",
          locale,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t.error);
      trackEvent({
        name: "generate_lead",
        gaParams: { lead_source: refHandle ? "instagram_dm" : "partners_page", category: category || "none", language: locale },
        metaEvent: "Lead",
      });
      setState("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : t.error);
      setState("idle");
    }
  }

  if (state === "done") {
    return (
      <div className="rounded-2xl border border-[#F2BE71]/40 bg-black/50 p-8 text-center backdrop-blur-md">
        <h2 className="font-playfair text-3xl font-bold">{t.doneTitle}</h2>
        <p className="mt-4 text-gray-200">{t.doneBody}</p>
        {whatsapp ? (
          <a
            href={`https://wa.me/${whatsapp}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-6 inline-flex min-h-[48px] items-center justify-center rounded bg-[#25D366] px-6 font-semibold text-black btn-hover"
          >
            {t.doneWa}
          </a>
        ) : null}
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-2xl border border-white/15 bg-black/50 p-6 backdrop-blur-md md:p-8">
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-gray-200">{t.business}</span>
        <input name="businessName" required maxLength={120} autoComplete="organization" placeholder={t.businessPh} className={input} />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-gray-200">{t.name}</span>
        <input name="contactName" required maxLength={120} autoComplete="name" placeholder={t.namePh} className={input} />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-gray-200">{t.email}</span>
        <input name="email" type="email" required maxLength={160} autoComplete="email" inputMode="email" placeholder={t.emailPh} className={input} />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-gray-200">{t.phone}</span>
        <input name="phone" type="tel" required maxLength={30} autoComplete="tel" inputMode="tel" placeholder={t.phonePh} className={input} />
      </label>

      <fieldset>
        <legend className="mb-2 text-sm font-medium text-gray-200">{t.what}</legend>
        <div className="flex flex-wrap gap-2">
          {CATEGORY_KEYS.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setCategory(key)}
              aria-pressed={category === key}
              className={`min-h-[44px] rounded border px-4 text-sm transition ${
                category === key ? "border-[#F2BE71] bg-[#F2BE71] font-semibold text-black" : "border-white/25 bg-white/5 text-gray-100"
              }`}
            >
              {t.cats[key]}
            </button>
          ))}
        </div>
      </fieldset>

      {/* Honeypot, hidden from people. */}
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute left-[-9999px] h-0 w-0 opacity-0" />

      <label className="flex min-h-[44px] cursor-pointer items-start gap-3 py-2.5 text-sm text-gray-300">
        <input name="consent" type="checkbox" className="mt-0.5 h-5 w-5 accent-[#F2BE71]" />
        <span>{t.consent}</span>
      </label>

      {error ? <p className="rounded-lg bg-red-500/20 px-4 py-3 text-sm text-red-100" role="alert">{error}</p> : null}

      <button
        type="submit"
        disabled={state === "sending"}
        className="min-h-[54px] w-full rounded bg-[#F2BE71] text-lg font-bold text-black transition disabled:opacity-60 btn-hover-gold"
      >
        {state === "sending" ? t.sending : t.cta}
      </button>
      <p className="text-center text-xs text-gray-500">{t.fine}</p>
    </form>
  );
}
