import type { Metadata } from "next";
import Link from "next/link";
import { Check, ChevronDown, Sparkles } from "lucide-react";
import PlanCard from "@/components/PlanCard";
import CompetitorComparison from "@/components/marketing/CompetitorComparison";
import {
  FREE_BOOKING_LIMIT,
  FREE_STAFF_LIMIT,
  PLAN_VARS,
  SMALL_MONTHLY,
  addOnRows,
  businessPricingCards,
  pricingRows,
} from "@/lib/pricingCopy";
import { PLANS, planName } from "@/lib/plans";
import PlanTierMark from "@/components/PlanTierMark";
import { EMAIL_PACKS, EMAIL_PACK_ORDER, SMS_PACKS, SMS_PACK_ORDER, formatGbp, pencePerCredit, pencePerEmail } from "@/lib/billingCatalogue";
import { EMAIL_PER_MONTH } from "@/lib/plans";
import { Hero, FAQAccordion, CTABand } from "@/components/marketing/MarketingShell";
import { serverT } from "@/utils/serverT";
import { getServerLocale } from "@/utils/locale";
import { marketingMessages } from "@/lib/i18n/messages/marketing";
import { formatNumber } from "@/lib/i18n/format";

const REGISTER_HREF = "/business/start";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(marketingMessages);
  return {
    title: t("pricing.metaTitle"),
    description: t("pricing.metaDescription", { ...PLAN_VARS, count: FREE_BOOKING_LIMIT, price: SMALL_MONTHLY }),
  };
}

/**
 * One page, one set of plans (owner decision, 5 Dec 2026): Bronze, Silver
 * and Gold at the same prices for every business in every country, billed in
 * GBP, with no commission anywhere and a two-month free trial on the first
 * paid plan.
 */
