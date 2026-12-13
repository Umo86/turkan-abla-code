"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import BrandMark from "@/components/BrandMark";
import Link from "next/link";
import { usePathname } from "next/navigation";
import InstagramIcon from "@/components/InstagramIcon";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { useT } from "@/context/LocaleContext";
import { commonMessages } from "@/lib/i18n/messages/common";
import { openCookieSettings } from "@/lib/cookieConsent";
import { INSTAGRAM_HANDLE, INSTAGRAM_URL } from "@/lib/social";

/** One link column. Phones: a one-tap fold (details/summary). From 768px it is
 *  a plain heading and list - not a disclosure - so neither a click nor the
 *  keyboard (Enter/Space on a focused summary) can fold it shut on desktop. */
function FooterColumn({ wide, title, children }: { wide: boolean; title: string; children: ReactNode }) {
  const heading = "font-inter text-xs font-medium uppercase tracking-[0.24em] text-white/60";
  if (wide) {
    return (
      <div>
        <h3 className={`${heading} mb-3`}>{title}</h3>
        {children}
      </div>
    );
  }
  return (
    <details className="group border-b border-white/10">
      <summary className="flex min-h-[48px] cursor-pointer list-none items-center justify-between [&::-webkit-details-marker]:hidden">
        <h3 className={heading}>{title}</h3>
        <ChevronDown size={18} aria-hidden="true" className="text-white/60 transition group-open:rotate-180" />
      </summary>
      {children}
    </details>
  );
}

