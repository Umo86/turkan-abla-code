"use client";

import { useEffect, useState } from "react";
import BrandMark from "@/components/BrandMark";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { useSupabaseUser } from "@/hooks/useSupabaseUser";
import { signOutWithSupabase } from "@/lib/supabaseAuth";
import InstagramIcon from "@/components/InstagramIcon";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { useT } from "@/context/LocaleContext";
import { commonMessages } from "@/lib/i18n/messages/common";
import { INSTAGRAM_HANDLE, INSTAGRAM_URL } from "@/lib/social";
import { dashboardHrefForRole } from "@/lib/dashboardNav";

// hrefs are NOT localised - there is one url per page in both languages.
// r29: no "Home" in the desktop row (the logo is home; on the business site
// "Home" led to the CUSTOMER home page). "Features" is the business features
// page only: the customer /features page is "Why Turkan Abla", in the drawer
// and the footer, so the same word never means two pages. Help on both.
type NavLink = { href: string; key: "nav.home" | "nav.discover" | "nav.offers" | "footer.giftCards" | "nav.help" | "nav.whyUs" | "nav.businessSoftware" | "nav.features" | "nav.pricing" };
const CUSTOMER_LINKS: readonly NavLink[] = [
  { href: "/discover", key: "nav.discover" },
  { href: "/offers", key: "nav.offers" },
  { href: "/gift-cards", key: "footer.giftCards" },
  { href: "/help", key: "nav.help" },
];
const CUSTOMER_DRAWER_EXTRA: readonly NavLink[] = [{ href: "/features", key: "nav.whyUs" }];

const BUSINESS_LINKS: readonly NavLink[] = [
  { href: "/business", key: "nav.businessSoftware" },
  { href: "/business/features", key: "nav.features" },
  { href: "/pricing", key: "nav.pricing" },
  { href: "/help", key: "nav.help" },
];
const HOME_LINK: NavLink = { href: "/", key: "nav.home" };

// Sign-in screens: the header's own "Sign in" would point at the page you are on.
const SIGN_IN_PAGES = ["/customer", "/business/login", "/staff/login"];

/**
 * r43 header. Sticky on every page: 72px on desktop, 60px on phones. On the
 * home page it starts transparent over the hero photo (white type) and turns
 * white with a hairline once the page has scrolled ~80px, or while the phone
 * drawer is open, so the logo and language switch are never white on white.
 */
