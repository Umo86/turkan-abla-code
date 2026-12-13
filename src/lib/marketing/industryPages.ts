// Content configs for the 14 industry landing pages under /business/*-software.
// Each page is a tiny static route folder importing its config - static routes
// take precedence over the /business/[id] profile route, so these slugs are
// reserved words that can never collide with a business id.
//
// The English and Turkish records are parallel: same slugs, same shape, so the
// IndustryPage renderer only ever asks getIndustryPage(slug, locale). Prices
// and caps are interpolated from src/lib/plans.ts rather than typed into the
// prose - the "£8 per extra team member, 12% / 6% commission" FAQ that
// survived here for months is exactly what that prevents. There is no
// commission at all since 5 Dec 2026.

import type { Locale } from "@/lib/i18n/config";
import { PAID_PLAN_TRIAL_MONTHS, PLAN_NAMES } from "@/lib/plans";
import { BIG_MONTHLY, FREE_BOOKING_LIMIT, FREE_STAFF_LIMIT, SMALL_MONTHLY } from "@/lib/pricingCopy";

export interface IndustryPageContent {
  slug: string;
  industryName: string;
  title: string;
  metaDescription: string;
  heroHeadline: string;
  heroSub: string;
  painPoints: { title: string; body: string }[];
  workflow: { step: string; body: string }[];
  features: { icon: string; title: string; body: string }[];
  faqs: { q: string; a: string }[];
  ctaHeadline: string;
}

const TRIAL_MONTHS = PAID_PLAN_TRIAL_MONTHS;
// Plan display names, one set per language (PLAN_NAMES in plans.ts).
const FREE_NAME = PLAN_NAMES.en.free;
const SMALL_NAME = PLAN_NAMES.en.small;
const BIG_NAME = PLAN_NAMES.en.big;
const FREE_NAME_TR = PLAN_NAMES.tr.free;
const SMALL_NAME_TR = PLAN_NAMES.tr.small;
const BIG_NAME_TR = PLAN_NAMES.tr.big;

/** The one place the plan ladder is spelled out on an industry page. */
const COST_ANSWER_EN =
  `${FREE_NAME} costs nothing and never expires: ${FREE_BOOKING_LIMIT} bookings a month, up to ${FREE_STAFF_LIMIT} team members ` +
  `and your marketplace listing, with no charge per team member. ${SMALL_NAME} is ${SMALL_MONTHLY} a month for unlimited ` +
  `bookings, your own online shop and special offers; ${BIG_NAME} is ${BIG_MONTHLY} a month and adds unlimited team members, unlimited offers and longer-running offers. ` +
  `Your first paid plan is free for ${TRIAL_MONTHS} months. There is no commission on any booking, on any plan, ` +
  `and the plans and prices are the same everywhere, billed in GBP.`;

const COST_ANSWER_TR =
  `${FREE_NAME_TR} planı ücretsizdir ve süresi dolmaz: ayda ${FREE_BOOKING_LIMIT} randevu, en fazla ${FREE_STAFF_LIMIT} çalışan ve ` +
  `pazar yeri sayfanız; çalışan başına ayrıca ücret alınmaz. ${SMALL_NAME_TR} planı ayda ${SMALL_MONTHLY} karşılığında sınırsız ` +
  `randevu, kendi çevrimiçi mağazanız ve özel fırsatlar sunar; ${BIG_NAME_TR} planı ise ayda ${BIG_MONTHLY} karşılığında ` +
  `buna sınırsız çalışan, sınırsız fırsat ve daha uzun süren fırsatlar ekler. İlk ücretli planınız ${TRIAL_MONTHS} ay ücretsizdir. ` +
  `Hiçbir planda, hiçbir randevudan komisyon alınmaz; planlar ve fiyatlar her yerde aynıdır ve sterlin (GBP) olarak faturalandırılır.`;

const START_FREE_EN =
  `Yes — your marketplace listing, public booking profile and first ${FREE_BOOKING_LIMIT} bookings each month are free, ` +
  `with no card and no time limit. Move to ${SMALL_NAME} for ${SMALL_MONTHLY} a month whenever you need unlimited bookings.`;

const START_FREE_TR =
  `Evet — pazar yeri sayfanız, herkese açık randevu profiliniz ve her ay ilk ${FREE_BOOKING_LIMIT} randevunuz ücretsizdir; ` +
  `kart bilgisi ve süre sınırı yoktur. İhtiyaç duyduğunuzda ayda ${SMALL_MONTHLY} karşılığında ${SMALL_NAME_TR} planına ` +
  `geçerek sınırsız randevu kabul edebilirsiniz.`;

const sharedFeaturesEn = {
  booking: { icon: "calendar", title: "Online booking", body: "Customers book real-time slots from your public profile, link, QR code or website widget." },
  reminders: { icon: "bellRing", title: "Automatic reminders", body: "Confirmation and 24-hour reminder emails help cut no-shows without any admin." },
  clients: { icon: "contact", title: "Customer records", body: "History, spend, preferences, allergies and patch tests on one card." },
  payouts: { icon: "wallet", title: "Paid straight to you", body: "Card payments go to your own Stripe account, and cash is paid at your salon. No commission on any booking." },
  offers: { icon: "megaphone", title: "Offers marketplace", body: "Publish deals to customers browsing Turkan Abla and fill quiet days." },
  reviews: { icon: "star", title: "Verified reviews", body: "Only customers with a completed booking can review you, which builds trust." },
  staff: { icon: "users", title: "Team management", body: "Team member logins, individual hours and service assignments." },
  giftCards: { icon: "gift", title: "Gift cards", body: `Sell digital gift cards from your online shop (${SMALL_NAME} and ${BIG_NAME}) with automatic balance tracking.` },
  mobile: { icon: "mapPin", title: "Mobile service area", body: "Set a service radius so the right local customers find you." },
  deposits: { icon: "creditCard", title: "Deposits", body: "Take fixed or percentage deposits per service to protect your time." },
};

const sharedFeaturesTr = {
  booking: { icon: "calendar", title: "Çevrimiçi randevu", body: "Müşteriler; profilinizden, bağlantınızdan, QR kodunuzdan veya web sitesi widget’ınızdan anlık saatleri seçer." },
  reminders: { icon: "bellRing", title: "Otomatik hatırlatmalar", body: "Onay ve 24 saat öncesinde hatırlatma e-postaları, hiç uğraşmadan gelmeyen müşteri sayısını düşürür." },
  clients: { icon: "contact", title: "Müşteri kayıtları", body: "Geçmiş, harcama, tercihler, alerjiler ve alerji testleri tek bir kartta." },
  payouts: { icon: "wallet", title: "Ödeme doğrudan size", body: "Kartla ödemeler kendi Stripe hesabınıza geçer, nakit ödeme salonunuzda yapılır. Hiçbir randevudan komisyon alınmaz." },
  offers: { icon: "megaphone", title: "Fırsatlar pazarı", body: "Turkan Abla’ya göz atan müşterilere fırsat yayımlayın, sakin günleri doldurun." },
  reviews: { icon: "star", title: "Doğrulanmış değerlendirmeler", body: "Yalnızca randevusunu tamamlayanlar değerlendirme bırakabilir — satışa dönüşen güven." },
  staff: { icon: "users", title: "Ekip yönetimi", body: "Çalışan girişleri, kişiye özel çalışma saatleri ve hizmet atamaları." },
  giftCards: { icon: "gift", title: "Hediye kartları", body: `Dijital hediye kartlarını çevrimiçi mağazanızdan (${SMALL_NAME_TR} ve ${BIG_NAME_TR} planları) satışa sunun, bakiyeler otomatik takip edilsin.` },
  mobile: { icon: "mapPin", title: "Gezici hizmet alanı", body: "Bir hizmet yarıçapı belirleyin, doğru yerel müşteriler sizi bulsun." },
  deposits: { icon: "creditCard", title: "Kapora", body: "Hizmet başına sabit veya oransal kapora alarak zamanınızı koruyun." },
};

