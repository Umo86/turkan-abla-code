/**
 * The BUSINESS dashboard: the shell (sidebar, nav groups, header bar), the
 * Overview tab, and every banner that sits above the tab content.
 *
 * Covers src/app/dashboard/page.tsx, DashboardOverview, BusinessSetupGate,
 * BusinessSetupBanner, ProfileCompletionBanner, EmailVerificationBanner,
 * UpgradeBanner, UpgradePrompt, BoostConfirmer and InstallPrompt.
 *
 * Two data-backed label maps live here rather than in the modules that produce
 * the ids, so the stored values stay byte-identical English:
 *   - SETUP_STEP_* : the five Get-started step ids from ../../businessSetup.ts
 *   - PERSONAL_FIELD_LABEL_KEYS : the missing-field ids from ../../profileCompletion.ts
 * Booking STATUS labels are NOT duplicated here - merge bookingMessages and use
 * its `status.*` keys.
 *
 * Read the Turkish style rules in ../t.ts before adding a value. The one that
 * bites hardest in this namespace is the business name: it is a placeholder in
 * three sentences, so the case suffix always sits on the fixed word
 * ("{business} isletmesinde"), and each of those sentences has a separate
 * no-name variant because "isletmeniz isletmesinde" would be nonsense.
 */

import type { Messages, TrOf } from "../t.ts";
import type { BusinessSetupStepId } from "../../businessSetup.ts";
import type { PersonalFieldId } from "../../profileCompletion.ts";

