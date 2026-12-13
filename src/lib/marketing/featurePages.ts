// Content configs for /business/features/[slug]. One object per page - the
// FeaturePage template renders them, generateStaticParams builds them all.
// Keep copy grounded in what the product actually does today; frame roadmap
// items ("coming soon") honestly.
//
// English and Turkish are parallel records with the same slugs and the same
// shape, so the renderer only ever calls getFeaturePage(slug, locale).
//
// `category` is DATA: /business/features groups pages by comparing it, so the
// value stays byte-identical English in both records and the page renders a
// translated label from the marketing dictionary.
//
// Plan numbers are interpolated from src/lib/plans.ts. This file used to name
// four plans that do not exist (Solo, Business, Multi-location), sell SMS
// reminders as "coming soon" while /pricing sold them as included, and quote a
// 12%/6% commission split that no plan has ever charged. Since 5 Dec 2026
// there is no commission at all.

import type { Locale } from "@/lib/i18n/config";
import { PLANS, PLAN_NAMES } from "@/lib/plans";
import { FREE_STAFF_LIMIT, SMALL_STAFF_LIMIT } from "@/lib/pricingCopy";

export interface FeaturePageContent {
  slug: string;
  navLabel: string;
  title: string;
  metaDescription: string;
  heroHeadline: string;
  heroSub: string;
  screenshotLabel: string;
  featureGrid: { icon: string; title: string; body: string }[];
  faqs: { q: string; a: string }[];
  relatedFeatures: string[];
  ctaHeadline: string;
  /** Stored as data - grouped by === on /business/features. Never translated. */
  category: "Bookings & Calendar" | "Team" | "Clients & Marketing" | "Payments & Reports";
}

// No commission on any plan (owner decision, 5 Dec 2026): there is no rate
// to quote anywhere on these pages.
// Plan display names, one set per language (PLAN_NAMES in plans.ts).
const FREE_NAME = PLAN_NAMES.en.free;
const SMALL_NAME = PLAN_NAMES.en.small;
const BIG_NAME = PLAN_NAMES.en.big;
const FREE_NAME_TR = PLAN_NAMES.tr.free;
const SMALL_NAME_TR = PLAN_NAMES.tr.small;
const BIG_NAME_TR = PLAN_NAMES.tr.big;
const SMALL_OFFERS = PLANS.small.offersPerMonth ?? 0;
const SMALL_OFFER_DAYS = PLANS.small.offerMaxDays;
const BIG_OFFER_DAYS = PLANS.big.offerMaxDays;

