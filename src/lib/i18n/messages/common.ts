/**
 * Chrome and shared vocabulary: the navbar, the footer, dialog defaults, and
 * the buttons that appear on twenty different screens.
 *
 * THIS FILE SETS THE HOUSE STYLE. Every other namespace echoes its vocabulary,
 * so a word settled here should not be re-invented elsewhere: "Sign in", not
 * "Log in"; "Try again", not "Retry"; "Dashboard", not "Control panel". The
 * register is polished and warm - courteous, precise, calm. Navigation and
 * primary tabs are Title Case; buttons, field labels and body copy are
 * sentence case; every error message ends in a full stop. No exclamation
 * marks, and no emoji.
 *
 * Read the style rules in ../t.ts before adding a Turkish value.
 */

import type { Messages, TrOf } from "../t.ts";

const en = {
  // ---- navigation (Title Case; the pill buttons beside it are sentence case)
  "nav.home": "Home",
  "nav.discover": "Discover",
  "nav.features": "Features",
  "nav.offers": "Offers",
  "nav.businessSoftware": "Business Software",
  "nav.pricing": "Pricing",
  "nav.forBusiness": "for Business",
  "nav.homeAria": "Turkan Abla home",
  "nav.toggleMenu": "Toggle menu",
  // Was "Take me back to my Dashboard" - a capital D mid-sentence, and longer
  // than the button it lives in.
  "nav.backToDashboard": "Back to my dashboard",
  "nav.signOut": "Sign out",
  "account.menu": "Account",
  "account.language": "Language",
  // A free service's price (the same word as home.business.freePrice).
  "price.free": "Free",
  // Owner-specified wording: both actions named, so first-time visitors know
  // registration lives behind the same door as sign-in.
  "nav.forBusinesses": "For businesses",
  "nav.startFree": "Start free",
  "nav.forCustomers": "For customers →",

  // ---- footer
  // Was "elite ... exclusive ... Elevating beauty standards." - three claims
  // and no information. The second sentence now says what the platform does.
  "footer.blurb":
    "Find Turkish-speaking beauty professionals anywhere, and book and manage your appointments in one place.",
  "footer.forCustomers": "For Customers",
  "footer.forBusiness": "For Businesses",
  "footer.legal": "Legal",
  "footer.services": "Services",
  "footer.salons": "Salons",
  "footer.professionals": "Professionals",
  "footer.giftCards": "Gift Cards",
  "footer.postJob": "Post a Job",
  "footer.listBusiness": "List Your Business",
  "footer.payments": "Payments",
  "footer.customerJobs": "Customer Job Requests",
  "footer.privacy": "Privacy Policy",
  "footer.terms": "Terms of Service",
  "footer.cookiePolicy": "Cookie Policy",
  // A control, not a nav destination, so sentence case like the pill buttons.
  // Reopens the consent banner - PECR requires consent to be as easy to
  // withdraw as it was to give.
  "footer.manageCookies": "Manage cookies",
  "footer.about": "About",
  "footer.blog": "Blog",
  "footer.sitemap": "Sitemap",
  "footer.rights": "© {year} Turkan Abla. All rights reserved.",
  "footer.followUs": "Follow us",
  // Accessible name for the icon link; the handle is appended in the markup.
  "social.instagramAria": "Turkan Abla on Instagram (opens in a new tab)",

  // ---- generic actions, reused everywhere
  "action.save": "Save",
  "action.saving": "Saving…",
  "action.cancel": "Cancel",
  "action.close": "Close",
  "action.back": "Back",
  "action.next": "Next",
  "action.continue": "Continue",
  "action.confirm": "Confirm",
  "action.delete": "Delete",
  "action.edit": "Edit",
  "action.remove": "Remove",
  "action.add": "Add",
  "action.retry": "Try again",
  "action.viewAll": "View all",
  "action.copy": "Copy",
  "action.copied": "Copied",
  "action.signIn": "Sign in",
  "action.signUp": "Sign up",

  // ---- states (error messages take a full stop and no contraction)
  "state.loading": "Loading…",
  "state.saved": "Saved",
  "state.error": "Something went wrong. Please try again.",
  "state.required": "This field is required.",
  "state.optional": "Optional",

  // ---- confirm dialog defaults
  "dialog.confirmDefault": "Yes, continue",
  "dialog.cancelDefault": "Go back",

  // ---- not found
  "notFound.eyebrow": "Page not found",
  "notFound.title": "This page is having a touch\u2011up",
  "notFound.body": "The page you\u2019re looking for has moved or no longer exists. Let\u2019s find you something beautiful instead.",
  "notFound.cta": "Back to home",
  "notFound.ctaDiscover": "Browse the directory",

  // ---- the root layout's fallback metadata, inherited by any page that does
  // not export its own generateMetadata (the auth screens, /reschedule, …)
  "meta.title": "Turkan Abla | Book hair, nails, makeup and spa appointments",
  "meta.description": "Find Turkish-speaking beauty professionals anywhere. Book hair, nails, makeup, skin and spa appointments with salons and independent professionals.",

  // ---- passwordless login (shared by every role's sign-in screen)
  "login.code.sendButton": "Email me a sign-in code",
  "login.code.sentTo": "We\u2019ve emailed a 6-digit code to {email}.",
  "login.code.label": "6-digit code",
  "login.code.submit": "Sign in",
  "login.resetExpired": "Password reset links are no longer used. Enter your email below and sign in with the code we send you.",
  "login.code.resend": "Send a new code",
  "login.code.resendWait": "You can request another code in {seconds}s.",
  "login.code.changeEmail": "Use a different email",
  // r28: true without naming a duration (no expiry was changed).
  "login.code.help": "Codes expire after a short time. Check your spam folder if it hasn\u2019t arrived.",
  "login.code.invalid": "That code didn\u2019t match or has expired. Please try again.",
  "login.code.sendFailed": "We couldn\u2019t send the code. Please check the email address and try again.",
  "login.code.noAccount": "No account found with this email address. Use Sign up to create one.",
  "login.code.wrongOrExpired": "That code didn’t match or has expired. Check the latest email or send a new code.",

  // ---- a dashboard whose data has not arrived (r27 live test)
  "load.slow.title": "This is taking longer than usual",
  "load.slow.body": "We could not load your page yet. Check your connection and try again.",

  // ---- r29 menus: one sign-in per audience, help, footer groups
  "nav.mainAria": "Main",
  "nav.help": "Help",
  "nav.whyUs": "Why Turkan Abla",
  "nav.businessSignIn": "Business sign in",
  "nav.teamSignIn": "Team member sign in",
  "footer.navAria": "Footer",
  "footer.helpContact": "Help and Contact",
  "footer.contact": "Contact Us",
  "footer.gettingPaid": "Getting Paid",

  // ---- r30: sign-in pages point at each other (one line each)
  "auth.haveBusiness": "Have a business?",
  "auth.lookingToBook": "Looking to book?",
  "nav.customerSignIn": "Customer sign in",
  // ---- the searchable country picker (src/components/CountrySelect.tsx)
  "country.choose": "Choose your country",
  "country.search": "Search countries",
  "country.noMatch": "No country matches that search.",
  "country.callingCode": "Country code",
} as const;

