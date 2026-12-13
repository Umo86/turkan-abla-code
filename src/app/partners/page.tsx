import type { Metadata } from "next";
import Image from "next/image";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { getServerLocale } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { marketingMessages } from "@/lib/i18n/messages/marketing";
import { PAID_PLAN_TRIAL_MONTHS } from "@/lib/plans";
import PartnerForm, { type PartnerFormCopy } from "./PartnerForm";

/**
 * Founding-partner lead page, linked from Instagram DMs as
 * /partners?ref=<instagram handle>[&lang=tr]. Open behind the coming-soon gate
 * (see ALWAYS_OPEN in src/proxy.ts). Leads go to public.partner_leads via
 * /api/partner-leads.
 */

/** Page copy from the marketing dictionary (partnersPage.*). */
const TRIAL = { trialMonths: PAID_PLAN_TRIAL_MONTHS };

function pageCopy(locale: "en" | "tr") {
  const t = makeT(marketingMessages, locale);
  return {
    title: t("partnersPage.title"),
    description: t("partnersPage.description", TRIAL),
    badge: t("partnersPage.badge"),
    heading: t("partnersPage.heading"),
    sub: t("partnersPage.sub"),
    offer: t("partnersPage.offer", TRIAL),
    offerSub: t("partnersPage.offerSub", TRIAL),
    jump: t("partnersPage.jump"),
    points: [t("partnersPage.point1"), t("partnersPage.point2"), t("partnersPage.point3"), t("partnersPage.point4")],
  };
}

/** Form copy, translated here on the server so the client form ships no dictionary. */
function formCopy(locale: "en" | "tr"): PartnerFormCopy {
  const t = makeT(marketingMessages, locale);
  return {
    business: t("partnersPage.form.business"),
    businessPh: t("partnersPage.form.businessPh"),
    name: t("partnersPage.form.name"),
    namePh: t("partnersPage.form.namePh"),
    email: t("partnersPage.form.email"),
    emailPh: t("partnersPage.form.emailPh"),
    phone: t("partnersPage.form.phone"),
    phonePh: t("partnersPage.form.phonePh"),
    what: t("partnersPage.form.what"),
    cats: {
      hair: t("partnersPage.form.cat.hair"),
      nails: t("partnersPage.form.cat.nails"),
      lashes_brows: t("partnersPage.form.cat.lashes_brows"),
      makeup: t("partnersPage.form.cat.makeup"),
      skin: t("partnersPage.form.cat.skin"),
      massage: t("partnersPage.form.cat.massage"),
      other: t("partnersPage.form.cat.other"),
    },
    consent: t("partnersPage.form.consent"),
    cta: t("partnersPage.form.cta", TRIAL),
    sending: t("partnersPage.form.sending"),
    fine: t("partnersPage.form.fine"),
    doneTitle: t("partnersPage.form.doneTitle"),
    doneBody: t("partnersPage.form.doneBody"),
    doneWa: t("partnersPage.form.doneWa"),
    error: t("partnersPage.form.error"),
  };
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

async function resolveLocale(searchParams: SearchParams): Promise<"en" | "tr"> {
  const lang = first((await searchParams).lang);
  if (lang === "tr" || lang === "en") return lang;
  return (await getServerLocale()) === "tr" ? "tr" : "en";
}

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const t = pageCopy(await resolveLocale(searchParams));
  return { title: t.title, description: t.description, robots: { index: false, follow: false } };
}

export default async function PartnersPage({ searchParams }: { searchParams: SearchParams }) {
  const locale = await resolveLocale(searchParams);
  const t = pageCopy(locale);
  const refHandle = first((await searchParams).ref).replace(/[^a-zA-Z0-9._]/g, "").slice(0, 60);
  const whatsapp = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || "").replace(/\D/g, "") || null;

  return (
    <main className="relative min-h-[100svh] bg-black text-white">
      <div className="fixed inset-0" aria-hidden="true">
        <Image src="/hero.jpg" alt="" fill preload fetchPriority="high" sizes="100vw" className="object-cover object-center opacity-50" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/80 via-black/55 to-black/90" />
      </div>

      <div className="relative z-10 mx-auto flex min-h-[100svh] w-full max-w-5xl flex-col px-5 py-5 md:px-10 md:py-8">
        <header className="flex items-center justify-between">
          <span className="font-playfair text-2xl font-bold">Turkan Abla</span>
          <LanguageSwitcher size="compact" />
        </header>

        <div className="grid flex-1 items-center gap-8 py-8 md:grid-cols-2 md:gap-12">
          <section>
            <span lang={locale} className="inline-block rounded border border-[#F2BE71]/60 bg-black/40 px-4 py-1.5 text-xs font-bold uppercase tracking-[0.15em] text-[#F2BE71]">
              {t.badge}
            </span>
            <h1 className="mt-5 font-playfair text-4xl font-bold leading-tight md:text-5xl">{t.heading}</h1>
            <p className="mt-4 text-base text-gray-200 md:text-lg">{t.sub}</p>

            <div className="mt-6 rounded-2xl border border-[#F2BE71]/40 bg-[#F2BE71]/10 p-5">
              <p className="font-playfair text-3xl font-bold text-[#F2BE71]">{t.offer}</p>
              <p className="mt-1 text-gray-100">{t.offerSub}</p>
            </div>

            <a
              href="#join"
              className="mt-5 flex min-h-[52px] items-center justify-center rounded bg-[#F2BE71] text-lg font-bold text-black md:hidden btn-hover-gold"
            >
              {t.jump}
            </a>

            <ul className="mt-6 space-y-2.5">
              {t.points.map((point) => (
                <li key={point} className="flex items-start gap-3 text-gray-100">
                  <span className="mt-1 text-[#F2BE71]" aria-hidden="true">✓</span>
                  {point}
                </li>
              ))}
            </ul>
          </section>

          <div id="join" className="scroll-mt-6">
            <PartnerForm locale={locale} copy={formCopy(locale)} refHandle={refHandle} whatsapp={whatsapp} />
          </div>
        </div>

        <footer className="pb-2 text-center text-xs text-gray-500">© {new Date().getFullYear()} Turkan Abla</footer>
      </div>
    </main>
  );
}