const workflowEn: IndustryPageContent["workflow"] = [
  { step: "Set up your profile in minutes", body: "Add your services, prices, durations, photos and working hours." },
  { step: "Share your booking link", body: "Instagram bio, Google profile, business cards, or let the marketplace bring you new customers." },
  { step: "Appointments book themselves", body: "Real-time availability, instant confirmations and automatic reminders." },
  { step: "Get paid and rebook", body: "Direct Stripe payouts, verified reviews and offers that bring customers back." },
];

const workflowTr: IndustryPageContent["workflow"] = [
  { step: "Profilinizi dakikalar içinde kurun", body: "Hizmetlerinizi, fiyatlarınızı, sürelerinizi, fotoğraflarınızı ve çalışma saatlerinizi ekleyin." },
  { step: "Randevu bağlantınızı paylaşın", body: "Instagram biyografisi, Google profili, kartvizit — ya da yeni müşterileri pazar yeri getirsin." },
  { step: "Randevular kendi kendine gelsin", body: "Anlık müsaitlik, anında onay ve otomatik hatırlatmalar." },
  { step: "Ödemenizi alın, tekrar randevu verin", body: "Doğrudan Stripe aktarımı, doğrulanmış değerlendirmeler ve müşteriyi geri getiren fırsatlar." },
];

function makePageEn(input: Omit<IndustryPageContent, "workflow">): IndustryPageContent {
  return { workflow: workflowEn, ...input };
}

function makePageTr(input: Omit<IndustryPageContent, "workflow">): IndustryPageContent {
  return { workflow: workflowTr, ...input };
}

// ---------------------------------------------------------------------------
// English
// ---------------------------------------------------------------------------

