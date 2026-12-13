import { Check, ChevronDown, Minus } from "lucide-react";

import { serverT } from "@/utils/serverT";
import { marketingMessages } from "@/lib/i18n/messages/marketing";
import { PLAN_VARS } from "@/lib/pricingCopy";

// Honest comparison against the two market leaders. Competitor figures are
// their published UK prices as of November 2026 (verified by the owner); the
// disclaimer anchors them to that date and to the UK. Our plans are the same
// in every country, so there is one table - no European or Turkish competitor
// prices are claimed.
//
// Our OWN column is not prose: every price and cap is interpolated from
// src/lib/plans.ts through PLAN_VARS, and there is no commission to quote. This table is rendered on the home page,
// /features and /business/features, so a hardcoded number here was the single
// most-seen wrong claim on the site ("unlimited bookings, no monthly fee").

type Cell = { text: string; good?: boolean } | boolean;

// A tick or a dash alone says nothing to a screen reader, so each icon carries
// its meaning as visually hidden text (in both the table and the phone cards).
function CellView({ cell, labels }: { cell: Cell; labels: { yes: string; no: string } }) {
  if (cell === true) return <><Check size={20} className="inline text-ink" strokeWidth={2} aria-hidden="true" /><span className="sr-only">{labels.yes}</span></>;
  if (cell === false) return <><Minus size={20} className="inline text-gray-500" aria-hidden="true" /><span className="sr-only">{labels.no}</span></>;
  return <span className={`text-sm leading-relaxed ${cell.good ? "font-semibold text-gray-900" : "text-gray-600"}`}>{cell.text}</span>;
}

/** `compact` (home page): the desktop table shows the first rows and opens
 *  the rest from a summary row, like the phone layout. */