const tr: TrOf<typeof en> = {
  // ---- navigation
  "nav.home": "Ana Sayfa",
  "nav.discover": "Keşfet",
  "nav.features": "Özellikler",
  "nav.offers": "Fırsatlar",
  "nav.businessSoftware": "İşletme Yazılımı",
  "nav.pricing": "Fiyatlar",
  "nav.forBusiness": "İşletmeler için",
  "nav.homeAria": "Turkan Abla ana sayfa",
  "nav.toggleMenu": "Menüyü aç/kapat",
  "nav.backToDashboard": "Panelime dön",
  "nav.signOut": "Çıkış yap",
  "account.menu": "Hesap",
  "account.language": "Dil",
  "price.free": "Ücretsiz",
  // "Müşteri" dağıtılır: girişi/kaydı - iki eylem tek düğmede.
  "nav.forBusinesses": "İşletmeler için",
  "nav.startFree": "Ücretsiz başla",
  "nav.forCustomers": "Müşteriler için →",

  // ---- footer
  "footer.blurb":
    "Dünyanın her yerinde Türkçe konuşan güzellik uzmanlarını bulun; randevularınızı tek bir yerden alın ve yönetin.",
  "footer.forCustomers": "Müşteriler İçin",
  "footer.forBusiness": "İşletmeler İçin",
  "footer.legal": "Yasal",
  "footer.services": "Hizmetler",
  "footer.salons": "Salonlar",
  "footer.professionals": "Uzmanlar",
  "footer.giftCards": "Hediye Kartları",
  "footer.postJob": "Talep Oluştur",
  "footer.listBusiness": "İşletmenizi Ekleyin",
  "footer.payments": "Ödemeler",
  "footer.customerJobs": "Müşteri Talepleri",
  "footer.privacy": "Gizlilik Politikası",
  "footer.terms": "Kullanım Koşulları",
  "footer.cookiePolicy": "Çerez Politikası",
  // Kontrol düğmesi - çıplak emir kipi (../t.ts, kural 5).
  "footer.manageCookies": "Çerezleri yönet",
  "footer.about": "Hakkımızda",
  "footer.blog": "Blog",
  "footer.sitemap": "Site Haritası",
  "footer.rights": "© {year} Turkan Abla. Tüm hakları saklıdır.",
  "footer.followUs": "Bizi takip edin",
  "social.instagramAria": "Instagram’da Turkan Abla (yeni sekmede açılır)",

  // ---- generic actions (bare imperative - rule 5 in ../t.ts)
  "action.save": "Kaydet",
  "action.saving": "Kaydediliyor…",
  "action.cancel": "Vazgeç",
  "action.close": "Kapat",
  "action.back": "Geri",
  "action.next": "İleri",
  "action.continue": "Devam et",
  "action.confirm": "Onayla",
  "action.delete": "Sil",
  "action.edit": "Düzenle",
  "action.remove": "Kaldır",
  "action.add": "Ekle",
  "action.retry": "Tekrar dene",
  "action.viewAll": "Tümünü gör",
  "action.copy": "Kopyala",
  "action.copied": "Kopyalandı",
  "action.signIn": "Giriş yap",
  "action.signUp": "Kayıt ol",

  // ---- states
  "state.loading": "Yükleniyor…",
  "state.saved": "Kaydedildi",
  "state.error": "Bir sorun oluştu. Lütfen tekrar deneyin.",
  "state.required": "Bu alan zorunludur.",
  "state.optional": "İsteğe bağlı",

  // ---- confirm dialog defaults
  "dialog.confirmDefault": "Evet, devam et",
  "dialog.cancelDefault": "Geri dön",

  // ---- not found
  "notFound.eyebrow": "Sayfa bulunamadı",
  "notFound.title": "Bu sayfa makyajını tazeliyor",
  "notFound.body": "Aradığınız sayfa taşınmış ya da artık yok. Gelin, size güzel bir şey bulalım.",
  "notFound.cta": "Ana sayfaya dön",
  "notFound.ctaDiscover": "Rehbere göz at",

  // ---- root metadata
  "meta.title": "Turkan Abla | Saç, tırnak, makyaj ve spa randevusu alın",
  "meta.description":
    "Dünyanın her yerinde Türkçe konuşan güzellik uzmanlarını bulun. Salonlardan ve bağımsız uzmanlardan saç, tırnak, makyaj, cilt bakımı ve spa randevusu alın.",
  "login.code.sendButton": "Bana giri\u015f kodu g\u00f6nder",
  "login.code.sentTo": "{email} adresine 6 haneli bir kod g\u00f6nderdik.",
  "login.code.label": "6 haneli kod",
  "login.code.submit": "Giri\u015f yap",
  "login.resetExpired": "\u015eifre s\u0131f\u0131rlama ba\u011flant\u0131lar\u0131 art\u0131k kullan\u0131lm\u0131yor. A\u015fa\u011f\u0131ya e-postan\u0131z\u0131 yaz\u0131n ve size g\u00f6nderece\u011fimiz kodla giri\u015f yap\u0131n.",
  "login.code.resend": "Yeni kod g\u00f6nder",
  "login.code.resendWait": "{seconds} sn sonra yeni bir kod isteyebilirsiniz.",
  "login.code.changeEmail": "Ba\u015fka bir e-posta kullan",
  "login.code.help": "Kodlar k\u0131sa s\u00fcre sonra ge\u00e7ersiz olur. Gelmediyse spam klas\u00f6r\u00fcn\u00fcz\u00fc kontrol edin.",
  "login.code.invalid": "Kod e\u015fle\u015fmedi veya s\u00fcresi doldu. L\u00fctfen tekrar deneyin.",
  "login.code.sendFailed": "Kod g\u00f6nderilemedi. L\u00fctfen e-posta adresini kontrol edip tekrar deneyin.",
  "login.code.noAccount": "Bu e-posta adresiyle bir hesap bulunamad\u0131. Hesap olu\u015fturmak i\u00e7in Kay\u0131t ol\u2019u kullan\u0131n.",
  "login.code.wrongOrExpired": "Kod eşleşmedi veya süresi doldu. En son gelen e-postayı kontrol edin ya da yeni bir kod isteyin.",

  "load.slow.title": "Bu her zamankinden uzun sürüyor",
  "load.slow.body": "Sayfanızı henüz yükleyemedik. Bağlantınızı kontrol edip tekrar deneyin.",

  "nav.mainAria": "Ana menü",
  "nav.help": "Yardım",
  "nav.whyUs": "Neden Turkan Abla",
  "nav.businessSignIn": "İşletme girişi",
  "nav.teamSignIn": "Çalışan girişi",
  "footer.navAria": "Alt menü",
  "footer.helpContact": "Yardım ve İletişim",
  "footer.contact": "Bize Ulaşın",
  "footer.gettingPaid": "Ödeme Alma",

  "auth.haveBusiness": "İşletmeniz mi var?",
  "auth.lookingToBook": "Randevu almak mı istiyorsunuz?",
  "nav.customerSignIn": "Müşteri girişi",
  "country.choose": "Ülkenizi seçin",
  "country.search": "Ülke arayın",
  "country.noMatch": "Bu aramayla eşleşen ülke yok.",
  "country.callingCode": "Ülke kodu",
};

export const commonMessages: Messages<typeof en> = { en, tr };
