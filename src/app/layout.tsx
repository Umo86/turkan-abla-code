import type { Metadata } from "next";
import { Inter, Playfair_Display } from "next/font/google";
import "./globals.css";
import "./studio.css";

/**
 * The app has always styled headings with `font-playfair`, but no webfont was
 * ever loaded - `--font-playfair` was defined in globals.css as
 * `Georgia, "Times New Roman", serif`, so every "Playfair Display" heading
 * actually rendered as Georgia.
 *
 * `latin-ext` is NOT optional here. Plain `latin` omits ğ ı İ ş ç ö ü, and the
 * city list covers all 81 Turkish provinces - Şanlıurfa, Kahramanmaraş,
 * Çanakkale and 27 others would render mid-list in the fallback font.
 *
 * Inter is loaded as a variable font (no `weight`), so one file covers the whole
 * range. Playfair is only ever drawn at 400 (r43: no bold headings), upright
 * and italic; globals.css pins every Playfair element to 400.
 */
const inter = Inter({
  subsets: ["latin", "latin-ext"],
  display: "swap",
  variable: "--font-inter",
});

const playfair = Playfair_Display({
  subsets: ["latin", "latin-ext"],
  weight: "400",
  style: ["normal", "italic"],
  display: "swap",
  // Headings only, and the latin + latin-ext files were being
  // preloaded on every route though most are unused above the fold (console
  // "preloaded but not used" warnings). They still load on demand.
  preload: false,
  variable: "--font-playfair",
});

import type { Viewport } from "next";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#000000",
  viewportFit: "cover",
};

/**
 * The fallback title and description every page inherits unless it exports its
 * own generateMetadata. It has to be a function rather than a constant so a
 * Turkish visitor does not get an English browser tab and an English search
 * snippet on the pages that do not override it (the auth screens, /reschedule,
 * /checkout/success).
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(commonMessages);
  const locale = await getServerLocale();
  const title = t("meta.title");
  const description = t("meta.description");
  return {
    // Resolves relative OG/canonical URLs to absolute ones (required for social
    // share previews and canonical tags to work).
    metadataBase: new URL("https://www.turkanabla.com"),
    title,
    description,
    manifest: "/manifest.webmanifest",
    appleWebApp: {
      capable: true,
      statusBarStyle: "black-translucent",
      title: "Turkan Abla",
    },
    icons: {
      // Exact-size PNGs (pixel-hinted drawings) so a browser tab never shrinks
      // a big icon down to 16px; app/favicon.ico (16/32/48) covers the rest.
      icon: [
        { url: "/icons/favicon-16.png", sizes: "16x16", type: "image/png" },
        { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
        { url: "/favicon.png", sizes: "96x96", type: "image/png" },
      ],
      apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
    },
    formatDetection: {
      telephone: false,
    },
    // Social share preview (Facebook, LinkedIn, WhatsApp, iMessage, etc.).
    // Pages that set their own openGraph override this; the rest inherit it.
    openGraph: {
      type: "website",
      siteName: "Turkan Abla",
      title,
      description,
      url: "/",
      locale: locale === "tr" ? "tr_TR" : "en_GB",
      images: [{ url: "/hero.jpg", width: 1200, height: 630, alt: "Turkan Abla" }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/hero.jpg"],
    },
  };
}

import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import AnalyticsScripts from "@/components/AnalyticsScripts";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import InstallPrompt from "@/components/InstallPrompt";
import CookieBanner from "@/components/CookieBanner";
import { BusinessProvider } from "@/context/BusinessContext";
import { LocaleProvider } from "@/context/LocaleContext";
import { DelightProvider } from "@/context/DelightContext";
import { getServerLocale } from "@/utils/locale";
import { serverT } from "@/utils/serverT";
import { commonMessages } from "@/lib/i18n/messages/common";
import { headers } from "next/headers";

/**
 * Resolving the locale here reads a cookie, which opts every route into dynamic
 * rendering. That is the deliberate price of keeping ONE url per page: no /tr
 * prefix, so every link already in the wild - in sent emails, in the embedded
 * booking widget, in salons' own QR codes - keeps working unchanged.
 *
 * The value is passed down as a prop rather than re-read on the client, so the
 * server and the first client render always agree.
 */
export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getServerLocale();
  // Set by src/proxy.ts for the pre-launch holding page: no site chrome there.
  const requestHeaders = await headers();
  const comingSoon = requestHeaders.get("x-coming-soon") === "1";
  const landing = requestHeaders.get("x-landing") === "1";

  if (landing) {
    return (
      <html lang={locale} className={`${inter.variable} ${playfair.variable}`}>
        <body className="studio-market flex flex-col min-h-screen">
          <AnalyticsScripts />
          <LocaleProvider initialLocale={locale}>
            {children}
            <CookieBanner />
          </LocaleProvider>
        </body>
      </html>
    );
  }

  if (comingSoon) {
    return (
      <html lang={locale} className={`${inter.variable} ${playfair.variable}`}>
        <body className="studio-market flex flex-col min-h-screen">
          <LocaleProvider initialLocale={locale}>{children}</LocaleProvider>
        </body>
      </html>
    );
  }

  return (
    <html lang={locale} className={`${inter.variable} ${playfair.variable}`}>
      <body className="studio-market flex flex-col min-h-screen">
        <AnalyticsScripts />
        <ServiceWorkerRegister />
        <LocaleProvider initialLocale={locale}>
          <BusinessProvider>
            <Navbar />
            {/* Customer "delight" moments (thank-you pill, milestone burst).
                Inert until a customer-facing page calls useDelight(). */}
            <DelightProvider>{children}</DelightProvider>
            {/* In the page flow on phones, above the footer (r27). */}
            <InstallPrompt />
            <Footer />
            {/* PECR consent banner. AnalyticsScripts (above) renders nothing
                until this banner records a positive analytics opt-in. */}
            <CookieBanner />
          </BusinessProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}