const featurePagesEn: Record<string, FeaturePageContent> = {
  calendar: {
    slug: "calendar",
    navLabel: "Calendar",
    title: "Salon Calendar & Appointment Scheduling | Turkan Abla for Business",
    metaDescription: "A real-time booking calendar built for beauty businesses — week and month views, team schedules, manual bookings, cancellations and no-show tracking.",
    heroHeadline: "A calendar that runs your day for you",
    heroSub: "See every appointment at a glance, add walk-ins in seconds, and keep online bookings, cancellations and no-shows in one live view.",
    screenshotLabel: "Business calendar — week view with team member appointments",
    category: "Bookings & Calendar",
    featureGrid: [
      { icon: "calendar", title: "Week and month views", body: "Switch between a detailed week grid and a month overview to plan ahead." },
      { icon: "clock", title: "Real-time availability", body: "Online booking slots come straight from your working hours minus existing appointments — no double bookings." },
      { icon: "users", title: "Team schedules", body: "Each team member has their own hours and service assignments, reflected instantly in what customers can book." },
      { icon: "calendarCheck", title: "Manual bookings", body: "Add phone and walk-in appointments yourself so the calendar is always the single source of truth." },
      { icon: "shield", title: "Status tracking", body: "Mark appointments as booked, confirmed, completed, cancelled or no-show. Customer records update automatically." },
      { icon: "bellRing", title: "Automatic reminders", body: "Customers get confirmation and reminder emails without you lifting a finger." },
    ],
    faqs: [
      { q: "Can customers book online themselves?", a: "Yes. Your public profile, shareable booking link, QR code and embeddable booking widget all feed real-time slots straight into your calendar." },
      { q: "What happens when someone cancels?", a: "The slot opens up again immediately, the customer gets a notification, and your waitlist can be notified of the freed time." },
      { q: "Can I block out time off?", a: "Your working hours control availability, team members can book their own annual leave, and manual bookings can hold time for breaks or personal appointments." },
    ],
    relatedFeatures: ["staff-management", "reminders", "customer-management"],
    ctaHeadline: "Put your diary on autopilot",
  },
  "staff-management": {
    slug: "staff-management",
    navLabel: "Team Management",
    title: "Salon Team Management Software | Turkan Abla for Business",
    metaDescription: "Invite team members, assign services, set individual working hours and track performance — team management built for salons and beauty teams.",
    heroHeadline: "Your whole team, one system",
    heroSub: "Invite team members with their own logins, assign the services they perform, set their hours, and see who is driving your bookings.",
    screenshotLabel: "Team manager — team list with roles and service assignments",
    category: "Team",
    featureGrid: [
      { icon: "users", title: "Team invitations", body: "Send an invite link; your team member sets up their own login and profile." },
      { icon: "scissors", title: "Service assignments", body: "Control exactly which services each professional offers — customers book the right person automatically." },
      { icon: "clock", title: "Individual working hours", body: "Different days and hours per team member, reflected in online availability." },
      { icon: "contact", title: "Team profiles", body: "Photos, role titles and specialities shown on your public profile so customers can choose their favourite." },
      { icon: "chart", title: "Performance insight", body: "See top performers by completed bookings on your dashboard." },
      { icon: "shield", title: "Team member dashboard", body: "Team members manage their own calendar without access to your business settings." },
    ],
    faqs: [
      {
        q: "How many team members can I add?",
        a: `${FREE_NAME} and ${SMALL_NAME} both include up to ${SMALL_STAFF_LIMIT} team members, counting you. ${BIG_NAME} is unlimited. There is no per-seat charge on any plan — team members are part of the plan.`,
      },
      { q: "Can team members see my business finances?", a: "No. Team member logins get their own dashboard with their appointments. Business settings, payouts and reports stay with you." },
      { q: "Can I hide a team member from my public page?", a: "Yes, any team member can be hidden from your public profile while still taking internal bookings." },
    ],
    relatedFeatures: ["calendar", "reports", "customer-management"],
    ctaHeadline: "Bring your team on board",
  },
  "customer-management": {
    slug: "customer-management",
    navLabel: "Customer Management",
    title: "Beauty CRM & Customer Management | Turkan Abla for Business",
    metaDescription: "A lightweight beauty CRM: customer history, spend, no-show tracking, allergies and patch tests, notes, segments and marketing consent — GDPR-aware.",
    heroHeadline: "Know every customer like a regular",
    heroSub: "Booking history, lifetime spend, allergies, patch tests, notes and no-show records — everything on one customer card.",
    screenshotLabel: "Customer profile drawer — history, metrics and care notes",
    category: "Clients & Marketing",
    featureGrid: [
      { icon: "contact", title: "Full customer profiles", body: "Contact details, appointment history, favourite services and total spend, updated automatically from real bookings." },
      { icon: "shield", title: "Duty of care records", body: "Allergies, sensitivities and patch-test dates — essential for colour and aesthetics work." },
      { icon: "clipboard", title: "Private notes", body: "Treatment notes and preferences only your team can see." },
      { icon: "sparkles", title: "Smart segments", body: "New, loyal, lapsed, high-spending and birthday customers grouped automatically." },
      { icon: "message", title: "Marketing consent", body: "GDPR-aware opt-in tracking so campaigns only reach customers who said yes." },
      { icon: "trending", title: "No-show tracking", body: "Cancellation and no-show counts per customer help you protect your calendar." },
    ],
    faqs: [
      { q: "Is client data secure?", a: "Client records live in your business account and are protected by per-business security rules — other businesses can never see your clients." },
      { q: "Do customer metrics update automatically?", a: "Yes — completed, cancelled and no-show bookings update visit counts, spend and reliability automatically." },
      { q: "Can I record patch tests?", a: "Yes, patch-test dates and allergy notes are part of every customer’s care record." },
    ],
    relatedFeatures: ["marketing", "reminders", "calendar"],
    ctaHeadline: "Give every customer VIP treatment",
  },
  payments: {
    slug: "payments",
    navLabel: "Payments",
    title: "Salon Payments, Deposits & Payouts | Turkan Abla for Business",
    metaDescription: "Card payments straight to your own Stripe account, service deposits, gift cards, discount codes and loyalty redemption. No commission on any booking.",
    heroHeadline: "Get paid without the chasing",
    heroSub: "Card payments go straight to your own Stripe account. Customers pay exactly your listed price, and we take no commission on anything, ever.",
    screenshotLabel: "Payouts panel — Stripe connection and transactions",
    category: "Payments & Reports",
    featureGrid: [
      { icon: "wallet", title: "Your own Stripe account", body: "Connect your own Stripe account once; card payments for bookings, offers, vouchers and shop sales go straight to you." },
      { icon: "percent", title: "No commission. Ever.", body: "Marketplace bookings, your own link, your website widget, walk-ins and cash: we take nothing from any of them." },
      { icon: "creditCard", title: "Service deposits", body: "Set fixed or percentage deposits per service to protect against no-shows." },
      { icon: "gift", title: "Gift cards", body: `Sell digital gift cards from your online shop (${PLAN_NAMES.en.small} and ${PLAN_NAMES.en.big}) and track balances and redemptions automatically.` },
      { icon: "percent", title: "Discount codes", body: "Percentage or fixed-amount codes with usage limits and expiry dates." },
      { icon: "sparkles", title: "Loyalty redemption", body: "Customers earn points on purchases and redeem them at your checkout." },
    ],
    faqs: [
      {
        q: "How much does Turkan Abla take from my sales?",
        a: `Nothing. There is no commission on any plan (${FREE_NAME}, ${SMALL_NAME} or ${BIG_NAME}) and on any booking, wherever it comes from. Card payments go straight to your own Stripe account; Stripe’s own card fees are between you and Stripe. We earn from the plans businesses choose, never from their customers.`,
      },
      { q: "When do I receive payouts?", a: "Stripe pays your money into your bank account on your Stripe payout schedule, which depends on your country and account. You see your payouts in your own Stripe Dashboard." },
      { q: "Do cash bookings cost anything?", a: "No. You can let customers pay at your salon, by card online, or both, and none of it carries commission. Where Stripe does not yet offer accounts to businesses, customers pay at your business." },
    ],
    relatedFeatures: ["reports", "marketing", "calendar"],
    ctaHeadline: "Keep the full amount from every customer",
  },
  reminders: {
    slug: "reminders",
    navLabel: "Reminders",
    title: "Automated Appointment Reminders | Turkan Abla for Business",
    metaDescription: "Automatic booking confirmations, 24-hour reminder emails, cancellation notices and review requests — fewer no-shows without lifting a finger.",
    heroHeadline: "Fewer no-shows, zero admin",
    heroSub: "Confirmations the moment a booking lands, reminders 24 hours before, and notifications for every reschedule or cancellation — all automatic.",
    screenshotLabel: "Reminder email — appointment details and manage link",
    category: "Bookings & Calendar",
    featureGrid: [
      { icon: "bellRing", title: "Booking confirmations", body: "Every new booking triggers an instant confirmation email to the customer." },
      { icon: "clock", title: "24-hour reminders", body: "Automatic reminder emails 24 hours before the appointment, so “I forgot” stops costing you money." },
      { icon: "repeat", title: "Reschedule and cancellation notices", body: "Customers are kept in the loop whenever an appointment changes." },
      { icon: "star", title: "Review requests", body: "After a completed appointment, customers are invited to leave a verified review." },
      { icon: "message", title: "Waitlist notifications", body: "When a slot frees up, the first person on your waitlist hears about it automatically." },
      { icon: "phone", title: "SMS reminders (coming soon)", body: `Coming soon on ${SMALL_NAME} and ${BIG_NAME}. Email reminders are included on every plan, ${FREE_NAME} as well.` },
    ],
    faqs: [
      { q: "Do I need to set anything up?", a: "No — confirmations and reminders run automatically for every booking." },
      { q: "Are reminders really free?", a: `Email confirmations and reminders are included on all plans, ${FREE_NAME} included. SMS reminders are coming soon on ${SMALL_NAME} and ${BIG_NAME}.` },
      { q: "Can customers cancel from the reminder?", a: "Yes, reminder emails link to the customer’s booking where they can cancel or reschedule within your policy." },
    ],
    relatedFeatures: ["calendar", "reviews", "customer-management"],
    ctaHeadline: "Stop losing money to no-shows",
  },
  marketing: {
    slug: "marketing",
    navLabel: "Marketing Tools",
    title: "Salon Marketing Tools | Turkan Abla for Business",
    metaDescription: "Special offers, flash sales, quiet-time deals, gift cards, loyalty points, referrals, QR booking codes and shareable links — marketing built into your booking system.",
    heroHeadline: "Marketing that fills quiet days",
    heroSub: "Publish offers to the marketplace, run flash sales, discount your quiet hours and turn happy customers into repeat visits, all from your dashboard.",
    screenshotLabel: "Special offers manager — active deals and performance",
    category: "Clients & Marketing",
    featureGrid: [
      { icon: "megaphone", title: "Offers marketplace", body: "Publish service bundles, gift-card deals and session packages to shoppers browsing Turkan Abla." },
      { icon: "sparkles", title: "Flash sales", body: "Short deals with a countdown timer, for last-minute availability." },
      { icon: "clock", title: "Quiet-time deals", body: "Automatically discount your quiet hours to fill the calendar." },
      { icon: "qr", title: "QR and booking links", body: "A shareable booking link and QR code with your business name — perfect for Instagram bios and business cards." },
      { icon: "globe", title: "Embeddable widget", body: "Add a “Book now” button to your own website. Those bookings are tagged as your direct channel." },
      { icon: "gift", title: "Loyalty and referrals", body: "Points on purchases, referral codes for customers, and a refer-a-salon programme for you." },
    ],
    faqs: [
      { q: "Where do my offers appear?", a: "On your public profile and in the Turkan Abla offers marketplace where customers browse deals across all businesses." },
      {
        q: "How many offers can I run?",
        a: `Special offers start on ${SMALL_NAME}: ${SMALL_OFFERS} a month, each running up to ${SMALL_OFFER_DAYS} days. ${BIG_NAME} is unlimited, each running up to ${BIG_OFFER_DAYS} days, and your offers can be featured at the top of the deals page. ${FREE_NAME} does not include offers.`,
      },
      { q: "Do direct bookings cost anything?", a: "No. No booking carries commission, whether it comes through your own link, QR code, widget or the marketplace." },
    ],
    relatedFeatures: ["customer-management", "reviews", "payments"],
    ctaHeadline: "Turn quiet hours into revenue",
  },
  reviews: {
    slug: "reviews",
    navLabel: "Reviews",
    title: "Verified Customer Reviews | Turkan Abla for Business",
    metaDescription: "Reviews only from verified completed bookings, business replies, and automatic post-appointment review requests — build trust that wins new customers.",
    heroHeadline: "Reviews you can actually trust",
    heroSub: "Only customers with a completed booking can review you — so every star on your profile is earned, not faked.",
    screenshotLabel: "Public profile — verified reviews section",
    category: "Clients & Marketing",
    featureGrid: [
      { icon: "shield", title: "Verified bookings only", body: "No anonymous drive-by ratings — reviewers must have completed an appointment with you." },
      { icon: "star", title: "Rating aggregates", body: "Your overall rating appears on your profile and in marketplace search." },
      { icon: "bellRing", title: "Automatic requests", body: "After each completed appointment, the customer is invited to leave a review." },
      { icon: "message", title: "Your reputation, visible", body: "Reviews display on your public profile where new customers make their decision." },
      { icon: "trending", title: "Better search placement", body: "Strong ratings help you stand out in Discover and recommendations." },
      { icon: "sparkles", title: "Social proof for offers", body: "Ratings appear alongside your deals in the offers marketplace." },
    ],
    faqs: [
      { q: "Can anyone review my business?", a: "No — only customers whose booking was marked completed can leave a review." },
      { q: "Can I remove a bad review?", a: "Reviews from genuine bookings can’t be deleted by businesses, which is what makes the system trustworthy. Contact support about reviews that break our guidelines." },
    ],
    relatedFeatures: ["reminders", "marketing", "customer-management"],
    ctaHeadline: "Let your work speak for itself",
  },
  reports: {
    slug: "reports",
    navLabel: "Reports",
    title: "Salon Reports & Analytics | Turkan Abla for Business",
    metaDescription: "Revenue, bookings, top services, team performance and channel attribution. Know exactly what is working in your beauty business.",
    heroHeadline: "Know your numbers, grow your business",
    heroSub: "Live dashboards for revenue, bookings, top services, best performers and where your customers actually come from.",
    screenshotLabel: "Dashboard overview — revenue chart and top performers",
    category: "Payments & Reports",
    featureGrid: [
      { icon: "chart", title: "Revenue tracking", body: "Appointment and online-store revenue by day, week and month." },
      { icon: "calendar", title: "Booking analytics", body: "Today’s bookings, upcoming appointments and monthly volume at a glance." },
      { icon: "star", title: "Top services", body: "See which treatments drive your income." },
      { icon: "users", title: "Team performance", body: "Completed bookings per team member, so you know who your stars are." },
      { icon: "globe", title: "Channel attribution", body: "Every booking is tagged marketplace, widget or direct — see which channel grows you fastest." },
      { icon: "trending", title: "Advanced reports", body: `Deeper retention, no-show and cohort reporting on ${BIG_NAME}.` },
    ],
    faqs: [
      { q: "Is my data live?", a: "Yes — the overview updates in real time as bookings and orders come in." },
      { q: "What’s in advanced reports?", a: `${BIG_NAME} unlocks deeper analysis such as retention, rebooking and no-show trends as those reports roll out.` },
    ],
    relatedFeatures: ["payments", "staff-management", "calendar"],
    ctaHeadline: "Make decisions with real data",
  },
};