const industryPagesEn: Record<string, IndustryPageContent> = {
  "hair-salon-software": makePageEn({
    slug: "hair-salon-software",
    industryName: "hair salons",
    title: "Hair Salon Software UK | Turkan Abla for Business",
    metaDescription: "Booking, customer and team management software for hair salons — online booking, colour records, patch tests, reminders and marketing in one place.",
    heroHeadline: "Hair salon software that fills your chairs",
    heroSub: "Online booking, stylist schedules, colour and patch-test records, and marketing that keeps customers coming back every six weeks.",
    painPoints: [
      { title: "The phone interrupts every appointment", body: "Online booking takes appointments while your hands are busy — customers book real slots without a single call." },
      { title: "No-shows wreck your day", body: "Automatic reminders and per-service deposits protect your day from empty chairs." },
      { title: "Colour records live in a notebook", body: "Allergies, patch-test dates and treatment notes are on every customer’s card, visible to the whole team." },
    ],
    features: [sharedFeaturesEn.booking, sharedFeaturesEn.staff, sharedFeaturesEn.clients, sharedFeaturesEn.reminders, sharedFeaturesEn.offers, sharedFeaturesEn.payouts],
    faqs: [
      { q: "Can each stylist have their own column?", a: "Yes — each team member has their own hours and service assignments, and customers can choose their stylist when booking." },
      { q: "Can I record patch tests?", a: "Yes, patch-test dates and allergy notes are part of every customer record — essential for colour services." },
      { q: "How much does it cost?", a: COST_ANSWER_EN },
    ],
    ctaHeadline: "Run a fuller, calmer salon",
  }),
  "barber-booking-software": makePageEn({
    slug: "barber-booking-software",
    industryName: "barbershops",
    title: "Barber Booking Software UK | Turkan Abla for Business",
    metaDescription: "Booking software for barbershops — walk-in friendly scheduling, barber columns, QR booking codes and no-show protection.",
    heroHeadline: "Barber booking that keeps the queue moving",
    heroSub: "Real-time slots per barber, a QR code for the counter, and reminders that stop no-shows eating your afternoon.",
    painPoints: [
      { title: "Walk-ins collide with bookings", body: "Add walk-ins to the calendar in seconds so booked customers never get bumped." },
      { title: "Instagram DMs aren’t a diary", body: "One booking link in your bio replaces the endless back-and-forth." },
      { title: "Quiet Tuesdays", body: "Quiet-time deals and marketplace offers fill the slow parts of the week." },
    ],
    features: [sharedFeaturesEn.booking, sharedFeaturesEn.staff, sharedFeaturesEn.reminders, sharedFeaturesEn.offers, { icon: "qr", title: "QR booking code", body: "Print it, stick it on the mirror — customers scan and book their next cut before they leave." }, sharedFeaturesEn.payouts],
    faqs: [
      { q: "Do walk-ins work with online booking?", a: "Yes — add manual bookings on the spot; online availability updates instantly so there’s no double-booking." },
      { q: "Can customers book a specific barber?", a: "Yes, every barber has their own bookable schedule and service list." },
    ],
    ctaHeadline: "Keep every chair busy",
  }),
  "nail-salon-software": makePageEn({
    slug: "nail-salon-software",
    industryName: "nail salons",
    title: "Nail Salon Software UK | Turkan Abla for Business",
    metaDescription: "Booking and customer management for nail salons and nail techs — service menus with durations, deposits, reminders and gift cards.",
    heroHeadline: "Nail salon software with polish",
    heroSub: "Accurate service durations, deposits for long appointments, and infill reminders that keep regulars regular.",
    painPoints: [
      { title: "BIAB and extensions overrun", body: "Per-service durations keep your day realistic so customers never stack up in the waiting area." },
      { title: "Last-minute cancellations", body: "Deposits and automatic reminders make customers think twice before missing a two-hour set." },
      { title: "Regulars drift away", body: "Customer records and offers help you win back anyone overdue for an infill." },
    ],
    features: [sharedFeaturesEn.booking, sharedFeaturesEn.deposits, sharedFeaturesEn.reminders, sharedFeaturesEn.clients, sharedFeaturesEn.giftCards, sharedFeaturesEn.offers],
    faqs: [
      { q: "Can I take deposits for long appointments?", a: "Yes — set a fixed or percentage deposit per service, with your terms shown at booking." },
      { q: "Can I sell gift cards?", a: `Yes, on ${SMALL_NAME} and ${BIG_NAME}: digital gift cards sell from the online shop on your profile and balances track automatically. ${FREE_NAME} does not include the shop.` },
    ],
    ctaHeadline: "Book more sets, chase fewer customers",
  }),
  "beautician-booking-software": makePageEn({
    slug: "beautician-booking-software",
    industryName: "beauticians",
    title: "Beautician Booking Software UK | Turkan Abla for Business",
    metaDescription: "Booking software for beauticians — waxing, facials, brows and more with real-time booking, customer care records and automated reminders.",
    heroHeadline: "Booking software made for beauticians",
    heroSub: "From waxing to facials, give customers real-time booking while you keep care records, deposits and reminders handled automatically.",
    painPoints: [
      { title: "Juggling treatments and the phone", body: "Customers book online around your real availability — no interruptions mid-treatment." },
      { title: "Sensitive skin surprises", body: "Allergy and patch-test records on every customer card keep treatments safe." },
      { title: "Empty slots at short notice", body: "Flash sales and last-minute offers put cancellations back to work." },
    ],
    features: [sharedFeaturesEn.booking, sharedFeaturesEn.clients, sharedFeaturesEn.reminders, sharedFeaturesEn.offers, sharedFeaturesEn.deposits, sharedFeaturesEn.reviews],
    faqs: [
      { q: "Can I list lots of different treatments?", a: "Yes — build a full service menu with categories, durations and prices; customers filter and book exactly what they need." },
      { q: "Is it free to start?", a: START_FREE_EN },
    ],
    ctaHeadline: "Spend your day treating, not typing",
  }),
  "makeup-artist-software": makePageEn({
    slug: "makeup-artist-software",
    industryName: "makeup artists",
    title: "Makeup Artist Booking Software UK | Turkan Abla for Business",
    metaDescription: "Booking software for makeup artists — bridal and event bookings, mobile service radius, deposits and a portfolio-ready public profile.",
    heroHeadline: "Bookings as flawless as your work",
    heroSub: "Event and bridal appointments, travel radius for on-location work, deposits that protect your dates, and a profile that shows off your portfolio.",
    painPoints: [
      { title: "Big dates, big risk", body: "Deposits secure bridal and event bookings so a cancellation does not cost you the whole day." },
      { title: "On-location logistics", body: "Set your travel radius so enquiries only come from areas you actually cover." },
      { title: "Your work lives on Instagram only", body: "A public profile with photos, services and verified reviews gives customers a place to book, not just browse." },
    ],
    features: [sharedFeaturesEn.booking, sharedFeaturesEn.mobile, sharedFeaturesEn.deposits, sharedFeaturesEn.reviews, sharedFeaturesEn.reminders, sharedFeaturesEn.payouts],
    faqs: [
      { q: "I travel to customers — does that work?", a: "Yes. Set mobile as your delivery mode with a service radius; your profile shows customers the areas you cover." },
      { q: "Can I take deposits for bridal work?", a: "Yes, per-service deposits with your own terms shown and accepted at booking." },
    ],
    ctaHeadline: "Lock in dates, not DMs",
  }),
  "lash-and-brow-software": makePageEn({
    slug: "lash-and-brow-software",
    industryName: "lash and brow studios",
    title: "Lash & Brow Booking Software UK | Turkan Abla for Business",
    metaDescription: "Booking software for lash techs and brow artists — infill scheduling, patch-test records, deposits and rebooking reminders.",
    heroHeadline: "Keep every lash customer on schedule",
    heroSub: "Infill-friendly scheduling, patch-test records, deposits for full sets, and reminders that bring customers back before the gaps show.",
    painPoints: [
      { title: "Infills booked too late", body: "Reminders keep customers on a 2 to 3 week infill cycle instead of needing a full set again." },
      { title: "Patch tests forgotten", body: "Patch-test dates live on the client card so you never treat unsafely." },
      { title: "Full sets cancelled last minute", body: "Deposits make your longest appointments the safest ones." },
    ],
    features: [sharedFeaturesEn.booking, sharedFeaturesEn.clients, sharedFeaturesEn.deposits, sharedFeaturesEn.reminders, sharedFeaturesEn.offers, sharedFeaturesEn.reviews],
    faqs: [
      { q: "Can I set different durations for full sets and infills?", a: "Yes — every service has its own duration and price, so your calendar reflects reality." },
      { q: "Can I record patch tests?", a: "Yes, patch-test dates and allergy notes are built into customer records." },
    ],
    ctaHeadline: "Full sets, full calendar",
  }),
  "aesthetics-clinic-software": makePageEn({
    slug: "aesthetics-clinic-software",
    industryName: "aesthetics clinics",
    title: "Aesthetics Clinic Software UK | Turkan Abla for Business",
    metaDescription: "Booking and customer management for aesthetics clinics — consultation records, duty-of-care notes, deposits, packages and verified reviews.",
    heroHeadline: "Professional booking for aesthetics",
    heroSub: "Customer care records, consultation notes, deposits and session packages — with the professional profile your clinic deserves.",
    painPoints: [
      { title: "Duty of care needs paperwork", body: "Allergies, consultation notes and treatment history stay on the customer record, not in a filing cabinet." },
      { title: "Course-of-treatment tracking", body: "Sell multi-session packages as offers and redeem sessions visit by visit." },
      { title: "Trust is everything", body: "Verified reviews from real completed appointments build the credibility aesthetic customers look for." },
    ],
    features: [sharedFeaturesEn.booking, sharedFeaturesEn.clients, sharedFeaturesEn.deposits, { icon: "repeat", title: "Session packages", body: "Sell treatment courses upfront and redeem sessions one by one." }, sharedFeaturesEn.reviews, sharedFeaturesEn.payouts],
    faqs: [
      { q: "Can I track treatment courses?", a: "Yes — package offers include a session count, and redemptions are tracked per voucher." },
      { q: "Is client data handled securely?", a: "Client records are scoped to your business account with strict security rules, in line with UK GDPR expectations." },
    ],
    ctaHeadline: "Run your clinic with confidence",
  }),
  "laser-clinic-software": makePageEn({
    slug: "laser-clinic-software",
    industryName: "laser clinics",
    title: "Laser Clinic Software UK | Turkan Abla for Business",
    metaDescription: "Booking software for laser hair removal clinics — session courses, patch-test enforcement records, reminders and deposits.",
    heroHeadline: "Laser clinic bookings, session by session",
    heroSub: "Sell courses of sessions, keep patch-test records, and remind customers when their next session is due.",
    painPoints: [
      { title: "Courses sold, sessions lost", body: "Package offers with session counts and voucher redemption track exactly what each customer has left." },
      { title: "Patch tests are non-negotiable", body: "Patch-test dates on the client card keep every treatment compliant." },
      { title: "Missed sessions break results", body: "Automatic reminders keep customers on the schedule their treatment plan needs." },
    ],
    features: [sharedFeaturesEn.booking, { icon: "repeat", title: "Session courses", body: "Sell 6- or 8-session courses as packages and redeem per visit." }, sharedFeaturesEn.clients, sharedFeaturesEn.reminders, sharedFeaturesEn.deposits, sharedFeaturesEn.payouts],
    faqs: [
      { q: "Can I sell a course of 6 sessions?", a: "Yes — create a package offer with a session count; each redemption is logged until the course is used." },
      { q: "Can I require patch tests?", a: "Patch-test dates are recorded per client so your team can check before treating." },
    ],
    ctaHeadline: "Every course completed, every chair filled",
  }),
  "mobile-beautician-software": makePageEn({
    slug: "mobile-beautician-software",
    industryName: "mobile beauticians",
    title: "Mobile Beautician Software UK | Turkan Abla for Business",
    metaDescription: "Booking software for mobile beauty professionals — service radius, travel-friendly scheduling, deposits and direct payouts.",
    heroHeadline: "Beauty on the move, bookings on autopilot",
    heroSub: "Set your service radius, let customers book around your travel, and get paid directly — wherever the day takes you.",
    painPoints: [
      { title: "Enquiries from the wrong side of town", body: "A service radius means only customers you can actually reach find and book you." },
      { title: "Back-to-back with no travel time", body: "Realistic service durations keep your schedule drivable." },
      { title: "Chasing payment at the door", body: "Deposits and online payment mean the awkward money moment is already handled." },
    ],
    features: [sharedFeaturesEn.mobile, sharedFeaturesEn.booking, sharedFeaturesEn.deposits, sharedFeaturesEn.reminders, sharedFeaturesEn.payouts, sharedFeaturesEn.reviews],
    faqs: [
      { q: "How do customers know if I cover their area?", a: "Your profile shows your base location and service radius; the marketplace matches you with customers inside it." },
      { q: "Can I work from home and travel?", a: "Yes — offer physical, mobile or both delivery modes per service." },
    ],
    ctaHeadline: "Take your diary on the road",
  }),
  "home-salon-software": makePageEn({
    slug: "home-salon-software",
    industryName: "home salons",
    title: "Home Salon Software UK | Turkan Abla for Business",
    metaDescription: "Booking software for home-based salons — professional public profile, controlled address visibility, real-time booking and reminders.",
    heroHeadline: "A home salon that books like a high-street one",
    heroSub: "A professional profile, real-time booking and automatic reminders — with control over when your address is shared.",
    painPoints: [
      { title: "Looking professional from home", body: "A polished public profile with services, photos and verified reviews puts you on level footing with any salon." },
      { title: "Privacy matters", body: "You choose whether your address is published — customers can book first, get details after." },
      { title: "Word of mouth only goes so far", body: "The marketplace introduces your home salon to customers searching your area." },
    ],
    features: [sharedFeaturesEn.booking, { icon: "shield", title: "Address privacy", body: "Decide whether your address shows publicly — you stay in control." }, sharedFeaturesEn.reminders, sharedFeaturesEn.clients, sharedFeaturesEn.offers, sharedFeaturesEn.reviews],
    faqs: [
      { q: "Do I have to show my home address?", a: "No — address publishing is a setting you control during onboarding and in your profile." },
      { q: "Can I start free?", a: START_FREE_EN },
    ],
    ctaHeadline: "Professional bookings, from home",
  }),
  "massage-booking-software": makePageEn({
    slug: "massage-booking-software",
    industryName: "massage therapists",
    title: "Massage Booking Software UK | Turkan Abla for Business",
    metaDescription: "Booking software for massage therapists — treatment durations, customer health notes, packages and automated reminders.",
    heroHeadline: "Massage bookings without the knots",
    heroSub: "Accurate treatment durations, customer health notes, course packages and reminders — so you can stay hands-on.",
    painPoints: [
      { title: "Turnaround time gets squeezed", body: "Set true durations per treatment so you have room to reset between customers." },
      { title: "Health notes matter", body: "Customer records keep sensitivities and preferences where your team can see them." },
      { title: "One-off visits", body: "Course packages and rebooking reminders turn single sessions into programmes." },
    ],
    features: [sharedFeaturesEn.booking, sharedFeaturesEn.clients, { icon: "repeat", title: "Treatment courses", body: "Sell blocks of sessions as packages and redeem visit by visit." }, sharedFeaturesEn.reminders, sharedFeaturesEn.offers, sharedFeaturesEn.payouts],
    faqs: [
      { q: "Can I offer 60 and 90 minute versions?", a: "Yes — each service variant has its own duration and price." },
      { q: "Can clients book recurring sessions?", a: "Clients rebook easily from their dashboard, and reminder emails prompt their next visit." },
    ],
    ctaHeadline: "Fill your table, protect your hands",
  }),
  "tattoo-studio-software": makePageEn({
    slug: "tattoo-studio-software",
    industryName: "tattoo studios",
    title: "Tattoo Studio Software UK | Turkan Abla for Business",
    metaDescription: "Booking software for tattoo studios — consultation bookings, deposits that protect long sessions, artist schedules and customer records.",
    heroHeadline: "Studio bookings that respect the craft",
    heroSub: "Consultations, deposits for long sessions, artist-by-artist schedules and customer records — minus the DM chaos.",
    painPoints: [
      { title: "No-shows on all-day sessions", body: "Deposits with your own terms make customers commit before you sketch a line." },
      { title: "Every artist runs differently", body: "Individual schedules and service assignments per artist keep the studio coordinated." },
      { title: "Enquiries scattered everywhere", body: "One booking link replaces DMs, emails and walk-in scraps of paper." },
    ],
    features: [sharedFeaturesEn.booking, sharedFeaturesEn.deposits, sharedFeaturesEn.staff, sharedFeaturesEn.clients, sharedFeaturesEn.reviews, sharedFeaturesEn.payouts],
    faqs: [
      { q: "Can I take consultation bookings separately?", a: "Yes — list a consultation as its own service with its own duration and price (or free)." },
      { q: "Can each artist manage their own diary?", a: "Yes, artists get their own login and calendar while the studio keeps oversight." },
    ],
    ctaHeadline: "Book committed customers, skip the no-shows",
  }),
  "piercing-studio-software": makePageEn({
    slug: "piercing-studio-software",
    industryName: "piercing studios",
    title: "Piercing Studio Software UK | Turkan Abla for Business",
    metaDescription: "Booking software for piercing studios — walk-in friendly scheduling, aftercare-ready customer records, deposits and verified reviews.",
    heroHeadline: "Piercing bookings, sharp and simple",
    heroSub: "Quick appointments, walk-in support, customer records ready for aftercare notes, and reviews that build trust for nervous first-timers.",
    painPoints: [
      { title: "Mixed walk-in and booked traffic", body: "Manual bookings drop walk-ins into the same live calendar as online appointments." },
      { title: "Aftercare questions repeat forever", body: "Notes on the customer record and follow-up emails keep guidance consistent." },
      { title: "First-timers need reassurance", body: "Verified reviews and a professional profile calm nerves before they walk in." },
    ],
    features: [sharedFeaturesEn.booking, sharedFeaturesEn.clients, sharedFeaturesEn.reviews, sharedFeaturesEn.reminders, sharedFeaturesEn.offers, sharedFeaturesEn.payouts],
    faqs: [
      { q: "Do short appointments work?", a: "Yes — services can be as short as 5 minutes, so quick piercings don’t block big slots." },
      { q: "Can minors book?", a: "Account holders must be 16 or over; set your own studio policies for parental consent and show them on your profile." },
    ],
    ctaHeadline: "Professional studio, professional bookings",
  }),
  "personal-trainer-software": makePageEn({
    slug: "personal-trainer-software",
    industryName: "personal trainers",
    title: "Personal Trainer Booking Software UK | Turkan Abla for Business",
    metaDescription: "Booking software for personal trainers — session scheduling, block bookings, customer progress notes and direct payouts.",
    heroHeadline: "Training sessions that book themselves",
    heroSub: "Session scheduling, block packages, customer notes and payouts — so your energy goes into customers, not admin.",
    painPoints: [
      { title: "Text-message scheduling", body: "Customers book and reschedule from your link inside your real availability — no more thread-scrolling." },
      { title: "Blocks sold on trust", body: "Sell 10-session blocks as packages and track every redemption." },
      { title: "Cancellations kill momentum", body: "Reminders and your cancellation policy keep customers consistent." },
    ],
    features: [sharedFeaturesEn.booking, { icon: "repeat", title: "Session blocks", body: "Sell packages of sessions upfront and redeem per workout." }, sharedFeaturesEn.clients, sharedFeaturesEn.reminders, sharedFeaturesEn.mobile, sharedFeaturesEn.payouts],
    faqs: [
      { q: "Can I train customers at home, the gym and online?", a: "Yes — physical, mobile and online delivery modes can be set per service." },
      { q: "Can I sell session blocks?", a: "Yes, package offers carry a session count and are redeemed session by session." },
    ],
    ctaHeadline: "More reps, less admin",
  }),
};