const en = {
  // =========================================================================
  // Shell - sidebar, nav groups, tab labels, header bar
  // (src/app/dashboard/page.tsx)
  // =========================================================================
  "shell.portal": "Business dashboard",
  "meta.dashboardTitle": "Dashboard | Turkan Abla",
  "shell.loading": "Loading your dashboard…",
  "shell.logoAlt": "Business logo",
  "shell.logoGuide": "Use a clear square logo, ideally 512 × 512 pixels. Leave space around the edges and avoid small text. Customers will see it on your profile and purchase receipts.",
  "shell.changeLogo": "Change",
  "shell.logoFailed": "Your logo could not be saved. Try a smaller PNG, JPEG or WebP image.",
  "shell.defaultBusinessName": "Your business",
  "shell.viewPublicProfile": "View public profile",

  // ---- sidebar group headings: shell.nav.group.* (r29, end of this block)

  // ---- tab labels. The tab IDS stay English - they are state, URL query
  // values and comparison keys. Only these labels are translated, and the page
  // heading is derived from the same values.
  "shell.tab.overview": "Overview",
  "shell.tab.calendar": "Calendar",
  "shell.tab.growth": "Growth",
  "shell.tab.business-services": "Partner Offers",
  "shell.tab.services": "Services",
  "shell.tab.products": "Online Shop",
  "shell.tab.discounts": "Discount Codes",
  "shell.tab.offers": "Special Offers",
  "shell.tab.clients": "Clients",
  "shell.tab.staff": "Team",
  "shell.tab.timeoff": "Time Off",
  "shell.tab.orders": "Orders",
  "shell.tab.vouchers": "Redeem Codes",
  "shell.tab.profile": "Profile and Hours",
  "shell.tab.payouts": "Payouts",
  "shell.tab.jobs": "Customer Jobs",
  "shell.tab.settings": "Plan and Settings",
  "shell.tab.reviews": "Reviews",

  // =========================================================================
  // Overview tab  (src/components/DashboardOverview.tsx)
  // =========================================================================
  // Rendered by splitting on {business} so the name can stay bold. The token is
  // never given a Turkish case suffix - "isletmesinde" carries it instead.
  "overview.subtitle": "Today’s activity at {business}.",
  "overview.subtitleGeneric": "Today’s activity at your business.",

  // ---- headline stats
  "overview.stat.todaysBookings": "Today’s bookings",
  "overview.stat.revenueMonth": "Revenue (this month)",
  "overview.stat.onlineShop": "Online shop",

  // ---- range filters
  "overview.filter.last7": "Last 7 days",
  "overview.filter.last30": "Last 30 days",
  "overview.filter.7days": "7 Days",
  "overview.filter.30days": "30 Days",

  // ---- sales chart
  "overview.sales.title": "Recent sales",
  "overview.series.onlineShop": "Online shop",
  "overview.series.appointments": "Appointments",

  // ---- top performers
  "overview.performers.title": "Top performers",
  "overview.performers.services": "Top services",
  "overview.performers.teamMember": "Top team member",
  "overview.performers.products": "Top retail products",
  "overview.performers.bookingsCompleted": "Bookings completed",
  "overview.performers.empty": "No completed bookings in this period yet.",
  "overview.performers.emptyProducts": "No product orders in this period yet.",
  "overview.performers.bookingCount": { one: "1 booking", other: "{count} bookings" },
  "overview.performers.unitCount": { one: "1 unit sold", other: "{count} units sold" },
  /** Shown when a team member has no job title saved. */
  "overview.performers.roleFallback": "Team member",

  // ---- today / upcoming panels
  "overview.today.title": "Today’s appointments",
  "overview.today.empty": "No appointments booked for today.",
  "overview.today.viewDetails": "View details →",
  "overview.duration": "{minutes} min",
  "overview.upcoming.title": "Upcoming appointments",
  "overview.next.title": "Next appointment",
  "overview.sales.empty": "No sales yet",
  "overview.setup.row": "Finish setting up your page",
  "overview.upcoming.empty": "No upcoming appointments in this period.",
  "overview.upcoming.viewAll": "View all bookings",

  // ---- manual reminder. Was a native alert(), which showed English browser
  // chrome over a Turkish page; it is an inline notice now.
  "overview.reminder.send": "Send reminder",
  "overview.reminder.sent": "Reminder sent.",
  "overview.reminder.failed": "We couldn’t send the reminder. Please try again.",
  "overview.reminder.signIn": "Please sign in again to send reminders.",

  // ---- appointment detail modal
  "overview.modal.title": "Appointment details",
  "overview.modal.time": "Time",
  "overview.modal.status": "Status",
  "overview.modal.staff": "Team member",
  "overview.modal.service": "Service",
  "overview.modal.contact": "Contact",
  "overview.modal.manage": "Manage in calendar",

  // =========================================================================
  // Get started - the mandatory gate AND the dashboard checklist
  // (BusinessSetupGate, BusinessSetupBanner, ../../businessSetup.ts)
  // =========================================================================
  "setup.title": "Get started",
  "setup.progress": "{done} of {total} complete",
  "setup.checklist.subtitle": "Complete these steps and customers can find and book you straight away.",
  "setup.gate.intro":
    "Finish three short steps and your dashboard opens. Your business goes live and starts taking bookings once it passes our checks.",
  "setup.gate.back": "Back to Get started",
  "setup.gate.footer": "If you need help, email us at any time. Your progress is saved automatically.",
  "setup.workAlone": "I work alone",
  "setup.skipped": "Skipped",

  // ---- step copy, keyed by the step id (never translated)
  "setup.step.profile.label": "Fill out your business profile",
  "setup.step.profile.detail":
    "Add a short description and a logo or cover photo — it’s the first thing customers see.",
  "setup.step.hours.label": "Confirm your opening hours",
  "setup.step.hours.detail": "Customers can only book inside your opening hours. Check them in your profile.",
  "setup.step.staff.label": "Add your team",
  "setup.step.staff.detail": "Invite the people who take appointments, so you can assign them to services.",
  /** The gate offers "I work alone" beside the step, so it says so here too. */
  "setup.step.staff.detailGate": "Invite the people who take appointments — or tell us you work alone.",
  "setup.step.services.label": "Add your services",
  "setup.step.services.detail":
    "Customers can’t book you until at least one service has a price and a duration.",
  "setup.step.discounts.label": "Create a discount code",
  "setup.step.discounts.detail":
    "A welcome offer can help win your first bookings. You choose which services and team members it applies to.",
  "setup.step.giftcards.label": "Sell gift cards",
  "setup.step.giftcards.detail":
    "Customers can buy gift cards as a present, and you are paid before the appointment takes place.",

  // ---- step call-to-action buttons
  "setup.cta.profile": "Complete profile",
  "setup.cta.hours": "Check hours",
  "setup.cta.staff": "Add team members",
  "setup.cta.services": "Add services",
  "setup.cta.discounts": "Create a code",
  "setup.cta.giftcards": "Set up gift cards",

  // =========================================================================
  // Personal details banner  (ProfileCompletionBanner, ../../profileCompletion.ts)
  // =========================================================================
  "profile.banner.remaining": {
    one: "Complete your personal details — 1 item remaining",
    other: "Complete your personal details — {count} items remaining",
  },
  "profile.banner.stillNeeded": "Still needed: {fields}",
  "profile.banner.completeNow": "Complete now",
  "profile.field.fullName": "Full name",
  "profile.field.sex": "Sex",
  "profile.field.dob": "Date of birth",
  "profile.field.location": "Location",
  "profile.field.country": "Country",
  "profile.field.postcode": "Postcode",
  "profile.field.address": "Address",

  // =========================================================================
  // Email verification banner  (EmailVerificationBanner)
  // =========================================================================
  "email.restricted":
    "Your email verification window has expired. Some actions, such as taking bookings, are restricted until you verify your email address.",
  "email.countdown": "Please verify your email address within {time} to keep full access to your account.",
  "email.resend": "Resend verification email",
  "email.resendIn": "Resend in {seconds}s",
  "email.resendRateLimited": "Please wait a moment before trying again.",
  "email.resendFailed": "We couldn’t resend the verification email. Please try again shortly.",
  "email.code.label": "Verification code",
  "email.code.placeholder": "Enter code",
  "email.code.submit": "Verify",
  "email.code.verifying": "Verifying…",
  "email.code.invalid": "That code is invalid or has expired. Request a new one and try again.",
  "email.code.success": "Email verified. Thank you.",
  /** Countdown units. Kept short - they sit inside a one-line banner. */
  "email.remaining.dh": "{days}d {hours}h",
  "email.remaining.hm": "{hours}h {minutes}m",

  // =========================================================================
  // Bronze (free) plan upgrade banner  (UpgradeBanner)
  // =========================================================================
  // Plan names are the {freePlan}/{smallPlan}/{bigPlan} tokens (or a {plan}
  // var) from PLAN_NAMES in plans.ts, translated per locale.
  "upgrade.allUsed": "You’ve used all your free bookings this month",
  "upgrade.someLeft": {
    one: "Only 1 free booking left this month",
    other: "Only {count} free bookings left this month",
  },
  "upgrade.onFree": "You’re on the free {freePlan} plan",
  "upgrade.usage.blocked":
    "{used} of {limit} bookings used this month — customers can’t book you again until next month.",
  "upgrade.usage.withStaff":
    "{used} of {limit} bookings used this month · {staffUsed} of {staffLimit} team members",
  // The rates arrive as bare numbers so each language can place its own percent
  // sign: English writes "10%", Turkish writes "%10" (house convention - see
  // the "%{percent}" keys in booking.ts, catalogue.ts and home.ts).
  "upgrade.pitch": "{plan} is {price} a month: unlimited bookings, your own online shop and SMS reminders (coming soon). Your first paid plan is free for {months} months. Still no commission.",
  "upgrade.seePlans": "See plans",
  // Online shop on Bronze  (ShopLockedCard). The shop is on the plans whose
  // `store` flag is true in plans.ts - Silver and Gold - and never on Bronze.
  "shopLocked.title": "The online shop comes with {plans}",
  "shopLocked.body":
    "Sell products and gift cards from your profile page, with stock tracking and card payment. Your {plan} plan does not include the shop, so you cannot add or sell products on it.",
  "shopLocked.kept": {
    one: "Your 1 saved product is kept but hidden from customers. It goes back on sale as soon as you upgrade.",
    other: "Your {count} saved products are kept but hidden from customers. They go back on sale as soon as you upgrade.",
  },
  "shopLocked.price": "{plan} is {price} a month, billed in GBP.",
  "shopLocked.and": "{first} and {second}",
  "shopUnavailable.title": "The online shop needs card payments",
  "shopUnavailable.body": "Your customers pay you at your business. The online shop needs card payments, and Stripe does not yet offer accounts to businesses in your country.",

  // =========================================================================
  // Billing notice  (UpgradePrompt)
  // =========================================================================
  "upgradePrompt.defaultCta": "Go to billing",

  // =========================================================================
  // Stripe return confirmations  (BoostConfirmer)
  // =========================================================================
  "boost.placementActive": "Your business now shows higher in search results.",
  "boost.featured": "Your offer is now featured at the top of the offers page.",

  // =========================================================================
  // Add-to-home-screen prompt  (InstallPrompt)
  // =========================================================================
  "install.title": "Install Turkan Abla",
  "install.body": "Add it to your home screen to open it faster.",
  "install.cta": "Install",
  "install.ios.title": "Add Turkan Abla to your home screen",
  "install.ios.step1": "Tap the Share button in Safari",
  "install.ios.step2": "Choose “Add to Home Screen”",

  // ---- shared banner controls
  "banner.notNow": "Not now",
  "banner.dismiss": "Dismiss",
  "upgrade.upgradeTo": "Upgrade to {plan}",

  // ---- r29 menus: sidebar groups, phone "More" sheet, locked items
  "shell.nav.aria": "Dashboard menu",
  "shell.nav.group.bookings": "Bookings",
  "shell.nav.group.business": "Your Business",
  "shell.nav.group.grow": "Grow",
  "shell.nav.group.sell": "Sales",
  "shell.nav.group.money": "Money and Account",
  "shell.nav.more": "More",
  "shell.nav.moreTitle": "All sections",
  "shell.nav.locked": "Upgrade needed",

  // =========================================================================
  // Reviews tab (r57): the owner reads reviews and replies to them
  // =========================================================================
  "bizReviews.intro": "Customers review you after a completed appointment. Your reply is shown under the review on your public page.",
  "bizReviews.loading": "Loading reviews…",
  "bizReviews.loadFailed": "We could not load your reviews.",
  "bizReviews.retry": "Try again",
  "bizReviews.empty": "No reviews yet. Reviews appear here after customers complete an appointment.",
  "bizReviews.summary": { one: "{count} review, average {average}", other: "{count} reviews, average {average}" },
  "bizReviews.stars": { one: "{count} star out of 5", other: "{count} stars out of 5" },
  "bizReviews.noComment": "The customer left a rating without a comment.",
  "bizReviews.anonymous": "Customer",
  "bizReviews.repliesUnavailable": "Replying to reviews will be available soon.",
  "bizReviews.yourReply": "Your reply",
  "bizReviews.repliedOn": "Replied on {date}",
  "bizReviews.reply": "Reply",
  "bizReviews.edit": "Edit reply",
  "bizReviews.delete": "Delete reply",
  "bizReviews.replyLabel": "Your reply to {name}",
  "bizReviews.placeholder": "Thank the customer and answer any points they raised.",
  "bizReviews.publicNote": "Everyone can see your reply on your public page.",
  "bizReviews.counter": "{count} of {max} characters",
  "bizReviews.save": "Post reply",
  "bizReviews.saveEdit": "Save changes",
  "bizReviews.saving": "Saving…",
  "bizReviews.cancel": "Cancel",
  "bizReviews.saved": "Your reply has been posted.",
  "bizReviews.deleted": "Your reply has been deleted.",
  "bizReviews.empty.reply": "Please write your reply first.",
  "bizReviews.tooLong": "Your reply can be up to {max} characters.",
  "bizReviews.unsafe": "Replies cannot contain web code such as <script> tags.",
  "bizReviews.confirmDeleteTitle": "Delete this reply?",
  "bizReviews.confirmDeleteBody": "The reply will be removed from your public page. The review stays.",
  "bizReviews.confirmDelete": "Delete reply",
} as const;

