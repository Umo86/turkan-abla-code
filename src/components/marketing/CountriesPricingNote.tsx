import Link from "next/link";
import { serverT } from "@/utils/serverT";
import { marketingMessages } from "@/lib/i18n/messages/marketing";

/**
 * The one-line "same everywhere" note for pages that describe plans, payments
 * or job requests (help, feature pages): the same plans and prices for every
 * business, billed in GBP, no commission. The wording is the pricing page's
 * own (pricing.countriesNote).
 */
export default async function CountriesPricingNote({ className = "" }: { className?: string }) {
  const t = await serverT(marketingMessages);
  return (
    <aside
      data-countries-pricing-note=""
      className={`not-prose rounded border-l-2 border-ink bg-cream px-4 py-3 text-sm leading-6 text-gray-800 ${className}`}
    >
      <strong className="font-semibold">{t("pricing.headline")}</strong> {t("pricing.countriesNote")}{" "}
      <Link href="/pricing" className="inline-flex min-h-11 items-center font-semibold text-ink underline underline-offset-4">
        {t("shell.seePricing")}
      </Link>
    </aside>
  );
}