// ---------------------------------------------------------------------------
// Türkçe
// ---------------------------------------------------------------------------

const industryPagesTr: Record<string, IndustryPageContent> = {
  "hair-salon-software": makePageTr({
    slug: "hair-salon-software",
    industryName: "kuaför salonları",
    title: "Kuaför Salonu Yazılımı | İşletmeler için Turkan Abla",
    metaDescription: "Kuaför salonları için randevu, müşteri ve ekip yönetimi yazılımı — çevrimiçi randevu, boya kayıtları, alerji testleri, hatırlatmalar ve pazarlama tek bir yerde.",
    heroHeadline: "Koltuklarınızı dolduran kuaför salonu yazılımı",
    heroSub: "Çevrimiçi randevu, kuaför programları, boya ve alerji testi kayıtları ve müşterileri altı haftada bir geri getiren pazarlama.",
    painPoints: [
      { title: "Telefon her randevuyu böler", body: "Elleriniz doluyken randevuları çevrimiçi sistem alır — müşteriler tek bir telefon etmeden gerçek saatleri seçer." },
      { title: "Gelmeyen müşteriler gününüzü mahveder", body: "Otomatik hatırlatmalar ve hizmet başına kapora, programınızı boş koltuklardan korur." },
      { title: "Boya kayıtları deftere yazılıyor", body: "Alerjiler, alerji testi tarihleri ve işlem notları her müşterinin kartında, tüm ekibin görebileceği yerde." },
    ],
    features: [sharedFeaturesTr.booking, sharedFeaturesTr.staff, sharedFeaturesTr.clients, sharedFeaturesTr.reminders, sharedFeaturesTr.offers, sharedFeaturesTr.payouts],
    faqs: [
      { q: "Her kuaförün kendi programı olabilir mi?", a: "Evet — her çalışanın kendi çalışma saatleri ve hizmet atamaları vardır, müşteriler randevu alırken kuaförünü seçebilir." },
      { q: "Alerji testlerini kaydedebilir miyim?", a: "Evet, alerji testi tarihleri ve alerji notları her müşteri kaydının parçasıdır — boya hizmetleri için şart." },
      { q: "Ücreti ne kadar?", a: COST_ANSWER_TR },
    ],
    ctaHeadline: "Daha dolu, daha sakin bir salon yönetin",
  }),
  "barber-booking-software": makePageTr({
    slug: "barber-booking-software",
    industryName: "berberler",
    title: "Berber Randevu Yazılımı | İşletmeler için Turkan Abla",
    metaDescription: "Berberler için randevu yazılımı — randevusuz gelenlere uygun planlama, berber bazlı programlar, QR randevu kodu ve gelmeyen müşteriye karşı koruma.",
    heroHeadline: "Sırayı akıcı tutan berber randevu sistemi",
    heroSub: "Her berber için anlık saatler, tezgâh için bir QR kod ve öğleden sonranızı kurtaran hatırlatmalar.",
    painPoints: [
      { title: "Randevusuz gelenler randevularla çakışıyor", body: "Randevusuz gelenleri saniyeler içinde takvime ekleyin, randevulu müşteriler asla mağdur olmasın." },
      { title: "Instagram mesajları ajanda değildir", body: "Biyografinizdeki tek bir randevu bağlantısı, bitmeyen yazışmaların yerini alır." },
      { title: "Sakin salılar", body: "Sakin saat indirimleri ve pazar yeri fırsatları haftanın yavaş bölümlerini doldurur." },
    ],
    features: [sharedFeaturesTr.booking, sharedFeaturesTr.staff, sharedFeaturesTr.reminders, sharedFeaturesTr.offers, { icon: "qr", title: "QR randevu kodu", body: "Yazdırıp aynaya yapıştırın — müşteriler çıkmadan okutup bir sonraki randevusunu alsın." }, sharedFeaturesTr.payouts],
    faqs: [
      { q: "Randevusuz gelenler çevrimiçi sistemle çalışır mı?", a: "Evet — anında elle randevu ekleyin; çevrimiçi müsaitlik hemen güncellenir, çifte randevu olmaz." },
      { q: "Müşteriler belirli bir berberi seçebilir mi?", a: "Evet, her berberin kendi randevu programı ve hizmet listesi vardır." },
    ],
    ctaHeadline: "Her koltuğu dolu tutun",
  }),
  "nail-salon-software": makePageTr({
    slug: "nail-salon-software",
    industryName: "tırnak salonları",
    title: "Tırnak Salonu Yazılımı | İşletmeler için Turkan Abla",
    metaDescription: "Tırnak salonları ve tırnak uzmanları için randevu ve müşteri yönetimi — süreli hizmet menüleri, kaporalar, hatırlatmalar ve hediye kartları.",
    heroHeadline: "Tırnak salonunuz kadar özenli bir yazılım",
    heroSub: "Doğru hizmet süreleri, uzun randevular için kapora ve düzenli müşterileri düzenli tutan dolgu hatırlatmaları.",
    painPoints: [
      { title: "Kalıcı oje ve protez tırnak randevuları uzuyor", body: "Hizmet başına süreler gününüzü gerçekçi tutar, müşteriler bekleme alanında birikmez." },
      { title: "Son dakika iptalleri", body: "Kapora ve otomatik hatırlatmalar, müşterinin iki saatlik bir randevuya habersiz gelmemesini önler." },
      { title: "Düzenli müşteriler uzaklaşıyor", body: "Müşteri kayıtları ve fırsatlar, dolgu zamanı geçmiş müşterileri geri kazanmanıza yardım eder." },
    ],
    features: [sharedFeaturesTr.booking, sharedFeaturesTr.deposits, sharedFeaturesTr.reminders, sharedFeaturesTr.clients, sharedFeaturesTr.giftCards, sharedFeaturesTr.offers],
    faqs: [
      { q: "Uzun randevular için kapora alabilir miyim?", a: "Evet — hizmet başına sabit veya oransal kapora belirleyin, koşullarınız randevu sırasında gösterilsin." },
      { q: "Hediye kartı satabilir miyim?", a: `Evet, ${SMALL_NAME_TR} ve ${BIG_NAME_TR} planlarında: dijital hediye kartları profilinizdeki çevrimiçi mağazadan satılır ve bakiyeler otomatik takip edilir. ${FREE_NAME_TR} planında mağaza yoktur.` },
    ],
    ctaHeadline: "Daha çok randevu, daha az takip",
  }),
  "beautician-booking-software": makePageTr({
    slug: "beautician-booking-software",
    industryName: "güzellik uzmanları",
    title: "Güzellik Uzmanı Randevu Yazılımı | İşletmeler için Turkan Abla",
    metaDescription: "Güzellik uzmanları için randevu yazılımı — ağda, cilt bakımı, kaş ve daha fazlası; anlık randevu, müşteri bakım kayıtları ve otomatik hatırlatmalar.",
    heroHeadline: "Güzellik uzmanları için tasarlanmış randevu yazılımı",
    heroSub: "Ağdadan cilt bakımına, müşterilere anlık randevu imkânı verin; bakım kayıtları, kaporalar ve hatırlatmalar otomatik yürüsün.",
    painPoints: [
      { title: "Hem işlem hem telefon", body: "Müşteriler gerçek müsaitliğinize göre çevrimiçi randevu alır — işlem sırasında bölünme olmaz." },
      { title: "Hassas ciltte sürprizler", body: "Her müşteri kartındaki alerji ve alerji testi kayıtları işlemleri güvenli tutar." },
      { title: "Kısa vadede boşalan saatler", body: "Flaş indirimler ve son dakika fırsatları iptalleri yeniden değerlendirir." },
    ],
    features: [sharedFeaturesTr.booking, sharedFeaturesTr.clients, sharedFeaturesTr.reminders, sharedFeaturesTr.offers, sharedFeaturesTr.deposits, sharedFeaturesTr.reviews],
    faqs: [
      { q: "Çok sayıda farklı işlem ekleyebilir miyim?", a: "Evet — kategorileri, süreleri ve fiyatlarıyla eksiksiz bir hizmet menüsü kurun; müşteriler filtreleyip tam ihtiyaç duyduklarını seçsin." },
      { q: "Başlaması ücretsiz mi?", a: START_FREE_TR },
    ],
    ctaHeadline: "Gününüzü yazışarak değil, çalışarak geçirin",
  }),
  "makeup-artist-software": makePageTr({
    slug: "makeup-artist-software",
    industryName: "makyaj sanatçıları",
    title: "Makyaj Sanatçısı Randevu Yazılımı | İşletmeler için Turkan Abla",
    metaDescription: "Makyaj sanatçıları için randevu yazılımı — gelin ve etkinlik randevuları, gezici hizmet yarıçapı, kaporalar ve portfolyoya hazır herkese açık profil.",
    heroHeadline: "İşiniz kadar kusursuz randevular",
    heroSub: "Etkinlik ve gelin randevuları, dış çekim için yol yarıçapı, tarihlerinizi koruyan kaporalar ve portfolyonuzu sergileyen bir profil.",
    painPoints: [
      { title: "Büyük günler, büyük risk", body: "Kapora gelin ve etkinlik randevularını güvenceye alır; bir iptal size tüm günü kaybettirmez." },
      { title: "Dışarıda çalışmanın lojistiği", body: "Yol yarıçapınızı belirleyin, talepler yalnızca gerçekten gittiğiniz bölgelerden gelsin." },
      { title: "İşiniz yalnızca Instagram’da", body: "Fotoğrafları, hizmetleri ve doğrulanmış değerlendirmeleri olan bir profil müşterilere yalnızca bakacak değil, randevu alacak bir yer verir." },
    ],
    features: [sharedFeaturesTr.booking, sharedFeaturesTr.mobile, sharedFeaturesTr.deposits, sharedFeaturesTr.reviews, sharedFeaturesTr.reminders, sharedFeaturesTr.payouts],
    faqs: [
      { q: "Müşteriye ben gidiyorum — bu mümkün mü?", a: "Evet. Hizmet biçiminizi gezici olarak ayarlayıp bir hizmet yarıçapı belirleyin; profiliniz müşterilere hangi bölgelere gittiğinizi gösterir." },
      { q: "Gelin işleri için kapora alabilir miyim?", a: "Evet, hizmet başına kapora alabilir, kendi koşullarınızı randevu sırasında gösterip onaylatabilirsiniz." },
    ],
    ctaHeadline: "Mesaj değil, tarih kesinleştirin",
  }),
  "lash-and-brow-software": makePageTr({
    slug: "lash-and-brow-software",
    industryName: "kirpik ve kaş stüdyoları",
    title: "Kirpik ve Kaş Randevu Yazılımı | İşletmeler için Turkan Abla",
    metaDescription: "Kirpik ve kaş uzmanları için randevu yazılımı — dolgu planlaması, alerji testi kayıtları, kaporalar ve hatırlatmalar.",
    heroHeadline: "Her kirpik müşterisini programda tutun",
    heroSub: "Dolguya uygun planlama, alerji testi kayıtları, tam set için kapora ve müşterileri boşluklar görünmeden geri getiren hatırlatmalar.",
    painPoints: [
      { title: "Dolgular çok geç alınıyor", body: "Hatırlatmalar müşterileri 2–3 haftalık dolgu döngüsünde tutar; yeniden tam set gerekmez." },
      { title: "Alerji testleri unutuluyor", body: "Alerji testi tarihleri müşteri kartında durur, hiçbir işlemi güvensiz yapmazsınız." },
      { title: "Tam setler son anda iptal ediliyor", body: "Kapora, en uzun randevularınızı en güvenli randevularınız hâline getirir." },
    ],
    features: [sharedFeaturesTr.booking, sharedFeaturesTr.clients, sharedFeaturesTr.deposits, sharedFeaturesTr.reminders, sharedFeaturesTr.offers, sharedFeaturesTr.reviews],
    faqs: [
      { q: "Tam set ve dolgu için farklı süreler belirleyebilir miyim?", a: "Evet — her hizmetin kendi süresi ve fiyatı vardır, böylece takviminiz gerçeği yansıtır." },
      { q: "Alerji testlerini kaydedebilir miyim?", a: "Evet, alerji testi tarihleri ve alerji notları müşteri kayıtlarının içinde yer alır." },
    ],
    ctaHeadline: "Dolu setler, dolu takvim",
  }),
  "aesthetics-clinic-software": makePageTr({
    slug: "aesthetics-clinic-software",
    industryName: "estetik klinikleri",
    title: "Estetik Kliniği Yazılımı | İşletmeler için Turkan Abla",
    metaDescription: "Estetik klinikleri için randevu ve müşteri yönetimi — konsültasyon kayıtları, özen yükümlülüğü notları, kaporalar, paketler ve doğrulanmış değerlendirmeler.",
    heroHeadline: "Estetik için profesyonel randevu yönetimi",
    heroSub: "Müşteri bakım kayıtları, konsültasyon notları, kaporalar ve seans paketleri — kliniğinize yakışan profesyonel profille birlikte.",
    painPoints: [
      { title: "Özen yükümlülüğü kayıt ister", body: "Alerjiler, konsültasyon notları ve işlem geçmişi dosya dolabında değil, müşteri kaydında kalır." },
      { title: "Seans takibi", body: "Çok seanslı paketleri fırsat olarak satışa sunun, seansları ziyaret ziyaret düşün." },
      { title: "Her şey güvenle başlar", body: "Gerçekten tamamlanmış randevulardan gelen doğrulanmış değerlendirmeler, estetik müşterisinin aradığı güvenilirliği kurar." },
    ],
    features: [sharedFeaturesTr.booking, sharedFeaturesTr.clients, sharedFeaturesTr.deposits, { icon: "repeat", title: "Seans paketleri", body: "İşlem paketlerini peşin satışa sunun, seansları tek tek düşün." }, sharedFeaturesTr.reviews, sharedFeaturesTr.payouts],
    faqs: [
      { q: "Seans paketlerini takip edebilir miyim?", a: "Evet — paket fırsatları bir seans sayısı içerir ve kullanımlar kupon bazında takip edilir." },
      { q: "Müşteri verileri güvenli mi?", a: "Müşteri kayıtları yalnızca sizin işletme hesabınıza tanımlıdır ve Birleşik Krallık GDPR beklentileriyle uyumlu, sıkı güvenlik kurallarıyla korunur." },
    ],
    ctaHeadline: "Kliniğinizi güvenle yönetin",
  }),
  "laser-clinic-software": makePageTr({
    slug: "laser-clinic-software",
    industryName: "lazer klinikleri",
    title: "Lazer Kliniği Yazılımı | İşletmeler için Turkan Abla",
    metaDescription: "Lazer epilasyon klinikleri için randevu yazılımı — seans paketleri, alerji testi kayıtları, hatırlatmalar ve kaporalar.",
    heroHeadline: "Lazer kliniği randevuları, seans seans",
    heroSub: "Seans paketlerini satışa sunun, alerji testi kayıtlarını tutun ve bir sonraki seansın zamanı geldiğinde müşteriyi hatırlatın.",
    painPoints: [
      { title: "Paket satılıyor, seans kayboluyor", body: "Seans sayılı paket fırsatları ve kupon kullanımı, her müşterinin kaç seansı kaldığını net gösterir." },
      { title: "Alerji testi pazarlık konusu değildir", body: "Müşteri kartındaki alerji testi tarihleri her işlemi kurallara uygun tutar." },
      { title: "Kaçan seanslar sonucu bozar", body: "Otomatik hatırlatmalar müşterileri tedavi planının gerektirdiği programda tutar." },
    ],
    features: [sharedFeaturesTr.booking, { icon: "repeat", title: "Seans paketleri", body: "6 veya 8 seanslık paketleri satışa sunun, her ziyarette bir seans düşün." }, sharedFeaturesTr.clients, sharedFeaturesTr.reminders, sharedFeaturesTr.deposits, sharedFeaturesTr.payouts],
    faqs: [
      { q: "6 seanslık paket satabilir miyim?", a: "Evet — seans sayısı olan bir paket fırsatı oluşturun; paket bitene kadar her kullanım kaydedilir." },
      { q: "Alerji testini zorunlu tutabilir miyim?", a: "Alerji testi tarihleri müşteri bazında kaydedilir, böylece ekibiniz işlemden önce kontrol edebilir." },
    ],
    ctaHeadline: "Her paket tamamlansın, her koltuk dolsun",
  }),
  "mobile-beautician-software": makePageTr({
    slug: "mobile-beautician-software",
    industryName: "gezici güzellik uzmanları",
    title: "Gezici Güzellik Uzmanı Yazılımı | İşletmeler için Turkan Abla",
    metaDescription: "Gezici güzellik uzmanları için randevu yazılımı — hizmet yarıçapı, yol dostu planlama, kaporalar ve doğrudan ödeme aktarımı.",
    heroHeadline: "Hareket hâlinde güzellik, otomatik randevular",
    heroSub: "Hizmet yarıçapınızı belirleyin, müşteriler yolculuğunuza göre randevu alsın ve ödemeniz doğrudan size gelsin — gün sizi nereye götürürse götürsün.",
    painPoints: [
      { title: "Şehrin öbür ucundan gelen talepler", body: "Hizmet yarıçapı sayesinde sizi yalnızca gerçekten ulaşabileceğiniz müşteriler bulur ve randevu alır." },
      { title: "Yol payı olmayan arka arkaya randevular", body: "Gerçekçi hizmet süreleri programınızı sürülebilir tutar." },
      { title: "Kapıda ödeme peşinde koşmak", body: "Kapora ve çevrimiçi ödeme, kapıda para konuşmasını baştan ortadan kaldırır." },
    ],
    features: [sharedFeaturesTr.mobile, sharedFeaturesTr.booking, sharedFeaturesTr.deposits, sharedFeaturesTr.reminders, sharedFeaturesTr.payouts, sharedFeaturesTr.reviews],
    faqs: [
      { q: "Müşteriler bölgelerine gelip gelmediğimi nasıl bilir?", a: "Profiliniz merkez konumunuzu ve hizmet yarıçapınızı gösterir; pazar yeri sizi bu alandaki müşterilerle eşleştirir." },
      { q: "Hem evden çalışıp hem gidebilir miyim?", a: "Evet — her hizmet için yerinde, gezici ya da her iki hizmet biçimini sunabilirsiniz." },
    ],
    ctaHeadline: "Ajandanızı yola çıkarın",
  }),
  "home-salon-software": makePageTr({
    slug: "home-salon-software",
    industryName: "ev salonları",
    title: "Ev Salonu Yazılımı | İşletmeler için Turkan Abla",
    metaDescription: "Evde hizmet veren salonlar için randevu yazılımı — profesyonel herkese açık profil, adres görünürlüğü denetimi, anlık randevu ve hatırlatmalar.",
    heroHeadline: "Cadde salonu gibi randevu kabul eden bir ev salonu",
    heroSub: "Profesyonel bir profil, anlık randevu ve otomatik hatırlatmalar — adresinizin ne zaman paylaşılacağı tamamen sizin kontrolünüzde.",
    painPoints: [
      { title: "Evden profesyonel görünmek", body: "Hizmetleri, fotoğrafları ve doğrulanmış değerlendirmeleri olan özenli bir profil sizi her salonla aynı seviyeye getirir." },
      { title: "Gizlilik önemlidir", body: "Adresinizin yayımlanıp yayımlanmayacağına siz karar verirsiniz — müşteriler önce randevu alır, ayrıntıları sonra öğrenir." },
      { title: "Kulaktan kulağa yayılmanın bir sınırı var", body: "Pazar yeri, bölgenizde arama yapan müşterilere ev salonunuzu tanıtır." },
    ],
    features: [sharedFeaturesTr.booking, { icon: "shield", title: "Adres gizliliği", body: "Adresinizin herkese açık görünüp görünmeyeceğine siz karar verin — kontrol sizde." }, sharedFeaturesTr.reminders, sharedFeaturesTr.clients, sharedFeaturesTr.offers, sharedFeaturesTr.reviews],
    faqs: [
      { q: "Ev adresimi göstermek zorunda mıyım?", a: "Hayır — adres yayımlama, kurulum sırasında ve profilinizde sizin kontrol ettiğiniz bir ayardır." },
      { q: "Ücretsiz başlayabilir miyim?", a: START_FREE_TR },
    ],
    ctaHeadline: "Evden, profesyonel randevular",
  }),
  "massage-booking-software": makePageTr({
    slug: "massage-booking-software",
    industryName: "masaj terapistleri",
    title: "Masaj Randevu Yazılımı | İşletmeler için Turkan Abla",
    metaDescription: "Masaj terapistleri için randevu yazılımı — işlem süreleri, müşteri sağlık notları, paketler ve otomatik hatırlatmalar.",
    heroHeadline: "Düğümsüz masaj randevuları",
    heroSub: "Doğru işlem süreleri, müşteri sağlık notları, seans paketleri ve hatırlatmalar — siz işinize odaklanın.",
    painPoints: [
      { title: "Ara süreler sıkışıyor", body: "İşlem başına gerçek süreleri belirleyin, müşteriler arasında toparlanacak vaktiniz olsun." },
      { title: "Sağlık notları önemlidir", body: "Müşteri kayıtları hassasiyetleri ve tercihleri ekibinizin görebileceği yerde tutar." },
      { title: "Tek seferlik ziyaretler", body: "Seans paketleri ve tekrar randevu hatırlatmaları tek seansları programa dönüştürür." },
    ],
    features: [sharedFeaturesTr.booking, sharedFeaturesTr.clients, { icon: "repeat", title: "Seans paketleri", body: "Seans bloklarını paket olarak satışa sunun, ziyaret ziyaret düşün." }, sharedFeaturesTr.reminders, sharedFeaturesTr.offers, sharedFeaturesTr.payouts],
    faqs: [
      { q: "60 ve 90 dakikalık seçenekler sunabilir miyim?", a: "Evet — her hizmet çeşidinin kendi süresi ve fiyatı vardır." },
      { q: "Müşteriler düzenli seans alabilir mi?", a: "Müşteriler panellerinden kolayca tekrar randevu alır ve hatırlatma e-postaları bir sonraki ziyareti anımsatır." },
    ],
    ctaHeadline: "Masanız dolsun, elleriniz korunsun",
  }),
  "tattoo-studio-software": makePageTr({
    slug: "tattoo-studio-software",
    industryName: "dövme stüdyoları",
    title: "Dövme Stüdyosu Yazılımı | İşletmeler için Turkan Abla",
    metaDescription: "Dövme stüdyoları için randevu yazılımı — konsültasyon randevuları, uzun seansları koruyan kaporalar, sanatçı programları ve müşteri kayıtları.",
    heroHeadline: "Zanaata saygı duyan stüdyo randevuları",
    heroSub: "Konsültasyonlar, uzun seanslar için kapora, sanatçı bazlı programlar ve müşteri kayıtları — mesaj kargaşası olmadan.",
    painPoints: [
      { title: "Tam günlük seanslarda gelmeyen müşteri", body: "Kendi koşullarınızla alınan kapora, siz daha ilk çizgiyi çizmeden müşteriyi bağlar." },
      { title: "Her sanatçının düzeni farklıdır", body: "Sanatçı bazında ayrı programlar ve hizmet atamaları stüdyoyu düzende tutar." },
      { title: "Talepler her yere dağılmış", body: "Tek bir randevu bağlantısı mesajların, e-postaların ve masaya bırakılan not kâğıtlarının yerini alır." },
    ],
    features: [sharedFeaturesTr.booking, sharedFeaturesTr.deposits, sharedFeaturesTr.staff, sharedFeaturesTr.clients, sharedFeaturesTr.reviews, sharedFeaturesTr.payouts],
    faqs: [
      { q: "Konsültasyon randevularını ayrı alabilir miyim?", a: "Evet — konsültasyonu kendi süresi ve fiyatı (ya da ücretsiz) olan ayrı bir hizmet olarak ekleyin." },
      { q: "Her sanatçı kendi ajandasını yönetebilir mi?", a: "Evet, sanatçıların kendi girişi ve takvimi olur; stüdyo yönetimi ise genel görünümü korur." },
    ],
    ctaHeadline: "Kararlı müşterilerle çalışın, gelmeyenlerle uğraşmayın",
  }),
  "piercing-studio-software": makePageTr({
    slug: "piercing-studio-software",
    industryName: "piercing stüdyoları",
    title: "Piercing Stüdyosu Yazılımı | İşletmeler için Turkan Abla",
    metaDescription: "Piercing stüdyoları için randevu yazılımı — randevusuz gelenlere uygun planlama, bakım notlarına hazır müşteri kayıtları, kaporalar ve doğrulanmış değerlendirmeler.",
    heroHeadline: "Piercing randevuları, hızlı ve basit",
    heroSub: "Kısa randevular, randevusuz gelenlere destek, bakım notlarına hazır müşteri kayıtları ve ilk kez gelenleri rahatlatan değerlendirmeler.",
    painPoints: [
      { title: "Randevulu ve randevusuz akış karışıyor", body: "Elle eklenen randevular, randevusuz gelenleri çevrimiçi randevularla aynı canlı takvime yerleştirir." },
      { title: "Bakım soruları hiç bitmiyor", body: "Müşteri kaydındaki notlar ve takip e-postaları yönlendirmeyi tutarlı tutar." },
      { title: "İlk kez gelenlerin içi rahat olmalı", body: "Doğrulanmış değerlendirmeler ve profesyonel bir profil, kapıdan girmeden önce tedirginliği azaltır." },
    ],
    features: [sharedFeaturesTr.booking, sharedFeaturesTr.clients, sharedFeaturesTr.reviews, sharedFeaturesTr.reminders, sharedFeaturesTr.offers, sharedFeaturesTr.payouts],
    faqs: [
      { q: "Kısa randevular çalışır mı?", a: "Evet — hizmetler 5 dakika kadar kısa olabilir, böylece hızlı piercingler büyük saat dilimlerini kapatmaz." },
      { q: "18 yaş altı randevu alabilir mi?", a: "Hesap sahiplerinin 16 yaşında veya daha büyük olması gerekir; veli onayı için kendi stüdyo kurallarınızı belirleyip profilinizde gösterin." },
    ],
    ctaHeadline: "Profesyonel stüdyo, profesyonel randevular",
  }),
  "personal-trainer-software": makePageTr({
    slug: "personal-trainer-software",
    industryName: "kişisel antrenörler",
    title: "Kişisel Antrenör Randevu Yazılımı | İşletmeler için Turkan Abla",
    metaDescription: "Kişisel antrenörler için randevu yazılımı — seans planlama, paket randevular, müşteri gelişim notları ve doğrudan ödeme aktarımı.",
    heroHeadline: "Kendi kendine dolan antrenman seansları",
    heroSub: "Seans planlama, paket satışı, müşteri notları ve ödemeler — enerjiniz evrak işine değil müşterilerinize gitsin.",
    painPoints: [
      { title: "Mesajla program yapmak", body: "Müşteriler gerçek müsaitliğiniz içinde bağlantınızdan randevu alır ve erteler — sohbet geçmişini karıştırmak yok." },
      { title: "Güvene dayalı paket satışı", body: "10 seanslık paketleri satışa sunun ve her kullanımı takip edin." },
      { title: "İptaller ivmeyi kırar", body: "Hatırlatmalar ve iptal politikanız müşterileri istikrarlı tutar." },
    ],
    features: [sharedFeaturesTr.booking, { icon: "repeat", title: "Seans paketleri", body: "Seans paketlerini peşin satışa sunun, her antrenmanda bir seans düşün." }, sharedFeaturesTr.clients, sharedFeaturesTr.reminders, sharedFeaturesTr.mobile, sharedFeaturesTr.payouts],
    faqs: [
      { q: "Müşterilerle evde, salonda ve çevrimiçi çalışabilir miyim?", a: "Evet — her hizmet için yerinde, gezici ve çevrimiçi hizmet biçimlerini ayrı ayrı belirleyebilirsiniz." },
      { q: "Seans paketi satabilir miyim?", a: "Evet, paket fırsatları bir seans sayısı taşır ve seans seans kullanılır." },
    ],
    ctaHeadline: "Daha çok tekrar, daha az evrak",
  }),
};

/**
 * The English record, kept as the default export shape for anything that just
 * needs slugs and industry names (the /business SEO grid, sitemap.ts).
 */
export const industryPages: Record<string, IndustryPageContent> = industryPagesEn;

export function industryPagesFor(locale: Locale): Record<string, IndustryPageContent> {
  return locale === "tr" ? industryPagesTr : industryPagesEn;
}

/** The single lookup every industry route and its metadata goes through. */
export function getIndustryPage(slug: string, locale: Locale): IndustryPageContent | undefined {
  return industryPagesFor(locale)[slug] ?? industryPagesEn[slug];
}

export const INDUSTRY_SLUGS = Object.keys(industryPagesEn);

// Second-level /business/* segments that belong to the marketing site (used by
// the Navbar to distinguish marketing pages from /business/{id} profiles).
export const MARKETING_SEGMENTS = new Set<string>(["login", "features", ...INDUSTRY_SLUGS]);