const tr: TrOf<typeof en> = {
  // =========================================================================
  // Kabuk - kenar çubuğu, gruplar, sekmeler, üst bar
  // =========================================================================
  "shell.portal": "İşletme Paneli",
  "meta.dashboardTitle": "Panel | Turkan Abla",
  "shell.loading": "Paneliniz yükleniyor…",
  "shell.logoAlt": "İşletme logosu",
  "shell.logoGuide": "Net, kare bir logo kullanın. Önerilen boyut 512 × 512 pikseldir. Kenarlarda boşluk bırakın ve küçük yazılardan kaçının. Müşteriler logonuzu profilinizde ve alışveriş makbuzlarında görür.",
  "shell.changeLogo": "Değiştir",
  "shell.logoFailed": "Logonuz kaydedilemedi. Daha küçük bir PNG, JPEG veya WebP görsel deneyin.",
  "shell.defaultBusinessName": "İşletmeniz",
  "shell.viewPublicProfile": "Herkese açık profili gör",

  "shell.tab.overview": "Genel Bakış",
  "shell.tab.calendar": "Takvim",
  "shell.tab.growth": "Büyüme",
  "shell.tab.business-services": "İş Ortağı Fırsatları",
  "shell.tab.services": "Hizmetler",
  "shell.tab.products": "Çevrimiçi Mağaza",
  "shell.tab.discounts": "İndirim Kodları",
  "shell.tab.offers": "Özel Fırsatlar",
  "shell.tab.clients": "Müşteriler",
  "shell.tab.staff": "Çalışanlar",
  "shell.tab.timeoff": "İzinler",
  "shell.tab.orders": "Siparişler",
  "shell.tab.vouchers": "Kod Kullanımı",
  "shell.tab.profile": "Profil ve Çalışma Saatleri",
  "shell.tab.payouts": "Kazançlar",
  "shell.tab.jobs": "Müşteri Talepleri",
  "shell.tab.settings": "Plan ve Ayarlar",
  "shell.tab.reviews": "Değerlendirmeler",

  // =========================================================================
  // Genel Bakış sekmesi
  // =========================================================================
  "overview.subtitle": "{business} işletmesinde bugünün özeti.",
  "overview.subtitleGeneric": "İşletmenizde bugünün özeti.",

  "overview.stat.todaysBookings": "Bugünkü randevular",
  "overview.stat.revenueMonth": "Gelir (bu ay)",
  "overview.stat.onlineShop": "Çevrimiçi mağaza",

  "overview.filter.last7": "Son 7 gün",
  "overview.filter.last30": "Son 30 gün",
  "overview.filter.7days": "7 gün",
  "overview.filter.30days": "30 gün",

  "overview.sales.title": "Son satışlar",
  "overview.series.onlineShop": "Çevrimiçi mağaza",
  "overview.series.appointments": "Randevular",

  "overview.performers.title": "Öne çıkanlar",
  "overview.performers.services": "Öne çıkan hizmetler",
  "overview.performers.teamMember": "Öne çıkan çalışan",
  "overview.performers.products": "En çok satan ürünler",
  "overview.performers.bookingsCompleted": "Tamamlanan randevu",
  "overview.performers.empty": "Bu dönemde henüz tamamlanmış randevu yok.",
  "overview.performers.emptyProducts": "Bu dönemde henüz ürün siparişi yok.",
  "overview.performers.bookingCount": { one: "1 randevu", other: "{count} randevu" },
  "overview.performers.unitCount": { one: "1 adet satıldı", other: "{count} adet satıldı" },
  "overview.performers.roleFallback": "Çalışan",

  "overview.today.title": "Bugünkü randevular",
  "overview.today.empty": "Bugün için randevu yok.",
  "overview.today.viewDetails": "Ayrıntılar →",
  "overview.duration": "{minutes} dk",
  "overview.upcoming.title": "Yaklaşan randevular",
  "overview.next.title": "Sıradaki randevu",
  "overview.sales.empty": "Henüz satış yok",
  "overview.setup.row": "Sayfanızın kurulumunu tamamlayın",
  "overview.upcoming.empty": "Bu dönemde yaklaşan randevu yok.",
  "overview.upcoming.viewAll": "Tüm randevuları gör",

  "overview.reminder.send": "Hatırlatma gönder",
  "overview.reminder.sent": "Hatırlatma gönderildi.",
  "overview.reminder.failed": "Hatırlatma gönderilemedi. Lütfen tekrar deneyin.",
  "overview.reminder.signIn": "Hatırlatma göndermek için lütfen tekrar giriş yapın.",

  "overview.modal.title": "Randevu ayrıntıları",
  "overview.modal.time": "Saat",
  "overview.modal.status": "Durum",
  "overview.modal.staff": "Çalışan",
  "overview.modal.service": "Hizmet",
  "overview.modal.contact": "İletişim",
  "overview.modal.manage": "Takvimde yönet",

  // =========================================================================
  // Başlangıç adımları
  // =========================================================================
  "setup.title": "Hemen başlayın",
  "setup.progress": "{total} adımın {done} tanesi tamamlandı",
  "setup.checklist.subtitle":
    "Bu adımları tamamladığınızda müşteriler sizi bulup hemen randevu alabilir.",
  "setup.gate.intro":
    "Üç kısa adımı tamamlayın, paneliniz açılsın. İşletmeniz kontrollerimizden geçince yayına girer ve randevu kabul etmeye başlar.",
  "setup.gate.back": "Başlangıç adımlarına dön",
  "setup.gate.footer":
    "Yardıma ihtiyacınız olursa dilediğiniz zaman bize e-posta gönderin. İlerlemeniz otomatik olarak kaydedilir.",
  "setup.workAlone": "Tek başıma çalışıyorum",
  "setup.skipped": "Atlandı",

  "setup.step.profile.label": "İşletme profilinizi doldurun",
  "setup.step.profile.detail":
    "Kısa bir tanıtım yazısı ve bir logo ya da kapak fotoğrafı ekleyin — müşterilerin ilk gördüğü şey budur.",
  "setup.step.hours.label": "Çalışma saatlerinizi onaylayın",
  "setup.step.hours.detail": "Müşteriler yalnızca çalışma saatleriniz içinde randevu alabilir. Saatleri profilinizden kontrol edin.",
  "setup.step.staff.label": "Ekibinizi ekleyin",
  // "randevu alan kişi" is the CUSTOMER in Turkish - exactly backwards for a
  // staff list. The people meant here are the ones who accept appointments.
  "setup.step.staff.detail":
    "Randevu kabul eden kişileri davet edin, böylece onları hizmetlere atayabilirsiniz.",
  "setup.step.staff.detailGate":
    "Randevu kabul eden kişileri davet edin — ya da tek başınıza çalıştığınızı bize bildirin.",
  "setup.step.services.label": "Hizmetlerinizi ekleyin",
  "setup.step.services.detail":
    "En az bir hizmetin fiyatı ve süresi girilmeden müşteriler sizden randevu alamaz.",
  "setup.step.discounts.label": "İndirim kodu oluşturun",
  "setup.step.discounts.detail":
    "Hoş geldin indirimi, ilk müşterilerinizi kazanmanıza yardımcı olur. Hangi hizmetler ve çalışanlar için geçerli olacağını siz seçersiniz.",
  // Not "Hediye kartı satın" - that reads as the first half of "satın al" (buy)
  // and a Turkish owner stumbles on it every time.
  "setup.step.giftcards.label": "Hediye kartı satmaya başlayın",
  "setup.step.giftcards.detail":
    "Müşteriler yakınlarına hediye kartı alabilir; ödemeyi randevu gerçekleşmeden önce alırsınız.",

  "setup.cta.profile": "Profili tamamla",
  "setup.cta.hours": "Saatleri kontrol et",
  "setup.cta.staff": "Çalışan ekle",
  "setup.cta.services": "Hizmet ekle",
  "setup.cta.discounts": "Kod oluştur",
  "setup.cta.giftcards": "Hediye kartlarını ayarla",

  // =========================================================================
  // Kişisel bilgiler bildirimi
  // =========================================================================
  "profile.banner.remaining": {
    one: "Kişisel bilgilerinizi tamamlayın — 1 alan eksik",
    other: "Kişisel bilgilerinizi tamamlayın — {count} alan eksik",
  },
  "profile.banner.stillNeeded": "Eksik olanlar: {fields}",
  "profile.banner.completeNow": "Şimdi tamamla",
  "profile.field.fullName": "Ad soyad",
  "profile.field.sex": "Cinsiyet",
  "profile.field.dob": "Doğum tarihi",
  "profile.field.location": "Konum",
  "profile.field.country": "Ülke",
  "profile.field.postcode": "Posta kodu",
  "profile.field.address": "Adres",

  // =========================================================================
  // E-posta doğrulama bildirimi
  // =========================================================================
  "email.restricted":
    "E-posta doğrulama süreniz doldu. E-posta adresinizi doğrulayana kadar randevu kabul etme gibi bazı işlemler kısıtlanır.",
  "email.countdown":
    "Hesabınızı tam olarak kullanmaya devam etmek için lütfen {time} içinde e-posta adresinizi doğrulayın.",
  "email.resend": "E-postayı yeniden gönder",
  "email.resendIn": "Yeniden gönder ({seconds} sn)",
  "email.resendRateLimited": "Lütfen tekrar denemeden önce biraz bekleyin.",
  "email.resendFailed": "Doğrulama e-postası yeniden gönderilemedi. Lütfen biraz sonra tekrar deneyin.",
  "email.code.label": "Doğrulama kodu",
  "email.code.placeholder": "Kodu girin",
  "email.code.submit": "Doğrula",
  "email.code.verifying": "Doğrulanıyor…",
  "email.code.invalid": "Kod geçersiz veya süresi dolmuş. Yeni bir kod isteyip tekrar deneyin.",
  "email.code.success": "E-posta doğrulandı. Teşekkürler.",
  "email.remaining.dh": "{days} gün {hours} sa",
  "email.remaining.hm": "{hours} sa {minutes} dk",

  // =========================================================================
  // Bronz (ücretsiz) plan yükseltme bildirimi
  // =========================================================================
  "upgrade.allUsed": "Bu ayki ücretsiz randevu hakkınızın tamamını kullandınız",
  "upgrade.someLeft": {
    one: "Bu ay yalnızca 1 ücretsiz randevu hakkınız kaldı",
    other: "Bu ay yalnızca {count} ücretsiz randevu hakkınız kaldı",
  },
  "upgrade.onFree": "Ücretsiz {freePlan} planındasınız",
  "upgrade.usage.blocked":
    "Bu ay {limit} randevunun {used} tanesi kullanıldı — gelecek aya kadar müşteriler sizden randevu alamaz.",
  "upgrade.usage.withStaff":
    "Bu ay {limit} randevunun {used} tanesi kullanıldı · çalışan: {staffUsed}/{staffLimit}",
  "upgrade.pitch": "{plan} planı ayda {price}: sınırsız randevu, kendi çevrimiçi mağazanız ve SMS hatırlatmaları (yakında). İlk ücretli planınız {months} ay ücretsizdir. Bu planda da komisyon alınmaz.",
  "upgrade.seePlans": "Planları gör",
  // Online shop on Bronze  (ShopLockedCard). The shop is on the plans whose
  // `store` flag is true in plans.ts - Silver and Gold - and never on Bronze.
  "shopLocked.title": "Çevrimiçi mağaza {plans} planlarına dahildir",
  "shopLocked.body":
    "Profil sayfanızdan ürün ve hediye kartı satışı yapın; stok takibi ve kartla ödeme dahildir. {plan} planınızda mağaza bulunmaz; bu planda ürün ekleyemez ve satamazsınız.",
  "shopLocked.kept": {
    one: "Kayıtlı 1 ürününüz duruyor, ancak müşterilerden gizleniyor. Planınızı yükselttiğiniz anda yeniden satışa çıkar.",
    other: "Kayıtlı {count} ürününüz duruyor, ancak müşterilerden gizleniyor. Planınızı yükselttiğiniz anda yeniden satışa çıkar.",
  },
  "shopLocked.price": "{plan} planı ayda {price}; sterlin (GBP) olarak faturalandırılır.",
  "shopLocked.and": "{first} ve {second}",
  "shopUnavailable.title": "Çevrimiçi mağaza kartla ödeme gerektirir",
  "shopUnavailable.body": "Müşterileriniz ödemeyi işletmenizde yapar. Çevrimiçi mağaza kartla ödeme gerektirir ve Stripe, ülkenizdeki işletmelere henüz hesap açmıyor.",

  // =========================================================================
  // Faturalandırma bildirimi
  // =========================================================================
  "upgradePrompt.defaultCta": "Faturalandırmaya git",

  // =========================================================================
  // Stripe dönüş onayları
  // =========================================================================
  "boost.placementActive": "İşletmeniz artık arama sonuçlarında daha üstte görünüyor.",
  "boost.featured": "Fırsatınız artık fırsatlar sayfasının en üstünde öne çıkarılıyor.",

  // =========================================================================
  // Ana ekrana ekleme
  // =========================================================================
  "install.title": "Turkan Abla’yı yükleyin",
  "install.body": "Daha hızlı açmak için ana ekranınıza ekleyin.",
  "install.cta": "Yükle",
  "install.ios.title": "Turkan Abla’yı ana ekranınıza ekleyin",
  "install.ios.step1": "Safari’de Paylaş düğmesine dokunun",
  "install.ios.step2": "“Ana Ekrana Ekle” seçeneğine dokunun",

  "banner.notNow": "Şimdi değil",
  "banner.dismiss": "Kapat",
  "upgrade.upgradeTo": "{plan} planına yükselt",

  // ---- r29 menüler
  "shell.nav.aria": "Panel menüsü",
  "shell.nav.group.bookings": "Randevular",
  "shell.nav.group.business": "İşletmeniz",
  "shell.nav.group.grow": "Büyüme",
  "shell.nav.group.sell": "Satışlar",
  "shell.nav.group.money": "Ödemeler ve Hesap",
  "shell.nav.more": "Daha fazla",
  "shell.nav.moreTitle": "Tüm bölümler",
  "shell.nav.locked": "Plan yükseltmesi gerekir",

  // =========================================================================
  // Değerlendirmeler sekmesi (r57)
  // =========================================================================
  "bizReviews.intro": "Müşteriler, tamamlanan bir randevudan sonra sizi değerlendirir. Yanıtınız, herkese açık sayfanızda değerlendirmenin altında görünür.",
  "bizReviews.loading": "Değerlendirmeler yükleniyor…",
  "bizReviews.loadFailed": "Değerlendirmelerinizi yükleyemedik.",
  "bizReviews.retry": "Tekrar deneyin",
  "bizReviews.empty": "Henüz değerlendirme yok. Müşteriler randevularını tamamladıktan sonra değerlendirmeler burada görünür.",
  "bizReviews.summary": { one: "{count} değerlendirme, ortalama {average}", other: "{count} değerlendirme, ortalama {average}" },
  "bizReviews.stars": { one: "5 üzerinden {count} yıldız", other: "5 üzerinden {count} yıldız" },
  "bizReviews.noComment": "Müşteri yorum yazmadan puan verdi.",
  "bizReviews.anonymous": "Müşteri",
  "bizReviews.repliesUnavailable": "Değerlendirmelere yanıt verme yakında kullanıma açılacak.",
  "bizReviews.yourReply": "Yanıtınız",
  "bizReviews.repliedOn": "Yanıt tarihi: {date}",
  "bizReviews.reply": "Yanıtla",
  "bizReviews.edit": "Yanıtı düzenle",
  "bizReviews.delete": "Yanıtı sil",
  "bizReviews.replyLabel": "Yanıtınız ({name})",
  "bizReviews.placeholder": "Müşteriye teşekkür edin ve belirttiği konulara yanıt verin.",
  "bizReviews.publicNote": "Yanıtınızı herkese açık sayfanızda herkes görebilir.",
  "bizReviews.counter": "{count} / {max} karakter",
  "bizReviews.save": "Yanıtı yayınla",
  "bizReviews.saveEdit": "Değişiklikleri kaydet",
  "bizReviews.saving": "Kaydediliyor…",
  "bizReviews.cancel": "Vazgeç",
  "bizReviews.saved": "Yanıtınız yayınlandı.",
  "bizReviews.deleted": "Yanıtınız silindi.",
  "bizReviews.empty.reply": "Lütfen önce yanıtınızı yazın.",
  "bizReviews.tooLong": "Yanıtınız en fazla {max} karakter olabilir.",
  "bizReviews.unsafe": "Yanıtlar <script> etiketi gibi web kodu içeremez.",
  "bizReviews.confirmDeleteTitle": "Bu yanıt silinsin mi?",
  "bizReviews.confirmDeleteBody": "Yanıt herkese açık sayfanızdan kaldırılır. Değerlendirme kalır.",
  "bizReviews.confirmDelete": "Yanıtı sil",
};

