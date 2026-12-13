"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useT } from "@/context/LocaleContext";
import { cookieMessages } from "@/lib/i18n/messages/cookies";
import {
  CONSENT_OPEN_EVENT,
  hasDecided,
  readConsent,
  writeConsent,
} from "@/lib/cookieConsent";

/**
 * ONE class string for BOTH decision buttons. The ICO requires "Reject all" to
 * be exactly as prominent as "Accept all" - same size, same weight, same
 * colour. Sharing the constant makes a dark-pattern regression a visible diff,
 * and tests/cookie-consent.test.mjs pins that both buttons use it.
 */
const CHOICE_BUTTON_CLASSES =
  "flex min-h-[44px] items-center justify-center rounded border border-white px-4 py-2 text-[13px] font-semibold leading-tight text-white text-center btn-hover transition sm:px-5 sm:text-sm lg:whitespace-nowrap";

/**
 * The PECR reg. 6 consent banner. Shown after mount (never during SSR, so no
 * hydration flash) whenever no valid decision is stored - including when a
 * stored decision was made against an older CONSENT_VERSION. There is no
 * dismiss control: the only ways out are the three choices, because an
 * undecided visitor must stay undecided rather than silently tracked.
 *
 * The footer's "Manage cookies" control reopens it (settings view) via
 * CONSENT_OPEN_EVENT, which is what makes consent revocable at any time.
 */
