/**
 * Quiet-time growth features, both sides of the marketplace:
 *
 *   digest.*  - the weekly "quiet-time deals near you" email a customer gets
 *               (src/emails/QuietDealsDigestEmail.tsx, api/cron/quiet-deals).
 *               Same register as emails.ts: calm, precise, no exclamation
 *               marks, no emoji.
 *   insight.* - the "Quiet hours" card on the business dashboard overview
 *               (src/components/QuietHoursInsight.tsx).
 *   day.*     - weekday names keyed by the ENGLISH stored value, so a rule's
 *               `days` (always English) can be rendered in either language.
 *
 * Own file rather than emails.ts / dashboard.ts so this feature's copy can be
 * reviewed (and reverted) as one unit. Read the style rules in ../t.ts before
 * adding a Turkish value - note "{business}" never carries a case suffix.
 */

import type { Messages, TrOf } from "../t.ts";

const en = {
  // ---- weekday names (stored values are English)
  "day.Monday": "Mon",
  "day.Tuesday": "Tue",
  "day.Wednesday": "Wed",
  "day.Thursday": "Thu",
  "day.Friday": "Fri",
  "day.Saturday": "Sat",
  "day.Sunday": "Sun",
  "dayLong.Monday": "Monday",
  "dayLong.Tuesday": "Tuesday",
  "dayLong.Wednesday": "Wednesday",
  "dayLong.Thursday": "Thursday",
  "dayLong.Friday": "Friday",
  "dayLong.Saturday": "Saturday",
  "dayLong.Sunday": "Sunday",
  "day.weekdays": "Mon–Fri",
  "day.everyDay": "Every day",

  // ---- customer digest email
  "digest.subject": { one: "A quiet-time deal near you this week", other: "{count} quiet-time deals near you this week" },
  "digest.preview": "Lower prices at quieter hours, matched to the times you prefer",
  "digest.eyebrow": "QUIET-TIME DEALS",
  "digest.heading": "Lower prices at\nthe times you prefer",
  "digest.greeting": "Hello {name},",
  "digest.defaultName": "there",
  "digest.intro":
    "These businesses in {city} offer a discount at quiet times that match the times you told us suit you. The discount is applied automatically when you book one of these times.",
  "digest.upTo": "Up to {percent}% off",
  "digest.ruleLine": "{percent}% off · {days}, {start}–{end}",
  "digest.services": "For: {services}",
  "digest.cta": "View times and book",
  "digest.browseAll": "See all quiet-time deals",
  "digest.why":
    "You are receiving this because you agreed to marketing emails from Turkan Abla. We send this at most once a week, and only when there is something that matches your preferences.",
  "digest.preferences": "Change your preferences",
  "digest.unsubscribe": "Unsubscribe",
  "digest.footerTagline": "Find Turkish-speaking beauty professionals anywhere",

  // ---- business dashboard insight card
  "insight.title": "Quiet hours this week",
  "insight.subtitle": "Your emptiest opening hours over the next 7 days, from your opening hours and existing bookings.",
  "insight.windowRange": "{start}–{end}",
  "insight.free": "No bookings",
  "insight.quiet": "{percent}% booked",
  "insight.covered": "Already {percent}% off",
  "insight.percentLabel": "Discount",
  "insight.offer": "Offer {percent}% off these hours",
  "insight.saving": "Saving…",
  "insight.saved": "Done. {percent}% off now applies to these hours every week. Customers see it when they book.",
  "insight.allCovered": "These hours already have a quiet-time discount.",
  "insight.error": "We could not save the discount. Please try again.",
  "insight.signIn": "Please sign in again to save this discount.",
  "insight.tooMany": "You already have {max} quiet-time discounts. Remove one in Profile first.",
  "insight.ruleLabel": "Quiet hours",
  "insight.recurringNote": "Quiet-time discounts repeat every week on the same days and hours.",
  "insight.needBookings": "Nothing is booked in the next 7 days yet, so every hour is free. A discount now would cover your whole week. We will suggest hours once your bookings show which ones stay empty. You can still add a quiet-time discount yourself in Profile.",
  "insight.empty.noHoursTitle": "Add your opening hours",
  "insight.empty.noHours": "Once your opening hours are set in Profile, we will show your quietest hours here and help you fill them.",
  "insight.empty.busyTitle": "You are well booked",
  "insight.empty.busy": "There are no quiet stretches in your opening hours over the next 7 days. Nice work.",
  "insight.loading": "Working out your quiet hours…",
} as const;