export const dashboardMessages: Messages<typeof en> = { en, tr };

/** Every dashboard key, as a literal union - used by the label maps below. */
type DashboardKey = keyof typeof en;

/**
 * Get-started step copy, keyed by the step id that businessSetup.ts produces.
 * The ids are data (they are persisted in businesses.settings.dismissedSetupSteps)
 * and are never translated.
 */
export const SETUP_STEP_LABEL_KEYS = {
  profile: "setup.step.profile.label",
  hours: "setup.step.hours.label",
  staff: "setup.step.staff.label",
  services: "setup.step.services.label",
  discounts: "setup.step.discounts.label",
  giftcards: "setup.step.giftcards.label",
} as const satisfies Record<BusinessSetupStepId, DashboardKey>;

export const SETUP_STEP_DETAIL_KEYS = {
  profile: "setup.step.profile.detail",
  hours: "setup.step.hours.detail",
  staff: "setup.step.staff.detail",
  services: "setup.step.services.detail",
  discounts: "setup.step.discounts.detail",
  giftcards: "setup.step.giftcards.detail",
} as const satisfies Record<BusinessSetupStepId, DashboardKey>;

export const SETUP_STEP_CTA_KEYS = {
  profile: "setup.cta.profile",
  hours: "setup.cta.hours",
  staff: "setup.cta.staff",
  services: "setup.cta.services",
  discounts: "setup.cta.discounts",
  giftcards: "setup.cta.giftcards",
} as const satisfies Record<BusinessSetupStepId, DashboardKey>;

/**
 * Display labels for the missing personal-detail ids returned by
 * getMissingPersonalFields(). That function returns IDS, not display strings,
 * precisely so this map can exist.
 */
export const PERSONAL_FIELD_LABEL_KEYS = {
  fullName: "profile.field.fullName",
  sex: "profile.field.sex",
  dob: "profile.field.dob",
  location: "profile.field.location",
  country: "profile.field.country",
  postcode: "profile.field.postcode",
  address: "profile.field.address",
} as const satisfies Record<PersonalFieldId, DashboardKey>;
