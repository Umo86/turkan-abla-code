"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Download, Share, X } from "lucide-react";
import { useT } from "@/context/LocaleContext";
import { dashboardMessages } from "@/lib/i18n/messages/dashboard";
import { CONSENT_CHANGED_EVENT, CONSENT_OPEN_EVENT, hasDecided } from "@/lib/cookieConsent";
import { VERIFY_ATTENTION_ATTR } from "@/lib/verifyLater";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "pwa-install-dismissed-at";
const INSTALLED_KEY = "pwa-installed";
const DISMISS_DAYS = 14;
// Shown at most once a week even if never dismissed (QA H6: it came back in
// every new session).
const SHOWN_KEY = "pwa-install-shown-at";
const SHOW_EVERY_DAYS = 7;
// Any open dialog, sheet or full-screen overlay: the prompt steps aside.
// A celebration pill ([data-delight]) sits at the top on phones too, where
// this card goes, so it waits for that as well.
const OVERLAY_SELECTOR = '[role="dialog"], [aria-modal="true"], [data-sheet-open], .fixed.inset-0, [data-delight], [data-verify-banner="pending"], [data-keep-confirm]';


// Storage can throw (Safari private mode, storage disabled by policy): the
// prompt is optional, so a failure just means "no record".
function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* not persisted: the frequency cap falls back to this page view */
  }
}

export default function InstallPrompt() {
  const t = useT(dashboardMessages);
  const pathname = usePathname();
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);
  const [mode, setMode] = useState<"native" | "ios">("native");
  // Hold the prompt back while the cookie banner is on screen: both are fixed to
  // the bottom edge and on a phone they would stack over the page's CTAs.
  const [consentPending, setConsentPending] = useState(false);
  // A modal or sheet is open: never cover it, or the buttons in it (QA H6).
  const [overlayOpen, setOverlayOpen] = useState(false);

  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      setOverlayOpen(
        document.documentElement.hasAttribute(VERIFY_ATTENTION_ATTR) ||
        Array.from(document.querySelectorAll(OVERLAY_SELECTOR)).some((el) => !el.closest("[data-install-prompt]")),
      );
    };
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(check); };
    check();
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: [VERIFY_ATTENTION_ATTR] });
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    const sync = () => setConsentPending(!hasDecided());
    const reopen = () => setConsentPending(true);
    sync();
    window.addEventListener(CONSENT_CHANGED_EVENT, sync);
    window.addEventListener(CONSENT_OPEN_EVENT, reopen);
    return () => {
      window.removeEventListener(CONSENT_CHANGED_EVENT, sync);
      window.removeEventListener(CONSENT_OPEN_EVENT, reopen);
    };
  }, []);

  useEffect(() => {
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true;
    if (isStandalone) {
      // Chrome desktop keeps the tab open after installing — remember it.
      writeStored(INSTALLED_KEY, "1");
      return;
    }
    if (readStored(INSTALLED_KEY)) return;

    const dismissedAt = Number(readStored(DISMISS_KEY) || 0);
    if (dismissedAt && Date.now() - dismissedAt < DISMISS_DAYS * 24 * 60 * 60 * 1000) return;
    const shownAt = Number(readStored(SHOWN_KEY) || 0);
    if (shownAt && Date.now() - shownAt < SHOW_EVERY_DAYS * 24 * 60 * 60 * 1000) return;

    const handler = (event: Event) => {
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
      setMode("native");
      setVisible(true);
    };
    const installedHandler = () => {
      writeStored(INSTALLED_KEY, "1");
      setVisible(false);
    };
    window.addEventListener("beforeinstallprompt", handler);
    window.addEventListener("appinstalled", installedHandler);

    // iOS Safari has no beforeinstallprompt — show manual instructions instead.
    const ua = navigator.userAgent;
    const isIos = /iphone|ipad|ipod/i.test(ua);
    const isSafari = isIos && !/crios|fxios|edgios|opios/i.test(ua);
    let iosTimer: ReturnType<typeof setTimeout> | undefined;
    if (isSafari) {
      iosTimer = setTimeout(() => {
        setMode("ios");
        setVisible(true);
      }, 3000);
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", handler);
      window.removeEventListener("appinstalled", installedHandler);
      if (iosTimer) clearTimeout(iosTimer);
    };
  }, []);

  const dismiss = () => {
    writeStored(DISMISS_KEY, String(Date.now()));
    setVisible(false);
  };

  const install = async () => {
    if (!deferred) return;
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    if (outcome === "accepted") writeStored(INSTALLED_KEY, "1");
    else writeStored(DISMISS_KEY, String(Date.now()));
    setVisible(false);
  };

  // Segment-boundary match: "/gs" and "/gs/..." but not a salon slug like "/gsalon".
  const excluded = ["/embed", "/gs"].some(
    (p) => pathname === p || pathname?.startsWith(`${p}/`)
  );
  // Never in the middle of signing up, onboarding, booking, posting a job or
  // in account screens (dashboards hold save, delete-account and booking
  // buttons along the bottom): on a phone the card sat over them (QA H6).
  const midFlow = [
    "/business/login", "/business/start", "/customer/onboarding", "/staff", "/checkout", "/book",
    "/dashboard", "/customer/jobs/new", "/post-a-job", "/admin",
  ].some((p) => pathname === p || pathname?.startsWith(`${p}/`));
  // The customer sign-in / sign-up page, and the account settings tab (where
  // "Delete my account" lives) - the dashboard overview itself is fine.
  const accountScreen =
    pathname === "/customer" ||
    (pathname === "/customer/dashboard" && typeof window !== "undefined" && new URLSearchParams(window.location.search).get("tab") === "settings");
  const hidden = excluded || midFlow || accountScreen || !visible || consentPending || overlayOpen;

  return hidden ? null : <InstallCard mode={mode} t={t} onInstall={install} onDismiss={dismiss} />;
}