export default function Footer() {
  const pathname = usePathname();
  const t = useT(commonMessages);
  // r43 phones: the three link columns fold into one-tap sections; from
  // 768px (and before scripts run) they are always open.
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 768px)");
    const update = () => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  // Hide footer on dashboard pages and embeddable widget pages
  if (
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/customer/dashboard") ||
    pathname.startsWith("/staff/dashboard") ||
    pathname.startsWith("/embed") ||
    // The business sign-up has its own short footer line (no site footer).
    pathname.startsWith("/business/start") ||
    pathname.startsWith("/gs")
  ) {
    return null;
  }
  const linkCls = "inline-flex min-h-[44px] min-w-[44px] items-center text-left leading-snug text-gray-300 hover:text-white hover:underline underline-offset-4 transition";
  const smallLink = "inline-flex min-h-[44px] min-w-[44px] items-center text-gray-400 hover:text-white hover:underline underline-offset-4 transition";
  return (
    <footer data-on-dark className="w-full border-t border-white/10 bg-ink text-white mt-auto">
      <div className="container-page grid grid-cols-1 gap-10 py-16 md:py-20 lg:grid-cols-12 lg:gap-8">
        {/* Brand */}
        <div className="lg:col-span-3">
          <h2 className="mb-4 flex items-center gap-2.5 text-2xl font-playfair">
            <BrandMark />
            Turkan Abla
          </h2>
          <p className="max-w-xs text-sm leading-relaxed text-gray-300">
            {t("footer.blurb")}
          </p>
          <p className="mt-6 text-xs font-medium uppercase tracking-[0.24em] text-white/60">{t("footer.followUs")}</p>
          <a
            href={INSTAGRAM_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${t("social.instagramAria")} ${INSTAGRAM_HANDLE}`}
            className="inline-flex min-h-[44px] items-center gap-2.5 text-sm text-gray-300 transition hover:text-white"
          >
            <InstagramIcon className="h-5 w-5" />
            <span>{INSTAGRAM_HANDLE}</span>
          </a>
        </div>

        {/* r43: three short columns. r29: the same words as the navbar for the
            same pages; one sign-in per audience; Help and Contact together. */}
        <nav aria-label={t("footer.navAria")} className="grid grid-cols-1 border-t border-white/10 md:grid-cols-3 md:gap-x-6 md:border-0 lg:col-span-9 lg:pl-8">
        <FooterColumn wide={wide} title={t("footer.forCustomers")}>
          <ul className="pb-3 text-sm md:pb-0">
            <li><Link href="/discover" className={linkCls}>{t("nav.discover")}</Link></li>
            <li><Link href="/offers" className={linkCls}>{t("nav.offers")}</Link></li>
            <li><Link href="/gift-cards" className={linkCls}>{t("footer.giftCards")}</Link></li>
            <li><Link href="/post-a-job" className={linkCls}>{t("footer.postJob")}</Link></li>
            <li><Link href="/features" className={linkCls}>{t("nav.whyUs")}</Link></li>
            <li><Link href="/customer" className={linkCls}>{t("action.signIn")}</Link></li>
          </ul>
        </FooterColumn>
        <FooterColumn wide={wide} title={t("footer.forBusiness")}>
          <ul className="pb-3 text-sm md:pb-0">
            <li><Link href="/business" className={linkCls}>{t("nav.businessSoftware")}</Link></li>
            <li><Link href="/business/features" className={linkCls}>{t("nav.features")}</Link></li>
            <li><Link href="/pricing" className={linkCls}>{t("nav.pricing")}</Link></li>
            <li><Link href="/business/features/customer-jobs" className={linkCls}>{t("footer.customerJobs")}</Link></li>
            <li><Link href="/business/start" className={linkCls}>{t("footer.listBusiness")}</Link></li>
            <li><Link href="/business/login" className={linkCls}>{t("nav.businessSignIn")}</Link></li>
            <li><Link href="/staff/login" className={linkCls}>{t("nav.teamSignIn")}</Link></li>
          </ul>
        </FooterColumn>
        <FooterColumn wide={wide} title={t("footer.helpContact")}>
          <ul className="pb-3 text-sm md:pb-0">
            <li><Link href="/help" className={linkCls}>{t("nav.help")}</Link></li>
            <li><Link href="/contact" className={linkCls}>{t("footer.contact")}</Link></li>
            <li><Link href="/help#payments" className={linkCls}>{t("footer.payments")}</Link></li>
            <li><Link href="/help#getting-paid" className={linkCls}>{t("footer.gettingPaid")}</Link></li>
            <li><Link href="/about" className={linkCls}>{t("footer.about")}</Link></li>
            <li><Link href="/blog" className={linkCls}>{t("footer.blog")}</Link></li>
          </ul>
        </FooterColumn>
        </nav>
      </div>

      {/* Legal line: browse hubs, legal pages, the one language switch. */}
      <div className="border-t border-white/10">
        <div className="container-page flex flex-col gap-2 py-6 text-sm lg:flex-row lg:items-center lg:justify-between">
          <ul aria-label={t("footer.legal")} className="flex flex-wrap items-center gap-x-5">
            <li className="text-gray-400">{t("footer.rights", { year: new Date().getFullYear() })}</li>
            <li><Link href="/privacy" className={smallLink}>{t("footer.privacy")}</Link></li>
            <li><Link href="/terms" className={smallLink}>{t("footer.terms")}</Link></li>
            <li><Link href="/cookies" className={smallLink}>{t("footer.cookiePolicy")}</Link></li>
            {/* Reopens the consent banner's settings view - PECR requires
                withdrawing consent to be as easy as giving it. */}
            <li>
              <button type="button" onClick={openCookieSettings} className={smallLink}>
                {t("footer.manageCookies")}
              </button>
            </li>
            <li><Link href="/services" className={smallLink}>{t("footer.services")}</Link></li>
            <li><Link href="/salons" className={smallLink}>{t("footer.salons")}</Link></li>
            <li><Link href="/professionals" className={smallLink}>{t("footer.professionals")}</Link></li>
            <li><Link href="/sitemap" className={smallLink}>{t("footer.sitemap")}</Link></li>
          </ul>
          <LanguageSwitcher className="text-gray-300" />
        </div>
      </div>
    </footer>
  );
}
