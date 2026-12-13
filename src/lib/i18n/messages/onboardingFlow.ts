/**
 * Customer onboarding: the step header, the Back / Skip / Continue bar and the
 * finish screen (src/components/onboarding/*).
 *
 * Kept apart from customer.ts on purpose - the field labels and errors of the
 * wizard still live there, and this file holds only what the step-by-step
 * shell added, so the two can be edited without stepping on each other.
 *
 * Plain words throughout: a first-time customer should understand every label
 * without having seen the site before. Read the style rules in ../t.ts before
 * adding a Turkish value (formal "siz"; no case suffix on a placeholder).
 */

import type { Messages, TrOf } from "../t.ts";

const en = {
  // ---- Header and progress --------------------------------------------------
  "flow.pageTitle": "Set up your profile",
  "flow.stepOf": "Step {step} of {total}",
  "flow.progressLabel": "Your progress",
  "flow.stepDone": "done",
  "flow.stepCurrent": "current step",
  "flow.step1.name": "About you",
  "flow.step2.name": "What you love",
  "flow.step3.name": "Where you are",
  "flow.step4.name": "Finishing touches",

  // ---- Step copy that changed with the new order ------------------------------
  "flow.step3.title": "Where should we look?",
  "flow.step3.subtitle": "Tell us your city and we’ll show you places nearby. Area and postcode are optional.",
  "flow.step3.where": "And where would you like your appointment?",
  "flow.step3.whereHint": "Choose any that suit you.",
  "flow.step4.title": "A few finishing touches",
  "flow.step4.subtitle": "All optional. Tell us what makes an appointment easy for you.",
  "flow.step4.times": "When suits you best?",
  "flow.step4.languages": "Which languages are you comfortable in?",
  "flow.step4.news": "Would you like our offers and news?",

  // ---- Actions ----------------------------------------------------------------
  "flow.quickFinish": "Save and finish",
  "flow.photo": "Profile picture (optional)",
  "flow.more": "Add preferences",
  "flow.loadError": "We couldn’t load your profile. Try again before editing.",
  "flow.retry": "Try again",
  "flow.skip": "Skip",
  "flow.savedNote": "Your answers are saved as you go. You can change them any time in Profile and Settings.",

  // ---- Finish screen ----------------------------------------------------------
  "finish.eyebrow": "You’re all set",
  "finish.titleNamed": "Welcome, {name}",
  "finish.title": "Welcome to Turkan Abla",
  "finish.body": "Here is what we found from what you told us.",
  "finish.bodyBooking": "Your profile is saved. Your booking is waiting for you.",
  "finish.basedOn": "Based on",
  "finish.picks": "Your first picks",
  "finish.picksIn": "Your first picks in {city}",
  "finish.loading": "Finding places you might love…",
  "finish.match": "{percent}% match",
  "finish.view": "View and book",
  "finish.empty.title": "New places join every week",
  "finish.empty.body": "Browse everything near you now, or tell salons what you need and let them come to you.",
  "finish.cta.find": "Find an appointment",
  "finish.cta.postJob": "Post a job",
  "finish.cta.postJobHint": "Tell salons what you need and they send you quotes.",
  "finish.cta.booking": "Finish my booking",
  "finish.cta.account": "Go to my account",
  "finish.cta.job": "Finish my request",
  "finish.bookingNote": "Taking you back to your booking in a moment…",
} as const;

const tr: TrOf<typeof en> = {
  // ---- Header and progress --------------------------------------------------
  "flow.pageTitle": "Profilinizi oluşturun",
  "flow.stepOf": "Adım {step}/{total}",
  "flow.progressLabel": "İlerlemeniz",
  "flow.stepDone": "tamamlandı",
  "flow.stepCurrent": "şu anki adım",
  "flow.step1.name": "Sizi tanıyalım",
  "flow.step2.name": "Sevdikleriniz",
  "flow.step3.name": "Bulunduğunuz yer",
  "flow.step4.name": "Son dokunuşlar",

  // ---- Step copy that changed with the new order ------------------------------
  "flow.step3.title": "Nereye bakalım?",
  "flow.step3.subtitle": "Şehrinizi söyleyin, size yakın yerleri gösterelim. Semt ve posta kodu isteğe bağlıdır.",
  "flow.step3.where": "Randevunuz nerede olsun?",
  "flow.step3.whereHint": "Size uyanların hepsini seçebilirsiniz.",
  "flow.step4.title": "Son birkaç dokunuş",
  "flow.step4.subtitle": "Hepsi isteğe bağlı. Randevunuzu sizin için kolaylaştıran ayrıntıları paylaşın.",
  "flow.step4.times": "Size en uygun zaman hangisi?",
  "flow.step4.languages": "Hangi dillerde rahat edersiniz?",
  "flow.step4.news": "Fırsat ve yeniliklerden haberdar olmak ister misiniz?",

  // ---- Actions ----------------------------------------------------------------
  "flow.quickFinish": "Kaydet ve bitir",
  "flow.photo": "Profil fotoğrafı (isteğe bağlı)",
  "flow.more": "Tercihlerimi ekle",
  "flow.loadError": "Profiliniz yüklenemedi. Düzenlemeden önce tekrar deneyin.",
  "flow.retry": "Tekrar dene",
  "flow.skip": "Geç",
  "flow.savedNote": "Yanıtlarınız ilerledikçe kaydedilir. Dilediğiniz zaman Profil ve Ayarlar bölümünden değiştirebilirsiniz.",

  // ---- Finish screen ----------------------------------------------------------
  "finish.eyebrow": "Her şey hazır",
  "finish.titleNamed": "Hoş geldiniz, {name}",
  "finish.title": "Turkan Abla’ya hoş geldiniz",
  "finish.body": "Bize anlattıklarınıza göre sizin için bulduklarımız burada.",
  "finish.bodyBooking": "Profiliniz kaydedildi. Randevunuz sizi bekliyor.",
  "finish.basedOn": "Seçimleriniz",
  "finish.picks": "Sizin için ilk seçtiklerimiz",
  "finish.picksIn": "{city} için ilk seçtiklerimiz",
  "finish.loading": "Seveceğiniz yerleri arıyoruz…",
  "finish.match": "%{percent} uyum",
  "finish.view": "İncele ve randevu al",
  "finish.empty.title": "Her hafta yeni yerler katılıyor",
  "finish.empty.body": "Yakınınızdaki tüm yerlere şimdi göz atın ya da ne istediğinizi yazın, işletmeler size gelsin.",
  "finish.cta.find": "Randevu bul",
  "finish.cta.postJob": "Talep oluştur",
  "finish.cta.postJobHint": "Ne istediğinizi yazın, işletmeler size teklif göndersin.",
  "finish.cta.booking": "Randevumu tamamla",
  "finish.cta.account": "Hesabıma git",
  "finish.cta.job": "Talebimi tamamla",
  "finish.bookingNote": "Birazdan randevunuza geri dönüyorsunuz…",
};

export const onboardingFlowMessages = { en, tr } satisfies Messages<typeof en>;