export default async function CompetitorComparison({ compact = false }: { compact?: boolean } = {}) {
  const t = await serverT(marketingMessages);
  const cellLabels = { yes: t("competitor.cell.yes"), no: t("competitor.cell.no") };

  const rows: { label: string; turkanAbla: Cell; fresha: Cell; treatwell: Cell }[] = [
    {
      label: t("competitor.row.price.label"),
      turkanAbla: { text: t("competitor.row.price.ta", PLAN_VARS), good: true },
      fresha: { text: t("competitor.row.price.fresha") },
      treatwell: { text: t("competitor.row.price.treatwell") },
    },
    {
      label: t("competitor.row.freePlan.label"),
      turkanAbla: { text: t("competitor.row.freePlan.ta", PLAN_VARS), good: true },
      fresha: { text: t("competitor.row.freePlan.fresha") },
      treatwell: { text: t("competitor.row.freePlan.treatwell") },
    },
    {
      label: t("competitor.row.newClient.label"),
      turkanAbla: { text: t("competitor.row.newClient.ta", PLAN_VARS), good: true },
      fresha: { text: t("competitor.row.newClient.fresha") },
      treatwell: { text: t("competitor.row.newClient.treatwell") },
    },
    {
      label: t("competitor.row.repeat.label"),
      // Not marked "good": Treatwell is also 0% on repeats, and the table only
      // highlights where we genuinely come out ahead.
      turkanAbla: { text: t("competitor.row.repeat.ta", PLAN_VARS) },
      fresha: { text: t("competitor.row.repeat.fresha") },
      treatwell: { text: t("competitor.row.repeat.treatwell") },
    },
    {
      label: t("competitor.row.ownLink.label"),
      turkanAbla: { text: t("competitor.row.ownLink.ta"), good: true },
      fresha: { text: t("competitor.row.ownLink.fresha") },
      treatwell: { text: t("competitor.row.ownLink.treatwell") },
    },
    {
      label: t("competitor.row.cash.label"),
      turkanAbla: { text: t("competitor.row.cash.ta"), good: true },
      fresha: { text: t("competitor.row.cash.fresha") },
      treatwell: { text: t("competitor.row.cash.treatwell") },
    },
    {
      label: t("competitor.row.card.label"),
      turkanAbla: { text: t("competitor.row.card.ta", PLAN_VARS) },
      fresha: { text: t("competitor.row.card.fresha") },
      treatwell: { text: t("competitor.row.card.treatwell") },
    },
    { label: t("competitor.row.core.label"), turkanAbla: true, fresha: true, treatwell: true },
    { label: t("competitor.row.emailReminders.label"), turkanAbla: true, fresha: true, treatwell: true },
    {
      label: t("competitor.row.sms.label"),
      turkanAbla: { text: t("competitor.row.sms.ta", PLAN_VARS), good: true },
      fresha: { text: t("competitor.row.sms.fresha") },
      treatwell: { text: t("competitor.row.sms.treatwell") },
    },
    { label: t("competitor.row.giftCards.label"), turkanAbla: true, fresha: true, treatwell: false },
    {
      label: t("competitor.row.community.label"),
      turkanAbla: { text: t("competitor.row.community.ta"), good: true },
      fresha: false,
      treatwell: false,
    },
    {
      label: t("competitor.row.verified.label"),
      turkanAbla: { text: t("competitor.row.verified.ta"), good: true },
      fresha: true,
      treatwell: true,
    },
  ];

  // r43 phones: one compact three-column grid per row (no stack of 13
  // cards). The first four rows - price, free plan, commission on new and
  // repeat clients - are always shown; the rest open from a summary row.
  // Nothing scrolls sideways at 390px and our answer leads each row.
  const PHONE_ALWAYS = 4;
  const phoneRow = (row: (typeof rows)[number]) => (
    <div key={row.label} className="border-t border-black/[.08] py-3.5">
      <p className="text-sm font-semibold text-ink">{row.label}</p>
      <dl className="mt-2 grid grid-cols-3 gap-2 text-[13px] leading-snug [&_.text-sm]:text-[13px]">
        <div className="bg-cream -my-1 rounded px-2 py-1">
          <dt className="sr-only">Turkan Abla</dt>
          <dd><CellView labels={cellLabels} cell={row.turkanAbla} /></dd>
        </div>
        <div className="px-1"><dt className="sr-only">Fresha</dt><dd><CellView labels={cellLabels} cell={row.fresha} /></dd></div>
        <div className="px-1"><dt className="sr-only">Treatwell</dt><dd><CellView labels={cellLabels} cell={row.treatwell} /></dd></div>
      </dl>
    </div>
  );
  const cards = (
    <div className="mt-8 md:hidden">
      <div aria-hidden="true" className="grid grid-cols-3 gap-2 pb-2 text-xs font-semibold uppercase tracking-[0.12em]">
        <span className="px-2 text-ink">Turkan Abla</span>
        <span className="px-1 text-gray-500">Fresha</span>
        <span className="px-1 text-gray-500">Treatwell</span>
      </div>
      {rows.slice(0, PHONE_ALWAYS).map(phoneRow)}
      <details className="group border-t border-black/[.08]">
        <summary className="flex min-h-[48px] cursor-pointer list-none items-center justify-between text-sm font-semibold underline underline-offset-4 [&::-webkit-details-marker]:hidden">
          {t("competitor.showAll")}
          <ChevronDown size={18} className="transition group-open:rotate-180" aria-hidden="true" />
        </summary>
        {rows.slice(PHONE_ALWAYS).map(phoneRow)}
      </details>
    </div>
  );

  const DESKTOP_ALWAYS = compact ? 5 : rows.length;
  const colgroup = (
    <colgroup>
      <col className="w-[28%]" /><col className="w-[26%]" /><col className="w-[23%]" /><col className="w-[23%]" />
    </colgroup>
  );
  const bodyRows = (list: typeof rows) => list.map((row) => (
    <tr key={row.label} className="border-b border-black/[.06] align-top last:border-b-0">
      <th scope="row" className="px-5 py-3 text-left text-sm font-medium text-gray-700">{row.label}</th>
      <td className="bg-cream px-5 py-3"><CellView labels={cellLabels} cell={row.turkanAbla} /></td>
      <td className="px-5 py-3"><CellView labels={cellLabels} cell={row.fresha} /></td>
      <td className="px-5 py-3"><CellView labels={cellLabels} cell={row.treatwell} /></td>
    </tr>
  ));
  const table = (
    <div className="mt-10 hidden overflow-x-auto rounded-lg border border-black/[.08] bg-white md:block">
      <table className="w-full min-w-[720px] table-fixed text-[15px]">
        {colgroup}
        <thead>
          <tr className="border-b border-black/[.08] text-left">
            <th className="px-5 py-4 font-medium text-gray-500"><span className="sr-only">{t("competitor.heading")}</span></th>
            <th className="bg-ink px-5 py-4 align-bottom font-normal text-white" data-on-dark>
              <span className="eyebrow block">{t("competitor.bestValue")}</span>
              <span className="mt-1 block font-playfair text-xl">Turkan Abla</span>
            </th>
            <th className="px-5 py-4 align-bottom font-semibold">Fresha</th>
            <th className="px-5 py-4 align-bottom font-semibold">Treatwell</th>
          </tr>
        </thead>
        <tbody>{bodyRows(rows.slice(0, DESKTOP_ALWAYS))}</tbody>
      </table>
      {DESKTOP_ALWAYS < rows.length && (
        <details className="group border-t border-black/[.08]">
          <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-center gap-2 text-sm font-semibold underline underline-offset-4 [&::-webkit-details-marker]:hidden">
            {t("competitor.showAll")}
            <ChevronDown size={18} className="transition group-open:rotate-180" aria-hidden="true" />
          </summary>
          <table className="w-full min-w-[720px] table-fixed border-t border-black/[.06] text-[15px]">
            {colgroup}
            <tbody>{bodyRows(rows.slice(DESKTOP_ALWAYS))}</tbody>
          </table>
        </details>
      )}
    </div>
  );

  const disclaimer = (
    <p className="mt-4 max-w-3xl text-xs leading-relaxed text-gray-500 md:mx-auto md:text-center">{t("competitor.disclaimer")}</p>
  );

  return (
    <section className={`${compact ? "py-16 md:py-20" : "section-y"} bg-white`}>
      <div className="container-page">
        <div className="md:text-center">
          <h2 className="section-title md:mx-auto">{t("competitor.heading")}</h2>
          <p className="section-lede md:mx-auto">{t("competitor.intro")}</p>
        </div>
        {cards}
        {table}
        {disclaimer}
      </div>
    </section>
  );
}