const tr: TrOf<typeof en> = {
  "day.Monday": "Pzt",
  "day.Tuesday": "Sal",
  "day.Wednesday": "Çar",
  "day.Thursday": "Per",
  "day.Friday": "Cum",
  "day.Saturday": "Cmt",
  "day.Sunday": "Paz",
  "dayLong.Monday": "Pazartesi",
  "dayLong.Tuesday": "Salı",
  "dayLong.Wednesday": "Çarşamba",
  "dayLong.Thursday": "Perşembe",
  "dayLong.Friday": "Cuma",
  "dayLong.Saturday": "Cumartesi",
  "dayLong.Sunday": "Pazar",
  "day.weekdays": "Pzt–Cum",
  "day.everyDay": "Her gün",

  "digest.subject": { one: "Bu hafta yakınınızda bir sakin saat fırsatı", other: "Bu hafta yakınınızda {count} sakin saat fırsatı" },
  "digest.preview": "Daha sakin saatlerde daha uygun fiyatlar, tercih ettiğiniz zamanlara göre seçildi",
  "digest.eyebrow": "SAKİN SAAT FIRSATLARI",
  "digest.heading": "Tercih ettiğiniz saatlerde\ndaha uygun fiyatlar",
  "digest.greeting": "Merhaba {name},",
  "digest.defaultName": "değerli müşterimiz",
  "digest.intro":
    "{city} bölgesindeki bu işletmeler, sakin saatlerinde indirim sunuyor ve bu saatler size uygun dediğiniz zamanlara denk geliyor. Bu saatlerden birine randevu aldığınızda indirim otomatik olarak uygulanır.",
  "digest.upTo": "En fazla %{percent} indirim",
  "digest.ruleLine": "%{percent} indirim · {days}, {start}–{end}",
  "digest.services": "Hizmetler: {services}",
  "digest.cta": "Saatleri gör ve randevu al",
  "digest.browseAll": "Tüm sakin saat fırsatlarını gör",
  "digest.why":
    "Bu e-postayı Turkan Abla pazarlama e-postalarını kabul ettiğiniz için alıyorsunuz. Bu e-postayı haftada en fazla bir kez ve yalnızca tercihlerinize uyan bir fırsat olduğunda göndeririz.",
  "digest.preferences": "Tercihlerinizi değiştirin",
  "digest.unsubscribe": "Abonelikten çık",
  "digest.footerTagline": "Dünyanın her yerinde Türkçe konuşan güzellik uzmanlarını bulun",

  "insight.title": "Bu haftanın sakin saatleri",
  "insight.subtitle": "Çalışma saatleriniz ve mevcut randevularınıza göre önümüzdeki 7 günün en boş saatleri.",
  "insight.windowRange": "{start}–{end}",
  "insight.free": "Randevu yok",
  "insight.quiet": "%{percent} dolu",
  "insight.covered": "Zaten %{percent} indirimli",
  "insight.percentLabel": "İndirim",
  "insight.offer": "Bu saatlerde %{percent} indirim sun",
  "insight.saving": "Kaydediliyor…",
  "insight.saved": "Tamamlandı — bu saatlerde her hafta %{percent} indirim uygulanacak. Müşteriler randevu alırken görür.",
  "insight.allCovered": "Bu saatlerde zaten bir sakin saat indirimi var.",
  "insight.error": "İndirim kaydedilemedi. Lütfen tekrar deneyin.",
  "insight.signIn": "Bu indirimi kaydetmek için lütfen tekrar giriş yapın.",
  "insight.tooMany": "Zaten {max} sakin saat indiriminiz var. Önce Profil sekmesinden birini kaldırın.",
  "insight.ruleLabel": "Sakin saatler",
  "insight.recurringNote": "Sakin saat indirimleri her hafta aynı gün ve saatlerde tekrarlanır.",
  "insight.needBookings": "Önümüzdeki 7 gün için henüz randevu yok, yani tüm saatleriniz boş. Şimdi yapılacak bir indirim bütün haftanızı kapsar. Randevularınız hangi saatlerin boş kaldığını gösterince size saat önereceğiz. Sakin saat indirimini Profil sekmesinden yine de kendiniz ekleyebilirsiniz.",
  "insight.empty.noHoursTitle": "Çalışma saatlerinizi ekleyin",
  "insight.empty.noHours": "Çalışma saatlerinizi Profil sekmesinde belirlediğinizde en sakin saatlerinizi burada gösterip doldurmanıza yardımcı olacağız.",
  "insight.empty.busyTitle": "Randevularınız dolu",
  "insight.empty.busy": "Önümüzdeki 7 gün içinde çalışma saatlerinizde sakin bir aralık yok. Tebrikler.",
  "insight.loading": "Sakin saatleriniz hesaplanıyor…",
};

export const quietDealsMessages: Messages<typeof en> = { en, tr };
export type QuietDealsKey = keyof typeof en;