export default function CookieBanner() {
  const t = useT(cookieMessages);
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [analyticsChecked, setAnalyticsChecked] = useState(false);

  useEffect(() => {
    if (!hasDecided()) setVisible(true);

    const reopen = () => {
      setAnalyticsChecked(readConsent()?.analytics === true);
      setPanelOpen(true);
      setVisible(true);
    };
    window.addEventListener(CONSENT_OPEN_EVENT, reopen);
    return () => window.removeEventListener(CONSENT_OPEN_EVENT, reopen);
  }, []);

  const decide = useCallback((analytics: boolean) => {
    writeConsent(analytics);
    setVisible(false);
    setPanelOpen(false);
  }, []);

  // While the banner floats over the page, publish how much of the bottom of
  // the screen it takes up, so bottom-stuck controls (the onboarding wizard's
  // Back / Skip / Continue bar) can sit above it instead of behind it.
  const bannerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const root = document.documentElement;
    const node = bannerRef.current;
    if (!visible || !node) {
      root.style.removeProperty("--cookie-banner-space");
      return;
    }
    const measure = () => {
      const space = Math.max(0, Math.ceil(window.innerHeight - node.getBoundingClientRect().top));
      root.style.setProperty("--cookie-banner-space", `${space}px`);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(node);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      root.style.removeProperty("--cookie-banner-space");
    };
  }, [visible, panelOpen]);

  const acceptAll = useCallback(() => decide(true), [decide]);
  const rejectNonEssential = useCallback(() => decide(false), [decide]);
  const saveChoices = useCallback(() => decide(analyticsChecked), [decide, analyticsChecked]);

  // Same segment-boundary exclusion as InstallPrompt: the embeddable booking
  // widget and the /gs flow render inside other people's pages, where a
  // full-width banner would wreck the host layout. No banner means no consent
  // there, which means the gated scripts simply never load - still compliant.
  // The business sign-up wizard is excluded too: on a phone the banner sat
  // over the form and the Continue button (no consent = no analytics there).
  const excluded = ["/embed", "/gs", "/business/start"].some(
    (p) => pathname === p || pathname?.startsWith(`${p}/`)
  );
  if (excluded) return null;
  if (!visible) return null;

  return (
    <div
      ref={bannerRef}
      role="dialog"
      aria-modal="false"
      aria-label={t("cookies.banner.title")}
      data-on-dark
      className="fixed inset-x-2 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] z-[70] mx-auto max-h-[85dvh] max-w-[1100px] overflow-y-auto overscroll-contain rounded-2xl border border-white/15 bg-black text-white shadow-2xl sm:inset-x-4 sm:bottom-4"
    >
      {/* A compact floating card, not a full-width wall: on a 390px phone it
          stays under a quarter of the screen so the hero search and the main
          buttons remain usable while the visitor is still undecided. */}
      <div className="px-4 py-3 sm:px-5 sm:py-4">
        {panelOpen ? (
          <div>
            <p className="font-bold text-sm">{t("cookies.settings.title")}</p>

            <div className="mt-3 space-y-3">
              <div className="flex flex-col items-start gap-2 rounded-xl bg-white/5 p-3 sm:flex-row sm:justify-between sm:gap-4">
                <div>
                  <p className="text-sm font-semibold">{t("cookies.settings.essentialLabel")}</p>
                  <p className="text-xs text-white/75 mt-0.5 max-w-2xl">{t("cookies.settings.essentialBody")}</p>
                </div>
                <span className="text-xs font-semibold text-white/60 pt-0.5 sm:whitespace-nowrap">
                  {t("cookies.settings.essentialAlways")}
                </span>
              </div>

              <div className="flex flex-col items-start gap-2 rounded-xl bg-white/5 p-3 sm:flex-row sm:justify-between sm:gap-4">
                <div>
                  <p className="text-sm font-semibold">{t("cookies.settings.analyticsLabel")}</p>
                  <p className="text-xs text-white/75 mt-0.5 max-w-2xl">{t("cookies.settings.analyticsBody")}</p>
                </div>
                <label className="flex min-h-[44px] items-center gap-2 pt-0.5 cursor-pointer sm:min-h-0 sm:whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={analyticsChecked}
                    onChange={(event) => setAnalyticsChecked(event.target.checked)}
                    className="h-4 w-4 accent-white"
                    aria-label={t("cookies.settings.analyticsToggle")}
                  />
                  <span className="text-xs font-semibold">{t("cookies.settings.analyticsToggle")}</span>
                </label>
              </div>
            </div>

            <div className="mt-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <button type="button" className={CHOICE_BUTTON_CLASSES} onClick={saveChoices}>
                {t("cookies.settings.save")}
              </button>
              <button
                type="button"
                onClick={() => setPanelOpen(false)}
                className="min-h-[44px] text-sm font-semibold underline underline-offset-4 text-white/80 hover:text-white transition sm:ml-1"
              >
                {t("cookies.settings.back")}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-6">
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-bold">{t("cookies.banner.title")}</p>
                {/* Phones: "Cookie settings" is a small link beside the title,
                    so the two decisions get the full row underneath. */}
                <button
                  type="button"
                  onClick={() => setPanelOpen(true)}
                  className="-my-3.5 shrink-0 py-3.5 text-xs font-semibold text-white/80 underline underline-offset-4 transition hover:text-white lg:hidden"
                >
                  {t("cookies.banner.settings")}
                </button>
              </div>
              <p className="mt-1 text-[13px] leading-snug text-white/80">
                {t("cookies.banner.body")}{" "}
                <Link href="/cookies" className="whitespace-nowrap py-3 underline underline-offset-2 text-white hover:text-accent transition">
                  {t("cookies.banner.policyLink")}
                </Link>
              </p>
            </div>
            {/* Equal columns at every width, so Accept and Reject are always the
                same size (ICO: equally prominent), whatever the label length. */}
            <div className="grid shrink-0 grid-cols-2 gap-2 lg:grid-cols-[1fr_1fr_auto] lg:items-center lg:gap-3">
              <button type="button" className={CHOICE_BUTTON_CLASSES} onClick={acceptAll}>
                {t("cookies.banner.acceptAll")}
              </button>
              <button type="button" className={CHOICE_BUTTON_CLASSES} onClick={rejectNonEssential}>
                {t("cookies.banner.rejectNonEssential")}
              </button>
              <button
                type="button"
                onClick={() => setPanelOpen(true)}
                className="hidden min-h-[44px] items-center whitespace-nowrap text-sm font-semibold text-white/80 underline underline-offset-4 transition hover:text-white lg:flex"
              >
                {t("cookies.banner.settings")}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
