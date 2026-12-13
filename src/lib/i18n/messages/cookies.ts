/**
 * The cookie-consent banner and its settings panel.
 *
 * A small namespace of its own rather than a block in common.ts: the banner
 * mounts in the root layout like the navbar, but its strings are legal-adjacent
 * and change on a legal clock (with CONSENT_VERSION in src/lib/cookieConsent.ts),
 * not a product one. The cookie POLICY page's prose lives with the other legal
 * documents in marketing.ts (cookiePolicy.*).
 *
 * ICO guidance shapes the copy: refusing must read as neutrally as accepting -
 * no "we value your privacy" softeners around Accept, no guilt framing around
 * Reject. The two choices are named plainly.
 *
 * Read the style rules in ../t.ts before adding a Turkish value.
 */

import type { Messages, TrOf } from "../t.ts";

const en = {
  "cookies.banner.title": "Cookies on Turkan Abla",
  "cookies.banner.body":
    "We use strictly necessary cookies to run the site and, only with your consent, analytics cookies (Google Analytics and the Meta Pixel) to understand how the site is used. You can change your choice at any time.",
  "cookies.banner.policyLink": "Cookie policy",
  // The two decisions carry identical styling in CookieBanner.tsx - equal
  // prominence is an ICO requirement, not a design preference.
  "cookies.banner.acceptAll": "Accept all",
  "cookies.banner.rejectNonEssential": "Reject non-essential",
  "cookies.banner.settings": "Cookie settings",

  "cookies.settings.title": "Cookie settings",
  "cookies.settings.essentialLabel": "Strictly necessary",
  "cookies.settings.essentialBody":
    "Required for signing in, security and your language choice. The site cannot work without them.",
  "cookies.settings.essentialAlways": "Always active",
  "cookies.settings.analyticsLabel": "Analytics",
  "cookies.settings.analyticsBody":
    "Google Analytics and the Meta Pixel, used to understand how the site is used and to measure our advertising. Set only with your consent.",
  "cookies.settings.analyticsToggle": "Allow analytics cookies",
  "cookies.settings.save": "Save choices",
  "cookies.settings.back": "Back",
} as const;

const tr: TrOf<typeof en> = {
  "cookies.banner.title": "Turkan Abla’da çerez kullanımı",
  "cookies.banner.body":
    "Siteyi çalıştırmak için kesinlikle gerekli çerezleri, yalnızca onayınızla da sitenin nasıl kullanıldığını anlamak için analitik çerezleri (Google Analytics ve Meta Pixel) kullanırız. Tercihinizi istediğiniz zaman değiştirebilirsiniz.",
  "cookies.banner.policyLink": "Çerez politikası",
  "cookies.banner.acceptAll": "Tümünü kabul et",
  "cookies.banner.rejectNonEssential": "Gerekli olmayanları reddet",
  "cookies.banner.settings": "Çerez ayarları",

  "cookies.settings.title": "Çerez ayarları",
  "cookies.settings.essentialLabel": "Kesinlikle gerekli",
  "cookies.settings.essentialBody":
    "Giriş, güvenlik ve dil tercihiniz için gereklidir. Site bunlar olmadan çalışamaz.",
  "cookies.settings.essentialAlways": "Her zaman etkin",
  "cookies.settings.analyticsLabel": "Analitik",
  "cookies.settings.analyticsBody":
    "Sitenin nasıl kullanıldığını anlamak ve reklamlarımızı ölçmek için kullanılan Google Analytics ve Meta Pixel. Yalnızca onayınızla kullanılır.",
  "cookies.settings.analyticsToggle": "Analitik çerezlere izin ver",
  "cookies.settings.save": "Seçimleri kaydet",
  "cookies.settings.back": "Geri",
};

export const cookieMessages: Messages<typeof en> = { en, tr };
