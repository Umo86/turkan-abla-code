import type { Metadata } from "next";
import Image from "next/image";
import BrandMark from "@/components/BrandMark";
import InstagramIcon from "@/components/InstagramIcon";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { INSTAGRAM_HANDLE, INSTAGRAM_URL } from "@/lib/social";
import { getServerLocale } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { marketingMessages } from "@/lib/i18n/messages/marketing";

/**
 * Pre-launch holding page. src/proxy.ts rewrites every public page here while
 * the COMING_SOON gate is on. It is a full-screen layer so the site navbar and
 * footer (rendered by the root layout) stay hidden behind it, and it links to
 * nothing on the site itself - only out to the brand's Instagram.
 *
 * r60: drawn as the home hero (src/app/page.tsx): the same photo and the same
 * LIGHT shade (.hero-shade: left-to-right on desktop, bottom-up on phones), the
 * header lockup as the navbar draws it (mark + wordmark, not a link here), the
 * eyebrow + .t-display heading + .t-lead body, and a .btn-outline-dark button.
 */

/** Page copy from the marketing dictionary (comingSoon.*). */
function pageCopy(locale: "en" | "tr") {
  const t = makeT(marketingMessages, locale);
  return {
    title: t("comingSoon.title"),
    description: t("comingSoon.description"),
    eyebrow: t("comingSoon.eyebrow"),
    heading: t("comingSoon.heading"),
    body: t("comingSoon.body"),
    points: [t("comingSoon.point1"), t("comingSoon.point2"), t("comingSoon.point3")],
    follow: t("comingSoon.follow"),
  };
}

export async function generateMetadata(): Promise<Metadata> {
  const t = pageCopy((await getServerLocale()) === "tr" ? "tr" : "en");
  return {
    title: t.title,
    description: t.description,
    robots: { index: false, follow: false },
  };
}

export default async function ComingSoonPage() {
  const locale = await getServerLocale();
  const t = pageCopy(locale === "tr" ? "tr" : "en");

  return (
    <main data-on-dark className="fixed inset-0 z-[100] overflow-y-auto overflow-x-hidden bg-ink text-white">
      {/* The home hero photo and its light shade, pinned to the screen. */}
      <div className="fixed inset-0" aria-hidden="true">
        <Image
          src="/hero.jpg"
          alt=""
          fill
          sizes="100vw"
          className="object-cover object-[64%_30%] lg:object-[100%_30%]"
          preload fetchPriority="high"
        />
        <div className="hero-shade absolute inset-0" />
      </div>

      <div className="relative flex min-h-[100svh] flex-col">
        {/* Same height, padding and lockup as the navbar over the home photo. */}
        <header className="flex h-[60px] items-center justify-between gap-3 px-3 min-[360px]:px-4 md:px-8 lg:h-[72px] lg:px-6 xl:px-12">
          <p className="hero-copy inline-flex min-h-[44px] shrink-0 items-center gap-2.5 font-playfair text-lg tracking-wide min-[360px]:text-xl sm:text-2xl">
            <BrandMark />
            <span>Turkan Abla</span>
          </p>
          <LanguageSwitcher className="hero-copy" />
        </header>

        {/* Phones: the words sit at the foot of the photo, under the faces.
            Desktop: a left column in the middle of the screen, as on home. */}
        <section className="container-page flex flex-1 flex-col justify-end pb-8 pt-16 lg:justify-center lg:py-12">
          <div className="hero-copy max-w-[34rem] lg:max-w-[25rem] xl:max-w-[34rem]">
            <p className="eyebrow mb-4 text-white">{t.eyebrow}</p>
            <h1 className="t-display">{t.heading}</h1>
            <p className="t-lead mt-4 text-white lg:mt-5">{t.body}</p>

            <ul className="mt-5 flex flex-col gap-1.5 text-sm text-white/90 sm:flex-row sm:flex-wrap sm:gap-x-6">
              {t.points.map((point) => (
                <li key={point} className="inline-flex items-center gap-2.5">
                  <span aria-hidden="true" className="h-1 w-1 shrink-0 rounded-full bg-accent" />
                  {point}
                </li>
              ))}
            </ul>

            <div className="mt-7 lg:mt-8">
              <p className="mb-3 text-sm text-white/90">{t.follow}</p>
              <a
                href={INSTAGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Instagram ${INSTAGRAM_HANDLE}`}
                className="btn-outline-dark"
              >
                <InstagramIcon className="h-5 w-5" />
                {INSTAGRAM_HANDLE}
              </a>
            </div>
          </div>
        </section>

        <footer className="container-page hero-copy pb-6 text-xs text-white/70">
          © {new Date().getFullYear()} Turkan Abla
        </footer>
      </div>
    </main>
  );
}