// ---------------------------------------------------------------------------
// Türkçe
// ---------------------------------------------------------------------------

const featurePagesTr: Record<string, FeaturePageContent> = {
  calendar: {
    slug: "calendar",
    navLabel: "Takvim",
    title: "Salon Takvimi ve Randevu Planlama | İşletmeler için Turkan Abla",
    metaDescription: "Güzellik işletmeleri için anlık randevu takvimi — haftalık ve aylık görünümler, çalışan programları, elle randevu, iptaller ve gelmeyen müşteri takibi.",
    heroHeadline: "Gününüzü sizin yerinize yöneten bir takvim",
    heroSub: "Her randevuyu tek bakışta görün, randevusuz gelenleri saniyeler içinde ekleyin; çevrimiçi randevular, iptaller ve gelmeyenler tek bir canlı görünümde kalsın.",
    screenshotLabel: "İşletme takvimi — çalışan randevularıyla haftalık görünüm",
    category: "Bookings & Calendar",
    featureGrid: [
      { icon: "calendar", title: "Haftalık ve aylık görünüm", body: "Ayrıntılı hafta ızgarası ile aylık genel görünüm arasında geçiş yaparak ileriyi planlayın." },
      { icon: "clock", title: "Anlık müsaitlik", body: "Çevrimiçi randevu saatleri, çalışma saatlerinizden mevcut randevular düşülerek oluşur — çifte randevu olmaz." },
      { icon: "users", title: "Çalışan programları", body: "Her çalışanın kendi saatleri ve hizmet atamaları vardır; müşterilerin görebileceği müsaitliğe anında yansır." },
      { icon: "calendarCheck", title: "Elle randevu", body: "Telefonla gelen ve randevusuz müşterileri kendiniz ekleyin; takvim her zaman tek doğru kaynak olsun." },
      { icon: "shield", title: "Durum takibi", body: "Randevuları alındı, onaylandı, tamamlandı, iptal edildi veya gelmedi olarak işaretleyin — müşteri kayıtları otomatik güncellenir." },
      { icon: "bellRing", title: "Otomatik hatırlatmalar", body: "Müşteriler onay ve hatırlatma e-postalarını siz hiçbir şey yapmadan alır." },
    ],
    faqs: [
      { q: "Müşteriler kendileri çevrimiçi randevu alabilir mi?", a: "Evet. Herkese açık profiliniz, paylaşılabilir randevu bağlantınız, QR kodunuz ve siteye gömülebilir randevu widget’ınız anlık saatleri doğrudan takviminize aktarır." },
      { q: "Biri iptal ederse ne olur?", a: "Saat anında yeniden açılır, müşteriye bildirim gider ve bekleme listenizdeki kişilere boşalan saat duyurulabilir." },
      { q: "İzin günlerimi kapatabilir miyim?", a: "Müsaitliği çalışma saatleriniz belirler, çalışanlar yıllık izinlerini kendileri planlayabilir ve elle eklenen randevularla mola ya da kişisel işleriniz için saat ayırabilirsiniz." },
    ],
    relatedFeatures: ["staff-management", "reminders", "customer-management"],
    ctaHeadline: "Ajandanızı otomatiğe alın",
  },
  "staff-management": {
    slug: "staff-management",
    navLabel: "Çalışan Yönetimi",
    title: "Salon Çalışan Yönetimi Yazılımı | İşletmeler için Turkan Abla",
    metaDescription: "Çalışan davet edin, hizmet atayın, kişiye özel çalışma saatleri belirleyin ve performansı izleyin — salonlar ve güzellik ekipleri için çalışan yönetimi.",
    heroHeadline: "Tüm ekibiniz, tek sistem",
    heroSub: "Çalışanlarınızı kendi girişleriyle davet edin, verdikleri hizmetleri atayın, saatlerini belirleyin ve randevularınızı kimin getirdiğini görün.",
    screenshotLabel: "Çalışan yönetimi — roller ve hizmet atamalarıyla ekip listesi",
    category: "Team",
    featureGrid: [
      { icon: "users", title: "Çalışan davetleri", body: "Bir davet bağlantısı gönderin; çalışanınız kendi girişini ve profilini kendisi kursun." },
      { icon: "scissors", title: "Hizmet atamaları", body: "Her uzmanın hangi hizmetleri verdiğini net belirleyin — müşteriler otomatik olarak doğru kişiden randevu alsın." },
      { icon: "clock", title: "Kişiye özel çalışma saatleri", body: "Her çalışan için farklı gün ve saatler; çevrimiçi müsaitliğe doğrudan yansır." },
      { icon: "contact", title: "Çalışan profilleri", body: "Fotoğraflar, unvanlar ve uzmanlık alanları herkese açık profilinizde görünür; müşteriler favorisini seçebilir." },
      { icon: "chart", title: "Performans görünümü", body: "Panelinizde tamamlanan randevulara göre en iyi performansı gösterenleri görün." },
      { icon: "shield", title: "Çalışana özel panel", body: "Çalışanlar işletme ayarlarınıza erişmeden kendi takvimlerini yönetir." },
    ],
    faqs: [
      {
        q: "Kaç çalışan ekleyebilirim?",
        a: `${FREE_NAME_TR} ve ${SMALL_NAME_TR} planlarının her ikisi de siz dahil en fazla ${FREE_STAFF_LIMIT} çalışan içerir. ${BIG_NAME_TR} planı sınırsızdır. Hiçbir planda çalışan başına ek ücret yoktur — çalışanlar plana dahildir.`,
      },
      { q: "Çalışanlar işletmemin finansal bilgilerini görebilir mi?", a: "Hayır. Çalışan girişleri yalnızca kendi randevularını gösteren bir panel açar — işletme ayarları, ödemeler ve raporlar sizde kalır." },
      { q: "Bir çalışanı herkese açık sayfamdan gizleyebilir miyim?", a: "Evet, herhangi bir çalışan iç randevuları almaya devam ederken herkese açık profilinizden gizlenebilir." },
    ],
    relatedFeatures: ["calendar", "reports", "customer-management"],
    ctaHeadline: "Ekibinizi sisteme alın",
  },
  "customer-management": {
    slug: "customer-management",
    navLabel: "Müşteri Yönetimi",
    title: "Güzellik CRM’i ve Müşteri Yönetimi | İşletmeler için Turkan Abla",
    metaDescription: "Hafif bir güzellik CRM’i: müşteri geçmişi, harcama, gelmeyen müşteri takibi, alerjiler ve alerji testleri, notlar, segmentler ve pazarlama izni — GDPR uyumlu.",
    heroHeadline: "Her müşteriyi düzenli müşteriniz gibi tanıyın",
    heroSub: "Randevu geçmişi, toplam harcama, alerjiler, alerji testleri, notlar ve gelmeme kayıtları — hepsi tek bir müşteri kartında.",
    screenshotLabel: "Müşteri profili — geçmiş, ölçümler ve bakım notları",
    category: "Clients & Marketing",
    featureGrid: [
      { icon: "contact", title: "Eksiksiz müşteri profilleri", body: "İletişim bilgileri, randevu geçmişi, favori hizmetler ve toplam harcama; gerçek randevulardan otomatik güncellenir." },
      { icon: "shield", title: "Özen yükümlülüğü kayıtları", body: "Alerjiler, hassasiyetler ve alerji testi tarihleri — boya ve estetik işleri için şart." },
      { icon: "clipboard", title: "Özel notlar", body: "Yalnızca ekibinizin görebileceği işlem notları ve tercihler." },
      { icon: "sparkles", title: "Akıllı segmentler", body: "Yeni, sadık, uzaklaşmış, çok harcayan ve doğum günü yaklaşan müşteriler otomatik gruplanır." },
      { icon: "message", title: "Pazarlama izni", body: "GDPR uyumlu izin takibi sayesinde kampanyalar yalnızca onay verenlere ulaşır." },
      { icon: "trending", title: "Gelmeyen müşteri takibi", body: "Müşteri başına iptal ve gelmeme sayıları takviminizi korumanıza yardımcı olur." },
    ],
    faqs: [
      { q: "Müşteri verileri güvende mi?", a: "Müşteri kayıtları işletme hesabınızda tutulur ve işletme bazlı güvenlik kurallarıyla korunur — başka işletmeler müşterilerinizi asla göremez." },
      { q: "Müşteri ölçümleri otomatik güncelleniyor mu?", a: "Evet — tamamlanan, iptal edilen ve gelinmeyen randevular ziyaret sayısını, harcamayı ve güvenilirliği otomatik günceller." },
      { q: "Alerji testlerini kaydedebilir miyim?", a: "Evet, alerji testi tarihleri ve alerji notları her müşterinin bakım kaydının parçasıdır." },
    ],
    relatedFeatures: ["marketing", "reminders", "calendar"],
    ctaHeadline: "Her müşteriye VIP muamelesi",
  },
  payments: {
    slug: "payments",
    navLabel: "Ödemeler",
    title: "Salon Ödemeleri, Kaporalar ve Hak Edişler | İşletmeler için Turkan Abla",
    metaDescription: "Kartla ödemeler doğrudan kendi Stripe hesabınıza, hizmet kaporaları, hediye kartları, indirim kodları ve sadakat kullanımı. Hiçbir randevudan komisyon alınmaz.",
    heroHeadline: "Peşine düşmeden ödemenizi alın",
    heroSub: "Kartla yapılan ödemeler doğrudan kendi Stripe hesabınıza geçer. Müşteriler tam olarak sizin belirttiğiniz fiyatı öder ve biz hiçbir şeyden, hiçbir zaman komisyon almayız.",
    screenshotLabel: "Ödemeler paneli — Stripe bağlantısı ve işlemler",
    category: "Payments & Reports",
    featureGrid: [
      { icon: "wallet", title: "Kendi Stripe hesabınız", body: "Kendi Stripe hesabınızı bir kez bağlayın; randevu, fırsat, kupon ve mağaza satışlarının kartla ödemeleri doğrudan size geçsin." },
      { icon: "percent", title: "Komisyon yok. Hiçbir zaman.", body: "Pazar yeri randevuları, kendi bağlantınız, web sitesi widget’ınız, randevusuz gelenler ve nakit: hiçbirinden pay almayız." },
      { icon: "creditCard", title: "Hizmet kaporası", body: "Gelmeyen müşteriye karşı korunmak için hizmet başına sabit veya oransal kapora belirleyin." },
      { icon: "gift", title: "Hediye kartları", body: `Dijital hediye kartlarını çevrimiçi mağazanızdan (${PLAN_NAMES.tr.small} ve ${PLAN_NAMES.tr.big} planları) satışa sunun; bakiyeler ve kullanımlar otomatik takip edilsin.` },
      { icon: "percent", title: "İndirim kodları", body: "Kullanım limiti ve son kullanma tarihi olan yüzde veya sabit tutarlı kodlar." },
      { icon: "sparkles", title: "Sadakat kullanımı", body: "Müşteriler alışverişlerinde puan kazanır ve ödeme adımında kullanır." },
    ],
    faqs: [
      {
        q: "Turkan Abla satışlarımdan ne kadar alıyor?",
        a: `Hiçbir şey. Hiçbir planda (${FREE_NAME_TR}, ${SMALL_NAME_TR} veya ${BIG_NAME_TR}) ve randevu nereden gelirse gelsin komisyon yoktur. Kartla yapılan ödemeler doğrudan kendi Stripe hesabınıza geçer; Stripe’ın kendi kart işlem ücretleri sizinle Stripe arasındadır. Kazancımız işletmelerin seçtiği planlardan gelir, müşterilerinden asla.`,
      },
      { q: "Ödemeler ne zaman hesabıma geçer?", a: "Stripe, paranızı ülkenize ve hesabınıza göre belirlenen aktarım takviminize göre banka hesabınıza yatırır. Aktarımlarınızı kendi Stripe panelinizde görürsünüz." },
      { q: "Nakit randevular bir maliyet getiriyor mu?", a: "Hayır. Müşterilerinizin salonda, çevrimiçi kartla ya da ikisiyle de ödemesine izin verebilirsiniz; hiçbirinden komisyon alınmaz. Stripe’ın işletmelere henüz hesap açmadığı yerlerde müşteriler ödemeyi işletmenizde yapar." },
    ],
    relatedFeatures: ["reports", "marketing", "calendar"],
    ctaHeadline: "Her müşterinin ödediği tutarın tamamı sizde kalsın",
  },
  reminders: {
    slug: "reminders",
    navLabel: "Hatırlatmalar",
    title: "Otomatik Randevu Hatırlatmaları | İşletmeler için Turkan Abla",
    metaDescription: "Otomatik randevu onayları, 24 saat önce hatırlatma e-postaları, iptal bildirimleri ve değerlendirme talepleri — hiç uğraşmadan daha az gelmeyen müşteri.",
    heroHeadline: "Daha az gelmeyen müşteri, sıfır uğraş",
    heroSub: "Randevu düşer düşmez onay, 24 saat önce hatırlatma ve her erteleme ya da iptalde bildirim — hepsi otomatik.",
    screenshotLabel: "Hatırlatma e-postası — randevu bilgileri ve yönetim bağlantısı",
    category: "Bookings & Calendar",
    featureGrid: [
      { icon: "bellRing", title: "Randevu onayları", body: "Her yeni randevu, müşteriye anında bir onay e-postası gönderir." },
      { icon: "clock", title: "24 saat hatırlatmaları", body: "Randevudan 24 saat önce otomatik hatırlatma e-postaları; “unutmuşum” size para kaybettirmesin." },
      { icon: "repeat", title: "Erteleme ve iptal bildirimleri", body: "Randevuda bir değişiklik olduğunda müşteriler her zaman haberdar olur." },
      { icon: "star", title: "Değerlendirme talepleri", body: "Randevu tamamlandıktan sonra müşteri doğrulanmış bir değerlendirme bırakmaya davet edilir." },
      { icon: "message", title: "Bekleme listesi bildirimleri", body: "Bir saat boşaldığında bekleme listenizdeki ilk kişi otomatik olarak haberdar olur." },
      { icon: "phone", title: "SMS hatırlatmaları (yakında)", body: `${SMALL_NAME_TR} ve ${BIG_NAME_TR} planlarına yakında geliyor. E-posta hatırlatmaları ${FREE_NAME_TR} dahil her planda vardır.` },
    ],
    faqs: [
      { q: "Bir şey ayarlamam gerekiyor mu?", a: "Hayır — onaylar ve hatırlatmalar her randevu için otomatik çalışır." },
      { q: "Hatırlatmalar gerçekten ücretsiz mi?", a: `E-posta onayları ve hatırlatmaları ${FREE_NAME_TR} dahil tüm planlara dahildir. SMS hatırlatmaları yakında ${SMALL_NAME_TR} ve ${BIG_NAME_TR} planlarıyla gelecek.` },
      { q: "Müşteriler hatırlatmadan iptal edebilir mi?", a: "Evet, hatırlatma e-postaları müşterinin randevusuna bağlanır; müşteri politikanız çerçevesinde iptal edebilir ya da erteleyebilir." },
    ],
    relatedFeatures: ["calendar", "reviews", "customer-management"],
    ctaHeadline: "Gelmeyen müşteri yüzünden para kaybetmeyin",
  },
  marketing: {
    slug: "marketing",
    navLabel: "Pazarlama Araçları",
    title: "Salon Pazarlama Araçları | İşletmeler için Turkan Abla",
    metaDescription: "Özel fırsatlar, flaş indirimler, sakin saat fırsatları, hediye kartları, sadakat puanları, tavsiye kodları, QR randevu kodları ve paylaşılabilir bağlantılar — randevu sisteminize gömülü pazarlama.",
    heroHeadline: "Sakin günleri dolduran pazarlama",
    heroSub: "Pazar yerine fırsat yayımlayın, flaş indirimler yapın, sakin saatlere indirim uygulayın ve memnun müşterileri tekrar ziyarete dönüştürün — hepsi panelinizden.",
    screenshotLabel: "Özel fırsat yönetimi — aktif fırsatlar ve performans",
    category: "Clients & Marketing",
    featureGrid: [
      { icon: "megaphone", title: "Fırsatlar pazarı", body: "Hizmet paketlerini, hediye kartı fırsatlarını ve seans paketlerini Turkan Abla’ya göz atan müşterilere yayımlayın." },
      { icon: "sparkles", title: "Flaş indirimler", body: "Son dakika boşlukları için geri sayımlı, kısa süreli fırsatlar." },
      { icon: "clock", title: "Sakin saat fırsatları", body: "Sakin saatlerinize otomatik indirim uygulayarak takvimi doldurun." },
      { icon: "qr", title: "QR ve randevu bağlantıları", body: "İşletme adınızı taşıyan paylaşılabilir bir randevu bağlantısı ve QR kod — Instagram biyografisi ve kartvizit için birebir." },
      { icon: "globe", title: "Siteye gömülebilir widget", body: "Kendi sitenize bir “Randevu al” düğmesi ekleyin; bu randevular doğrudan kanalınız olarak etiketlenir." },
      { icon: "gift", title: "Sadakat ve tavsiye", body: "Alışverişte puan, müşteriler için tavsiye kodları ve size özel salon tavsiye programı." },
    ],
    faqs: [
      { q: "Fırsatlarım nerede görünür?", a: "Hem herkese açık profilinizde hem de müşterilerin tüm işletmelerin fırsatlarına göz attığı Turkan Abla fırsatlar pazarında." },
      {
        q: "Kaç fırsat yayımlayabilirim?",
        a: `Özel fırsatlar ${SMALL_NAME_TR} planıyla başlar: ayda ${SMALL_OFFERS} fırsat, her biri en fazla ${SMALL_OFFER_DAYS} gün. ${BIG_NAME_TR} planı sınırsızdır, her fırsat en fazla ${BIG_OFFER_DAYS} gün sürer ve fırsatlarınız fırsatlar sayfasının en üstünde öne çıkarılabilir. ${FREE_NAME_TR} planı fırsat içermez.`,
      },
      { q: "Doğrudan gelen randevular ücretli mi?", a: "Hayır. Kendi bağlantınızdan, QR kodunuzdan, widget’ınızdan ya da pazar yerinden gelsin, hiçbir randevu komisyona tabi değildir." },
    ],
    relatedFeatures: ["customer-management", "reviews", "payments"],
    ctaHeadline: "Sakin saatleri ciroya dönüştürün",
  },
  reviews: {
    slug: "reviews",
    navLabel: "Değerlendirmeler",
    title: "Doğrulanmış Müşteri Değerlendirmeleri | İşletmeler için Turkan Abla",
    metaDescription: "Yalnızca doğrulanmış, tamamlanmış randevulardan gelen değerlendirmeler, işletme yanıtları ve randevu sonrası otomatik değerlendirme talepleri — yeni müşteri kazandıran güven.",
    heroHeadline: "Gerçekten güvenebileceğiniz değerlendirmeler",
    heroSub: "Yalnızca randevusunu tamamlamış müşteriler sizi değerlendirebilir — yani profilinizdeki her yıldız hak edilmiştir.",
    screenshotLabel: "Herkese açık profil — doğrulanmış değerlendirmeler bölümü",
    category: "Clients & Marketing",
    featureGrid: [
      { icon: "shield", title: "Yalnızca doğrulanmış randevular", body: "İsimsiz, gelişigüzel puanlamalar yok — değerlendirme bırakan kişi sizde bir randevuyu tamamlamış olmalı." },
      { icon: "star", title: "Puan ortalamaları", body: "Genel puanınız profilinizde ve pazar yeri aramalarında görünür." },
      { icon: "bellRing", title: "Otomatik talepler", body: "Tamamlanan her randevunun ardından müşteri değerlendirme bırakmaya davet edilir." },
      { icon: "message", title: "İtibarınız görünür olsun", body: "Değerlendirmeler, yeni müşterilerin karar verdiği herkese açık profilinizde gösterilir." },
      { icon: "trending", title: "Aramada daha iyi yerleşim", body: "Yüksek puanlar Keşfet ve öneriler bölümünde öne çıkmanıza yardım eder." },
      { icon: "sparkles", title: "Fırsatlar için sosyal kanıt", body: "Puanlarınız fırsatlar pazarında fırsatlarınızın yanında görünür." },
    ],
    faqs: [
      { q: "İşletmemi herkes değerlendirebilir mi?", a: "Hayır — yalnızca randevusu tamamlandı olarak işaretlenmiş müşteriler değerlendirme bırakabilir." },
      { q: "Kötü bir değerlendirmeyi kaldırabilir miyim?", a: "Gerçek randevulardan gelen değerlendirmeler işletmeler tarafından silinemez; sistemi güvenilir kılan da budur. Kurallarımızı ihlal eden değerlendirmeler için destek ekibine yazın." },
    ],
    relatedFeatures: ["reminders", "marketing", "customer-management"],
    ctaHeadline: "Bırakın işiniz kendini anlatsın",
  },
  reports: {
    slug: "reports",
    navLabel: "Raporlar",
    title: "Salon Raporları ve Analizleri | İşletmeler için Turkan Abla",
    metaDescription: "Ciro, randevular, en çok tercih edilen hizmetler, çalışan performansı ve kanal analizi — güzellik işletmenizde neyin işe yaradığını tam olarak bilin.",
    heroHeadline: "Rakamlarınızı bilin, işinizi büyütün",
    heroSub: "Ciro, randevular, en çok tercih edilen hizmetler, en iyi performans gösterenler ve müşterilerinizin gerçekte nereden geldiği için canlı panolar.",
    screenshotLabel: "Panel genel görünümü — ciro grafiği ve en iyi performans",
    category: "Payments & Reports",
    featureGrid: [
      { icon: "chart", title: "Ciro takibi", body: "Randevu ve çevrimiçi mağaza cirosu; günlük, haftalık ve aylık." },
      { icon: "calendar", title: "Randevu analizi", body: "Bugünkü randevular, yaklaşan randevular ve aylık hacim tek bakışta." },
      { icon: "star", title: "En çok tercih edilen hizmetler", body: "Cironuzu hangi işlemlerin taşıdığını görün." },
      { icon: "users", title: "Çalışan performansı", body: "Çalışan başına tamamlanan randevular; yıldızlarınızın kim olduğunu bilin." },
      { icon: "globe", title: "Kanal analizi", body: "Her randevu pazar yeri, widget ya da doğrudan olarak etiketlenir — sizi en hızlı hangi kanalın büyüttüğünü görün." },
      { icon: "trending", title: "Gelişmiş raporlar", body: `${BIG_NAME_TR} planında daha derin elde tutma, gelmeme ve kohort raporlaması.` },
    ],
    faqs: [
      { q: "Verilerim canlı mı?", a: "Evet — randevular ve siparişler geldikçe genel görünüm gerçek zamanlı güncellenir." },
      { q: "Gelişmiş raporlarda neler var?", a: `${BIG_NAME_TR} planı, bu raporlar devreye girdikçe elde tutma, tekrar randevu ve gelmeme eğilimleri gibi daha derin analizleri açar.` },
    ],
    relatedFeatures: ["payments", "staff-management", "calendar"],
    ctaHeadline: "Kararlarınızı gerçek veriyle verin",
  },
};

/** The English record - the default shape for slug/label-only consumers. */
export const featurePages: Record<string, FeaturePageContent> = featurePagesEn;

export function featurePagesFor(locale: Locale): Record<string, FeaturePageContent> {
  return locale === "tr" ? featurePagesTr : featurePagesEn;
}

/** The single lookup every feature route and its metadata goes through. */
export function getFeaturePage(slug: string, locale: Locale): FeaturePageContent | undefined {
  return featurePagesFor(locale)[slug] ?? featurePagesEn[slug];
}

export const FEATURE_SLUGS = Object.keys(featurePagesEn);