export default async function PricingPage() {
  const locale = await getServerLocale();
  const t = await serverT(marketingMessages);

  const cards = businessPricingCards(t, locale);
  const rows = pricingRows(t, locale);
  const addOns = addOnRows(t);

  const proof = [
    { figure: formatGbp(PLANS.free.monthlyMinor), label: t("pricing.proof.startLabel") },
    { figure: String(FREE_BOOKING_LIMIT), label: t("pricing.proof.bookingsLabel") },
    { figure: t("pricing.proof.setupFigure"), label: t("pricing.proof.setupLabel") },
  ];

  const planCards = (
    <section aria-labelledby="plans-heading" className="container-page pb-16 pt-12 md:pb-24 md:pt-16">
      <h2 id="plans-heading" className="sr-only">{t("pricing.plans.heading")}</h2>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-3 md:gap-6">
        {cards.map((card) => (
          <PlanCard
            key={card.planId ?? card.name}
            plan={card}
            action={
              <>
                <Link href={card.planId && card.planId !== "free" ? REGISTER_HREF + "?plan=" + card.planId : REGISTER_HREF} className="btn-rose w-full">
                  {card.planId === "free" ? t("shell.startFree") : t("pricing.getStarted")}
                </Link>
                {/* Existing businesses buy or switch plans from the
                    dashboard billing panel (Stripe Checkout, GBP). */}
                {/* Bronze keeps an empty slot of the same height so the
                    three buttons line up across the row. */}
                {card.planId !== "free" ? (
                  <Link
                    href={"/dashboard?tab=settings&plan=" + card.planId}
                    className="mt-1 flex min-h-[44px] w-full items-center justify-center text-center text-sm font-medium text-gray-600 underline underline-offset-4 hover:text-ink"
                  >
                    {t("pricing.upgradeExisting")}
                  </Link>
                ) : (
                  <div aria-hidden="true" className="mt-1 min-h-[44px]" />
                )}
              </>
            }
          />
        ))}
      </div>
      <p className="mt-8 text-sm text-gray-600">{t("pricing.noCardNote", PLAN_VARS)}</p>
      <p className="mt-2 max-w-3xl text-sm text-gray-600">{t("pricing.countriesNote")}</p>
    </section>
  );

  // r43: plans, then the FAQ, then ONE comparison table that opens on demand,
  // then every optional extra (add-ons, SMS packs, email packs) in one
  // accordion. Phones: the table has no side padding (it sits in the page's
  // own gutter) so its three plan columns keep their width.
  const steps = (
    <section className="border-y border-black/[.08] bg-white">
      <div className="container-page py-14 md:py-20">
        <h2 className="section-title">{t("pricing.steps.title")}</h2>
        <ol className="mt-10 grid grid-cols-1 gap-x-8 gap-y-8 sm:grid-cols-3">
          {[
            { n: "01", t: t("pricing.steps.s1.t"), d: t("pricing.steps.s1.d") },
            { n: "02", t: t("pricing.steps.s2.t"), d: t("pricing.steps.s2.d") },
            { n: "03", t: t("pricing.steps.s3.t"), d: t("pricing.steps.s3.d") },
          ].map((step) => (
            <li key={step.n} className="border-t border-ink pt-5">
              <span className="numeral" aria-hidden="true">{step.n}</span>
              <h3 className="t-h3 mt-4">{step.t}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-gray-600">{step.d}</p>
            </li>
          ))}
        </ol>
        <div className="mt-10">
          <Link href={REGISTER_HREF} className="btn-rose w-full sm:w-auto">
            <Check size={18} aria-hidden="true" /> {t("shell.startFree")}
          </Link>
        </div>
      </div>
    </section>
  );

  const summaryCls = "flex min-h-[64px] cursor-pointer list-none items-center justify-between gap-4 py-4 [&::-webkit-details-marker]:hidden";
  const planDetails = (
    <section className="container-page pb-16 md:pb-24">
      <details className="group border-y border-black/[.12]">
        <summary className={summaryCls}>
          <h2 className="section-title">{t("pricing.compare.title")}</h2>
          <ChevronDown size={24} className="shrink-0 transition group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="-mx-6 pb-8 sm:mx-0">
      <div className="overflow-clip rounded-lg border border-black/[.08] bg-white">
        <table role="table" className="block w-full text-sm leading-snug sm:table sm:table-fixed [&_td]:px-1.5 [&_td]:py-3 [&_th]:px-1.5 [&_th]:py-3 [&_td]:[overflow-wrap:break-word] [&_th]:[overflow-wrap:break-word] sm:[&_td]:p-4 sm:[&_th]:p-4">
          <colgroup className="hidden sm:table-column-group">
            <col className="w-[40%]" />
            <col />
            <col />
            <col />
          </colgroup>
          <thead role="rowgroup" className="sticky top-[60px] z-10 block sm:static sm:table-header-group">
            <tr role="row" className="grid grid-cols-3 border-b border-black/[.12] bg-white sm:table-row">
              <th role="columnheader" className="sr-only text-left font-semibold text-gray-500 sm:not-sr-only sm:table-cell"> </th>
              <th role="columnheader" className="text-center font-bold"><span className="inline-flex items-center gap-1.5"><PlanTierMark plan="free" />{planName("free", locale)}</span></th>
              <th role="columnheader" className="text-center font-bold"><span className="inline-flex items-center gap-1.5"><PlanTierMark plan="small" />{planName("small", locale)}</span></th>
              <th role="columnheader" className="text-center font-bold"><span className="inline-flex items-center gap-1.5"><PlanTierMark plan="big" />{planName("big", locale)}</span></th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="block sm:table-row-group">
            {rows.map((row) =>
              row.highlight ? (
                // Customer job requests: the one row drawn in brand gold.
                <tr role="row" key={row.label} className="grid grid-cols-3 border-y border-ink/30 bg-cream sm:table-row">
                  <th scope="row" role="rowheader" className="col-span-3 !pb-0 text-center font-semibold text-gray-900 sm:!pb-4 sm:text-left">
                    <span className="mb-1 mr-2 inline-flex items-center gap-1 rounded bg-black px-2 py-0.5 align-middle text-xs font-bold uppercase tracking-wide text-accent">
                      <Sparkles size={12} aria-hidden="true" /> {row.highlight.badge}
                    </span>
                    {row.label}
                  </th>
                  <td role="cell" className="text-center font-semibold text-gray-600">{row.free}</td>
                  <td role="cell" className="text-center font-bold text-black">{row.small}</td>
                  <td role="cell" className="text-center font-bold text-black">{row.big}</td>
                </tr>
              ) : (
                <tr role="row" key={row.label} className="grid grid-cols-3 border-b border-gray-100 last:border-0 sm:table-row sm:border-gray-50">
                  <th scope="row" role="rowheader" className="col-span-3 !pb-0 text-center font-medium text-gray-600 sm:!pb-4 sm:text-left sm:font-normal sm:text-gray-700">{row.label}</th>
                  <td role="cell" className="text-center font-semibold">{row.free}</td>
                  <td role="cell" className="bg-cream text-center font-semibold">{row.small}</td>
                  <td role="cell" className="text-center font-semibold">{row.big}</td>
                </tr>
              )
            )}
          </tbody>
        </table>
      </div>

        </div>
      </details>

      <details id="crm" className="group border-b border-black/[.12]">
        <summary className={summaryCls}>
          <h2 className="section-title">{t("pricing.extras.title")}</h2>
          <ChevronDown size={24} className="shrink-0 transition group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="pb-10">
          <dl className="overflow-hidden rounded-lg border border-black/[.08] bg-white text-sm">
            {addOns.map((row) => (
              <div key={row.label} className="flex flex-col gap-1 border-b border-black/[.06] p-4 last:border-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                <dt className="text-gray-700">{row.label}</dt>
                <dd className="font-semibold text-gray-900 sm:text-right">{row.value}</dd>
              </div>
            ))}
          </dl>

          <h3 className="t-h3 mb-4 mt-10">{t("pricing.sms.title")}</h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {SMS_PACK_ORDER.map((id) => {
              const pack = SMS_PACKS[id];
              return (
                <div key={id} className="card-soft p-6">
                  <p className="font-semibold text-gray-900">{t("pricing.sms.pack", { count: formatNumber(locale, pack.credits) })}</p>
                  <p className="mt-2 font-playfair text-3xl">{formatGbp(pack.priceMinor)}</p>
                  <p className="mt-1 text-sm text-gray-600">{t("pricing.sms.perText", { price: pencePerCredit(pack).toFixed(1) })}</p>
                </div>
              );
            })}
          </div>

          {/* CRM email credits: every plan has the CRM; packs from billingCatalogue.ts. */}
          <h3 className="t-h3 mb-2 mt-10">{t("pricing.crm.title")}</h3>
          <p className="mb-2 max-w-2xl text-sm text-gray-600">{t("pricing.crm.sub")}</p>
          <p className="mb-5 max-w-2xl text-sm font-semibold text-gray-800">
            {t("pricing.crm.included", { ...PLAN_VARS, small: formatNumber(locale, EMAIL_PER_MONTH.small), big: formatNumber(locale, EMAIL_PER_MONTH.big) })}
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {EMAIL_PACK_ORDER.map((id) => {
              const pack = EMAIL_PACKS[id];
              return (
                <div key={id} className="card-soft p-6">
                  <p className="font-semibold text-gray-900">{t("pricing.crm.emailPack", { count: formatNumber(locale, pack.credits) })}</p>
                  <p className="mt-2 font-playfair text-3xl">{formatGbp(pack.priceMinor)}</p>
                  <p className="mt-1 text-sm text-gray-600">{t("pricing.crm.perEmail", { price: pencePerEmail(pack).toFixed(1) })}</p>
                </div>
              );
            })}
          </div>
        </div>
      </details>
    </section>
  );

  return (
    <main className="bg-cream">
      <Hero
        eyebrow={t("pricing.eyebrow")}
        headline={t("pricing.headline")}
        sub={t("pricing.sub", { ...PLAN_VARS, count: FREE_BOOKING_LIMIT, price: SMALL_MONTHLY })}
        primaryLabel={t("shell.startFree")}
        primaryHref={REGISTER_HREF}
        backgroundImage="/happy_owner_laptop.jpg"
      />

      {/* Three facts, on a hairline strip under the hero. */}
      <section className="border-b border-black/[.08] bg-white">
        <dl className="container-page grid grid-cols-1 divide-y divide-black/[.08] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {proof.map((item) => (
            <div key={item.label} className="flex items-baseline gap-3 py-5 sm:flex-col sm:gap-1 sm:px-6 sm:py-8 sm:first:pl-0">
              <dt className="order-2 text-sm text-gray-600">{item.label}</dt>
              <dd className="order-1 font-playfair text-3xl md:text-4xl">{item.figure}</dd>
            </div>
          ))}
        </dl>
      </section>

      {planCards}
      {steps}

      <FAQAccordion
        faqs={[
          {
            q: t("pricing.faq.free.q"),
            a: t("pricing.faq.free.a", { ...PLAN_VARS, bookings: FREE_BOOKING_LIMIT, staff: FREE_STAFF_LIMIT }),
          },
          { q: t("pricing.faq.commission.q"), a: t("pricing.faq.commission.a", PLAN_VARS) },
          { q: t("pricing.faq.trial.q"), a: t("pricing.faq.trial.a", PLAN_VARS) },
          { q: t("pricing.faq.payments.q"), a: t("pricing.faq.payments.a", PLAN_VARS) },
          { q: t("pricing.faq.limit.q"), a: t("pricing.faq.limit.a") },
          { q: t("pricing.faq.interval.q"), a: t("pricing.faq.interval.a", PLAN_VARS) },
          { q: t("pricing.faq.change.q"), a: t("pricing.faq.change.a") },
          { q: t("pricing.faq.shop.q"), a: t("pricing.faq.shop.a", PLAN_VARS) },
          { q: t("pricing.faq.offers.q"), a: t("pricing.faq.offers.a", PLAN_VARS) },
          { q: t("pricing.faq.vat.q"), a: t("pricing.faq.vat.a") },
        ]}
      />

      {planDetails}

      {/* Owner decision: the competitor table stays on /pricing, in the same
          compact form as the home page (first rows shown, the rest open on
          demand), after the plan details so the two comparisons sit together. */}
      <CompetitorComparison compact />

      <CTABand
        headline={t("pricing.cta.headline")}
        sub={t("pricing.cta.sub", { count: FREE_BOOKING_LIMIT })}
        primaryLabel={t("shell.startFree")}
        primaryHref={REGISTER_HREF}
      />
    </main>
  );
}
