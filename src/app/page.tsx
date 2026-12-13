import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import SearchForm from "@/components/SearchForm";
import FeaturedPartners from "@/components/FeaturedPartners";
import TodaysDeals from "@/components/TodaysDeals";
import CategoryGrid from "@/components/CategoryGrid";
import InstagramFeedGrid, { InstagramSectionShell } from "@/components/instagram/InstagramSection";
import CompetitorComparison from "@/components/marketing/CompetitorComparison";
import { FREE_BOOKING_LIMIT, PLAN_VARS, SMALL_ANNUAL, SMALL_MONTHLY, SMALL_MONTHS_FREE } from "@/lib/pricingCopy";
import { homeMessages } from "@/lib/i18n/messages/home";
import { jobsMessages } from "@/lib/i18n/messages/jobs";
import { serverT } from "@/utils/serverT";
import { headers } from "next/headers";
import { jobsEnabledIn } from "@/lib/jobs";

/**
 * r48 home. The hero is one big photo (public/hero.jpg, 2560 x 1440) with the
 * words laid over it. The photo stays bright: a soft shade sits only where the
 * text is (left on desktop, bottom on phones) and fades out over the faces.
 * On phones the search card sits just under the photo so the headline never
 * covers a face.
 */
export default async function Home() {
  const t = await serverT(homeMessages);
  const tJobs = await serverT(jobsMessages);
  // "Post a job" is switched off in some countries (JOBS_ENABLED_COUNTRIES):
  // hide the line for visitors Vercel geolocates there. No header (local) = shown.
  const visitorCountry = (await headers()).get("x-vercel-ip-country");
  const showPostJob = !visitorCountry || jobsEnabledIn(visitorCountry);

  // "How to book": three short steps for customers.
  const steps = [
    { title: t("home.steps.search.title"), body: t("home.steps.search.body") },
    { title: t("home.steps.time.title"), body: t("home.steps.time.body") },
    { title: t("home.steps.book.title"), body: t("home.steps.book.body") },
  ];

  return (
    <main className="min-h-screen bg-background">
      {/* ---- Hero: full-bleed photo, words over it ---------------------
          One grid. Phones: row 1 = photo with the headline at its foot,
          row 2 = the search card. Desktop: the photo fills every row and the
          headline + search sit in the middle rows on the left. */}
      <section
        data-on-dark
        className="hero relative isolate grid bg-ink text-white lg:min-h-[max(600px,min(88svh,56.25vw))] lg:grid-rows-[minmax(96px,1fr)_auto_auto_minmax(40px,1fr)]"
      >
        <div className="relative col-start-1 row-start-1 h-[80svh] max-h-[860px] min-h-[540px] lg:row-end-5 lg:h-auto lg:max-h-none lg:min-h-0">
          <Image
            src="/hero.jpg"
            alt=""
            fill
            sizes="100vw"
            className="object-cover object-[64%_30%] lg:object-[100%_30%]"
            preload fetchPriority="high"
          />
          {/* Light shade only where the words are. */}
          <div aria-hidden="true" className="hero-shade absolute inset-0" />
        </div>

        <div className="container-page relative col-start-1 row-start-1 self-end pb-7 lg:row-start-2 lg:self-auto lg:pb-0">
          <div className="hero-copy max-w-[34rem] lg:max-w-[25rem] xl:max-w-[34rem]">
            <p className="eyebrow mb-4 text-white">{t("home.hero.eyebrow")}</p>
            <h1 className="t-display">{t("home.hero.title")}</h1>
            <p className="t-lead mt-4 text-white lg:mt-5">{t("home.hero.subtitle")}</p>
          </div>
        </div>

        <div className="container-page relative col-start-1 row-start-2 pb-10 pt-1 lg:row-start-3 lg:pb-0 lg:pt-0">
          <div className="max-w-[34rem] lg:max-w-[30rem] xl:max-w-[34rem]">
            <div className="lg:mt-7">
              <SearchForm />
            </div>
            <div className="hero-copy mt-4 flex flex-col gap-1 text-sm sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6">
              <Link href="/offers" className="btn-link text-white">
                {t("home.hero.offersCta")} <ArrowRight size={16} aria-hidden="true" />
              </Link>
              {/* "Post a job": one quiet line, not another hero button. */}
              {showPostJob && (
                <p className="text-white">
                  {tJobs("jobs.cta.homeLine")}{" "}
                  <Link href="/customer/jobs/new" className="inline-flex min-h-[44px] items-center font-semibold text-white underline underline-offset-4">{tJobs("jobs.cta.post")}</Link>
                </p>
              )}
            </div>
          </div>
        </div>
      </section>

      <TodaysDeals />
      <FeaturedPartners />

      {/* ---- How to book: three plain steps for customers ------------- */}
      <section id="how-to-book" aria-labelledby="how-to-book-title" className="bg-cream py-16 md:py-20">
        <div className="container-page grid gap-10 lg:grid-cols-12 lg:gap-x-12 lg:gap-y-8">
          <div className="lg:col-span-4">
            <p className="eyebrow mb-4">{t("home.steps.eyebrow")}</p>
            <h2 id="how-to-book-title" className="section-title">{t("home.steps.title")}</h2>
            <p className="section-lede">{t("home.steps.subtitle")}</p>
          </div>
          <ol className="grid gap-8 sm:grid-cols-3 sm:gap-6 lg:col-span-8 lg:row-span-2 lg:gap-8">
            {steps.map(({ title, body }, index) => (
              <li key={title} className="border-t border-ink pt-5">
                <span className="numeral" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                <h3 className="t-h3 mt-4">{title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-gray-600">{body}</p>
              </li>
            ))}
          </ol>
          <div className="lg:col-span-4 lg:row-start-2">
            <Link href="/discover" className="btn-rose w-full sm:w-auto">
              <span>{t("home.steps.cta")}</span>
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      <CategoryGrid />

      {/* ---- Compact business band -------------------------------------- */}
      <section data-on-dark className="bg-ink py-14 text-white md:py-20">
        <div className="container-page grid gap-10 lg:grid-cols-12 lg:items-end lg:gap-12">
          <div className="lg:col-span-5">
            <p className="eyebrow mb-4">{t("home.business.eyebrow")}</p>
            <h2 className="section-title">{t("home.business.title")}</h2>
            <p className="mt-4 max-w-[52ch] text-base leading-relaxed text-white/75">{t("home.business.body")}</p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <Link href="/business/start" className="btn-gold w-full sm:w-auto">
                <span>{t("home.business.listCta")}</span>
                <ArrowRight size={18} aria-hidden="true" />
              </Link>
              <Link href="/pricing" className="btn-outline-dark w-full sm:w-auto">
                {t("home.business.pricingCta")}
              </Link>
            </div>
          </div>
          {/* The price, up front: a salon owner should not have to go looking. */}
          <div className="lg:col-span-7">
            <div className="grid gap-y-4 lg:grid-cols-3 lg:divide-x lg:divide-white/15 lg:[&>div]:px-6 lg:[&>div:first-child]:pl-0 border-t border-white/20 pt-6">
              <div>
                <p className="font-playfair text-3xl">
                  {t("home.business.freePrice")}
                  <span className="ml-1.5 font-inter text-sm text-white/70">{t("home.business.freeSuffix")}</span>
                </p>
                <p className="mt-1 text-sm text-white/70">
                  {t("home.business.freeNote", { count: FREE_BOOKING_LIMIT })}
                </p>
              </div>
              <div>
                <p className="font-playfair text-3xl">{SMALL_MONTHLY}</p>
                <p className="mt-1 text-sm text-white/70">
                  {t("home.business.paidNote", { annual: SMALL_ANNUAL, months: SMALL_MONTHS_FREE })}
                </p>
              </div>
              <div>
                <p className="font-playfair text-2xl text-accent">{t("home.business.commission")}</p>
                <p className="mt-1 text-sm text-white/70">{t("home.business.perks")}</p>
              </div>
            </div>
            {/* The same plans and prices in every country. */}
            <p className="mt-5 text-xs text-white/60">{t("home.business.marketNote", { trialMonths: PLAN_VARS.trialMonths })}</p>
          </div>
        </div>
      </section>

      <CompetitorComparison compact />
      <p className="border-t border-black/[.06] bg-white px-6 py-6 text-center text-sm text-gray-600">
        {t("home.businessLink.prompt")}{" "}
        <Link href="/business" className="inline-flex min-h-[44px] items-center font-semibold text-ink underline underline-offset-4">
          {t("home.businessLink.cta")}
        </Link>
      </p>

      {/* "Socialise with us": live Instagram grid. Suspense streams it in, so a
          slow Instagram response never delays the rest of the page. */}
      <InstagramSectionShell>
        <Suspense fallback={null}>
          <InstagramFeedGrid />
        </Suspense>
      </InstagramSectionShell>

      {/* ---- Closing: split, the square photo never wider than its pixels. */}
      <section data-on-dark className="bg-ink text-white">
        <div className="mx-auto grid max-w-container md:grid-cols-2">
          <div className="relative aspect-[4/3] w-full md:aspect-auto md:min-h-[440px] md:max-w-[600px]">
            <Image src="/vogue_hair.jpg" alt="" fill sizes="(min-width: 768px) 600px, 100vw" className="object-cover object-[30%_center]" />
          </div>
          <div className="flex items-center px-6 py-14 md:px-12 md:py-16">
            <div>
              <p className="eyebrow mb-4">{t("home.closing.eyebrow")}</p>
              <h2 className="section-title">{t("home.closing.title")}</h2>
              <p className="mt-4 max-w-[48ch] text-white/75">{t("home.closing.body")}</p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Link href="/discover" className="btn-gold w-full sm:w-auto">{t("home.closing.findCta")}</Link>
                <Link href="/customer?mode=register" className="btn-outline-dark w-full sm:w-auto">{t("home.closing.accountCta")}</Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