/** Records the showing once per period, when the card actually appears. */
function InstallCard({
  mode,
  t,
  onInstall,
  onDismiss,
}: {
  mode: "native" | "ios";
  t: ReturnType<typeof useT<typeof dashboardMessages.en>>;
  onInstall: () => void;
  onDismiss: () => void;
}) {
  useEffect(() => {
    writeStored(SHOWN_KEY, String(Date.now()));
  }, []);
  const install = onInstall;
  const dismiss = onDismiss;

  return (
    // Phones (r27): IN THE PAGE, just above the footer - not fixed at all, so
    // it can never cover the header, the confirm-email banner, "Is this you?"
    // or any button, at any width (fixed to the top it sat over the header
    // and the banner's "Enter code"). From sm up a small card bottom-right.
    // z-40 sits below dialogs (z-50) should one open while it is up.
    <div data-on-dark data-install-prompt role="region" aria-label={mode === "ios" ? t("install.ios.title") : t("install.title")}
      className="relative mx-3 mb-6 mt-2 sm:fixed sm:m-0 sm:bottom-4 sm:right-4 sm:w-80 z-40 bg-black text-white rounded-2xl shadow-2xl p-4 flex items-start gap-3">
      <div className="w-10 h-10 rounded-xl bg-accent/20 flex items-center justify-center text-accent flex-shrink-0">
        {mode === "ios" ? <Share size={18} /> : <Download size={18} />}
      </div>
      <div className="flex-1 min-w-0">
        {mode === "ios" ? (
          <>
            <p className="font-bold text-sm">{t("install.ios.title")}</p>
            <ol className="text-xs text-white/75 mt-1.5 space-y-1 list-decimal list-inside">
              <li>{t("install.ios.step1")}</li>
              <li>{t("install.ios.step2")}</li>
            </ol>
            <div className="flex gap-2 mt-3">
              <button onClick={dismiss} className="text-white/80 text-xs font-semibold px-1 min-h-[44px] hover:text-white transition">
                {t("banner.notNow")}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="font-bold text-sm">{t("install.title")}</p>
            <p className="text-xs text-white/75 mt-0.5">{t("install.body")}</p>
            <div className="flex gap-2 mt-3">
              <button onClick={install} className="bg-accent text-black text-xs font-bold px-4 min-h-[44px] rounded-lg transition btn-hover-gold">
                {t("install.cta")}
              </button>
              <button onClick={dismiss} className="text-white/80 text-xs font-semibold px-3 min-h-[44px] hover:text-white transition">
                {t("banner.notNow")}
              </button>
            </div>
          </>
        )}
      </div>
      <button onClick={dismiss} className="flex h-11 w-11 -mr-2 -mt-2 flex-shrink-0 items-center justify-center text-white/60 hover:text-white transition" aria-label={t("banner.dismiss")}>
        <X size={16} />
      </button>
    </div>
  );
}