export default function Navbar() {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { user, role, loading } = useSupabaseUser();
  const userRole = role;
  const t = useT(commonMessages);
  // "Start free" is true everywhere: the same free plan in every country.
  const startLabel = t("nav.startFree");
  const isHome = pathname === "/";

  // Close the drawer whenever the route changes (covers links, back/forward and
  // router.push), and stop the page behind it scrolling while it is open.
  useEffect(() => {
    setIsOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isHome) return;
    const onScroll = () => setScrolled(window.scrollY > 80);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [isHome]);

  useEffect(() => {
    if (!isOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [isOpen]);

  if (
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/customer/dashboard") ||
    pathname.startsWith("/staff/dashboard") ||
    pathname.startsWith("/embed") ||
    // The business sign-up has its own header (logo, language, sign out).
    pathname.startsWith("/business/start") ||
    pathname.startsWith("/gs")
  ) {
    return null;
  }

  const businessSegment = pathname.startsWith("/business") ? pathname.split("/")[2] : undefined;
  const isBusinessSite =
    pathname === "/pricing" ||
    (pathname.startsWith("/business") &&
      (!businessSegment || businessSegment === "login" || businessSegment === "features" || businessSegment.endsWith("-software")));

  const centerLinks = isBusinessSite ? BUSINESS_LINKS : CUSTOMER_LINKS;
  // The business drawer ends with "For customers", which is the same page as Home.
  const drawerLinks = isBusinessSite ? centerLinks : [HOME_LINK, ...centerLinks, ...CUSTOMER_DRAWER_EXTRA];
  const current = (href: string) => (pathname === href ? ("page" as const) : undefined);

  // Transparent white-on-photo bar: home, at the top, drawer closed.
  const overPhoto = isHome && !scrolled && !isOpen;
  const onSignInPage = SIGN_IN_PAGES.includes(pathname);
  const hideDashboardLink =
    pathname.startsWith("/customer") ||
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/staff/dashboard");

  const isLoaded = !loading;
  const isLoggedIn = Boolean(user);
  // Each role's own dashboard (staff used to be sent to the customer one).
  const dashboardHref = dashboardHrefForRole(userRole);

  const handleFbLogout = async () => {
    await signOutWithSupabase();
    window.location.href = "/";
  };

  // Button looks for the bar: gold on the photo, black on white.
  const primaryBtn = overPhoto ? "bg-accent text-ink btn-hover-gold" : "bg-ink text-white btn-hover";
  const outlineBtn = overPhoto ? "border border-white/70 text-white btn-hover" : "border border-ink text-ink btn-hover";
  const navBtn = "inline-flex h-11 items-center justify-center whitespace-nowrap rounded px-4 xl:px-5 text-sm font-semibold transition";
  const textLink = "inline-flex min-h-[44px] items-center whitespace-nowrap text-sm font-medium underline-offset-[6px] decoration-1 hover:underline";

  return (
    <nav
      aria-label={t("nav.mainAria")}
      data-over-photo={overPhoto ? "" : undefined}
      className={`w-full z-50 px-3 min-[360px]:px-4 md:px-8 lg:px-6 xl:px-12 h-[60px] lg:h-[72px] flex justify-between items-center gap-3 transition-colors duration-200 ${
        isHome ? "fixed top-0 inset-x-0" : "sticky top-0"
      } ${overPhoto ? "bg-transparent text-white border-b border-transparent" : "bg-white text-ink border-b border-black/[.08]"}`}
    >
      {/* Left side (Logo). data-on-dark while the bar is on the photo, so focus
          rings there are light (globals.css). */}
      <div className={`text-lg min-[360px]:text-xl sm:text-2xl font-bold font-playfair tracking-wide shrink-0`} data-on-dark={overPhoto ? "" : undefined}>
        {/* Mark + wordmark read as one lockup, so the whole thing is the link. */}
        <Link href="/" className="inline-flex min-h-[44px] items-center gap-2.5" aria-label={t("nav.homeAria")}>
          <BrandMark />
          <span>Turkan Abla</span>
        </Link>
        {isBusinessSite && <span className={`ml-2 hidden sm:inline lg:hidden xl:inline text-xs font-sans font-medium uppercase tracking-[0.24em] align-middle ${overPhoto ? "text-accent" : "text-accent-ink"}`}>{t("nav.forBusiness")}</span>}
      </div>

      {/* Middle menu */}
      <div data-on-dark={overPhoto ? "" : undefined} className="hidden lg:flex gap-3 xl:gap-6 items-center justify-center text-sm font-medium flex-1 px-2 xl:px-6">
        {centerLinks.map((link) => (
          <Link key={link.href} href={link.href} aria-current={current(link.href)} className="inline-flex min-h-[44px] min-w-[44px] justify-center items-center px-1 whitespace-nowrap underline-offset-[10px] decoration-1 hover:underline aria-[current=page]:underline aria-[current=page]:decoration-accent">{t(link.key)}</Link>
        ))}
      </div>

      {/* Right side. The language switcher sits OUTSIDE the auth ternary so it
          renders once and never disappears while the session loads. */}
      <div data-on-dark={overPhoto ? "" : undefined} className="hidden lg:flex gap-3 xl:gap-4 items-center justify-end shrink-0">
        <LanguageSwitcher />
        {!isLoaded ? (
          <div className="h-11 w-24" aria-hidden="true" />
        ) : isLoggedIn ? (
          <div className="flex gap-3 xl:gap-4 items-center">
            {!hideDashboardLink && dashboardHref && (
              <Link href={dashboardHref} className={`${navBtn} ${primaryBtn}`}>{t("nav.backToDashboard")}</Link>
            )}
            <button type="button" onClick={handleFbLogout} className={textLink}>
              {t("nav.signOut")}
            </button>
          </div>
        ) : isBusinessSite ? (
          <div className="flex gap-3 xl:gap-4 items-center">
            {!onSignInPage && <Link href="/business/login" className={textLink}>{t("nav.businessSignIn")}</Link>}
            <Link href="/business/start" className={`${navBtn} ${primaryBtn}`}>{startLabel}</Link>
            {/* Fits from 1360px in EN and TR; below that the footer, logo and drawer lead there. */}
            <Link href="/" className="hidden min-[1360px]:inline-flex min-h-[44px] items-center text-sm text-current opacity-70 hover:opacity-100 transition whitespace-nowrap">{t("nav.forCustomers")}</Link>
          </div>
        ) : (
          <div className="flex gap-4 xl:gap-5 items-center">
            {!onSignInPage && <Link href="/customer" className={textLink}>{t("action.signIn")}</Link>}
            <Link href="/business" className={`${navBtn} ${outlineBtn}`}>{t("nav.forBusinesses")}</Link>
          </div>
        )}
      </div>

      {/* Phones: switcher stays visible WITHOUT opening the menu - a visitor who
          cannot read the English nav should not have to navigate it first. */}
      <div className="lg:hidden flex items-center gap-1 ml-auto" data-on-dark={overPhoto ? "" : undefined}>
        <LanguageSwitcher />
        <button
          type="button"
          className="relative z-50 -mr-2 flex h-11 w-11 items-center justify-center rounded"
          onClick={() => setIsOpen(!isOpen)}
          aria-label={t("nav.toggleMenu")}
          aria-expanded={isOpen}
          aria-controls="mobile-navigation"
        >
          {isOpen ? <X size={26} strokeWidth={1.5} /> : <Menu size={26} strokeWidth={1.5} />}
        </button>
      </div>

      {/* Phone drawer. Sits under the (now white) bar, so the logo, the language
          switch and the close button stay visible and dark. */}
      {isOpen && (
          <div
            id="mobile-navigation"
            className="fixed inset-x-0 bottom-0 top-[60px] w-full overscroll-contain bg-white text-ink z-40 flex flex-col px-6 pb-8 pt-2 overflow-y-auto animate-drawer-in"
          >
            <div className="flex flex-col text-lg">
              {drawerLinks.map((link) => (
                <Link key={link.href} href={link.href} onClick={() => setIsOpen(false)} aria-current={current(link.href)} className="flex min-h-[56px] items-center border-b border-black/[.08] font-playfair text-[1.375rem] aria-[current=page]:underline aria-[current=page]:decoration-accent aria-[current=page]:decoration-1 aria-[current=page]:underline-offset-8">{t(link.key)}</Link>
              ))}
              {!isLoaded ? null : isLoggedIn ? (
                <>
                  {!hideDashboardLink && dashboardHref && (
                    <Link href={dashboardHref} onClick={() => setIsOpen(false)} className="btn-rose mt-6 w-full">{t("nav.backToDashboard")}</Link>
                  )}
                  {user && (
                    <button type="button" onClick={handleFbLogout} className="btn-outline mt-3 w-full">
                      {t("nav.signOut")}
                    </button>
                  )}
                </>
              ) : isBusinessSite ? (
                <>
                  <Link href="/business/start" onClick={() => setIsOpen(false)} className="btn-rose mt-6 w-full">{startLabel}</Link>
                  <Link href="/business/login" onClick={() => setIsOpen(false)} className="btn-outline mt-3 w-full">{t("nav.businessSignIn")}</Link>
                  <Link href="/staff/login" onClick={() => setIsOpen(false)} className="flex min-h-[48px] items-center justify-center text-base font-medium text-gray-700 hover:text-black transition">{t("nav.teamSignIn")}</Link>
                  <Link href="/" onClick={() => setIsOpen(false)} className="flex min-h-[48px] items-center justify-center text-base font-medium text-gray-700 hover:text-black transition">{t("nav.forCustomers")}</Link>
                </>
              ) : (
                <>
                  <Link href="/customer" onClick={() => setIsOpen(false)} className="btn-rose mt-6 w-full">{t("action.signIn")}</Link>
                  {/* r30: a business owner on a phone reaches her sign-in from here.
                      Secondary, under the customer's own Sign in. */}
                  <Link href="/business/login" onClick={() => setIsOpen(false)} className="flex min-h-[48px] items-center justify-center text-base font-medium text-gray-700 hover:text-black transition">{t("nav.businessSignIn")}</Link>
                  <Link href="/business" onClick={() => setIsOpen(false)} className="btn-outline w-full">{t("nav.forBusinesses")}</Link>
                </>
              )}
            </div>
            <a
              href={INSTAGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${t("social.instagramAria")} ${INSTAGRAM_HANDLE}`}
              className="mt-auto flex min-h-[52px] items-center justify-center gap-2.5 pt-6 text-base font-medium text-gray-700 transition hover:text-black"
            >
              <InstagramIcon className="h-5 w-5" />
              <span>{INSTAGRAM_HANDLE}</span>
            </a>
          </div>
      )}
    </nav>
  );
}
