/**
 * The words a customer sees when she completes something: the small thank-you
 * pill and the bigger milestone moments (see src/lib/delight.ts for which is
 * which, and src/context/DelightContext.tsx for how they are shown).
 *
 * KEYS: `<moment>.<n>` for a small or neutral moment, and `<moment>.<n>.title`
 * plus `<moment>.<n>.body` for a big one. `<n>` runs 1..variants, where
 * `variants` is the number declared for the moment in DELIGHT_MOMENTS. The app
 * rotates through them so the same action never reads like a recording.
 *
 * ---------------------------------------------------------------------------
 * TONE - read before adding or editing a line. tests/delight.test.mjs checks
 * the mechanical parts (lengths, one emoji, the banned words).
 * ---------------------------------------------------------------------------
 * Warm, elegant and encouraging, like a stylish friend. Never patronising,
 * childish or flirtatious, and never about appearance: we congratulate what
 * she DID ("Lovely choice"), not how she will look ("you'll look amazing").
 *  - Short: a small line is at most 8 words; a big title at most 5 words and
 *    its body at most 12.
 *  - At most ONE emoji per moment (title and body together), from the brand's
 *    small set: ✨ 💛 🤍.
 *  - No "babe", "hun", "queen", "girl boss", "gorgeous" or similar.
 *  - Warm rather than gendered: a man who uses the site reads the same lines.
 *    Turkish has no grammatical gender, so this only needs care in word choice
 *    ("hanımefendi", "güzelim" and the like are out).
 *  - A cancellation is `neutral`: kind, plain, no emoji, no celebration.
 *
 * Turkish is written as Turkish, not translated line by line, in the formal
 * "siz" register (see the style rules in ../t.ts). Glossary reminders:
 * booking = randevu, reschedule = "yeni saate al / güncelle" (never "ertele": she may move it earlier), review = değerlendirme, job request
 * = talep, quote = teklif, voucher = kupon, gift card = hediye kartı.
 */

import type { Messages, TrOf } from "../t.ts";

const en = {
  // Controls
  "dismiss": "Close",
  "action.viewBookings": "View my bookings",

  // ---- Account and onboarding ---------------------------------------------
  "account_created.1": "Welcome in ✨",
  "account_created.2": "Lovely to have you here",
  "account_created.3": "Your account is ready 🤍",

  "onboarding_about.1": "Lovely to meet you ✨",
  "onboarding_about.2": "So nice to meet you",
  "onboarding_about.3": "Thank you, all noted 🤍",

  "onboarding_services.1": "Lovely choices ✨",
  "onboarding_services.2": "Great taste",
  "onboarding_services.3": "Noted, with pleasure 🤍",

  "onboarding_location.1": "Perfect, we’ll look nearby",
  "onboarding_location.2": "Got it, staying close to you 🤍",
  "onboarding_location.3": "Lovely, nearly there ✨",

  "onboarding_finished.1.title": "You’re all set",
  "onboarding_finished.1.body": "Now let’s find something lovely for you.",
  "onboarding_finished.2.title": "Beautifully done",
  "onboarding_finished.2.body": "Everything is in place for your first appointment.",
  "onboarding_finished.3.title": "Welcome to Turkan Abla",
  "onboarding_finished.3.body": "We’re so glad you’re here ✨",

  // ---- Bookings -----------------------------------------------------------
  "first_booking.1.title": "Your first booking 💛",
  "first_booking.1.body": "It’s in the diary. We hope you enjoy every minute.",
  "first_booking.2.title": "You’re all booked",
  "first_booking.2.body": "Your very first appointment is confirmed. Enjoy it ✨",
  "first_booking.3.title": "It’s in the diary ✨",
  "first_booking.3.body": "Your first appointment is confirmed. A little time just for you.",

  "booking_confirmed.1": "You’re all booked 💛",
  "booking_confirmed.2": "It’s in the diary ✨",
  "booking_confirmed.3": "Booked. Enjoy every minute",
  "booking_confirmed.4": "All set. Enjoy your visit 🤍",

  "booking_rescheduled.1": "All moved for you ✨",
  "booking_rescheduled.2": "New time, all sorted",
  "booking_rescheduled.3": "Your new time is saved 🤍",

  "booking_cancelled.1": "Your booking is cancelled. We’re here whenever you’re ready.",
  "booking_cancelled.2": "That’s cancelled for you. See you another time.",

  "waitlist_joined.1": "You’re on the list ✨",
  "waitlist_joined.2": "We’ll tell you when a slot opens",

  // ---- Reviews ------------------------------------------------------------
  "review_submitted.1": "Thank you, that means a lot",
  "review_submitted.2": "Thank you for sharing 🤍",
  "review_submitted.3": "Thank you for taking the time ✨",

  // ---- Job requests -------------------------------------------------------
  "job_posted.1.title": "Your request is live ✨",
  "job_posted.1.body": "Sit back. Professionals will send you their quotes.",
  "job_posted.2.title": "Beautifully done",
  "job_posted.2.body": "Your job is posted. Quotes will start arriving soon.",
  "job_posted.3.title": "Posted, and all yours",
  "job_posted.3.body": "We’ll let you know as soon as a quote comes in 🤍",

  "quote_accepted.1.title": "Lovely choice ✨",
  "quote_accepted.1.body": "Your quote is accepted and your appointment is booked.",
  "quote_accepted.2.title": "It’s a yes 💛",
  "quote_accepted.2.body": "All confirmed. Your appointment is in the diary.",
  "quote_accepted.3.title": "You’re all booked",
  "quote_accepted.3.body": "Quote accepted. We hope you enjoy every minute.",

  // ---- Purchases ----------------------------------------------------------
  "voucher_claimed.1": "It’s all yours ✨",
  "voucher_claimed.2": "Lovely choice, enjoy it",
  "voucher_claimed.3": "A treat to look forward to 💛",

  "gift_card_bought.1": "What a lovely gift 💛",
  "gift_card_bought.2": "A beautiful gesture ✨",
  "gift_card_bought.3": "Your gift is ready to give",

  "order_confirmed.1": "Order confirmed ✨",
  "order_confirmed.2": "Thank you for your order 🤍",

  // ---- Profile ------------------------------------------------------------
  "profile_updated.1": "All saved ✨",
  "profile_updated.2": "All up to date",
  "profile_updated.3": "Saved, thank you 🤍",

  "profile_photo_updated.1": "Your new photo is in ✨",
  "profile_photo_updated.2": "Photo updated, thank you 🤍",

  // ---- Sharing and loyalty ------------------------------------------------
  "referral_shared.1": "Link copied, ready to share 💛",
  "referral_shared.2": "Copied. Share it with someone lovely ✨",

  "points_earned.1": "+{points} points, well earned ✨",
  "points_earned.2": "{points} new points for you 💛",

  "birthday.1.title": "Happy birthday 💛",
  "birthday.1.body": "Wishing you a truly lovely day, from all of us.",
  "birthday.2.title": "It’s your day ✨",
  "birthday.2.body": "Happy birthday. We hope it is full of little treats.",
} as const;

const tr: TrOf<typeof en> = {
  // Controls
  "dismiss": "Kapat",
  "action.viewBookings": "Randevularımı gör",

  // ---- Account and onboarding ---------------------------------------------
  "account_created.1": "Hoş geldiniz ✨",
  "account_created.2": "Aramıza hoş geldiniz",
  "account_created.3": "Hesabınız hazır 🤍",

  "onboarding_about.1": "Tanıştığımıza çok sevindik ✨",
  "onboarding_about.2": "Çok memnun olduk",
  "onboarding_about.3": "Teşekkürler, not aldık 🤍",

  "onboarding_services.1": "Harika seçimler ✨",
  "onboarding_services.2": "Zevkiniz harika",
  "onboarding_services.3": "Memnuniyetle not aldık 🤍",

  "onboarding_location.1": "Harika, size yakın yerlere bakıyoruz",
  "onboarding_location.2": "Size yakın yerleri öne çıkaracağız 🤍",
  "onboarding_location.3": "Çok güzel, az kaldı ✨",

  "onboarding_finished.1.title": "Her şey hazır",
  "onboarding_finished.1.body": "Şimdi size güzel bir yer bulalım.",
  "onboarding_finished.2.title": "Harika, hazırsınız",
  "onboarding_finished.2.body": "İlk randevunuz için her şey yerli yerinde.",
  "onboarding_finished.3.title": "Turkan Abla’ya hoş geldiniz",
  "onboarding_finished.3.body": "Aramızda olmanıza çok sevindik ✨",

  // ---- Bookings -----------------------------------------------------------
  "first_booking.1.title": "İlk randevunuz hazır 💛",
  "first_booking.1.body": "Randevunuz kesinleşti. Her dakikasının tadını çıkarmanızı dileriz.",
  "first_booking.2.title": "Randevunuz alındı",
  "first_booking.2.body": "İlk randevunuz onaylandı. Keyfini çıkarın ✨",
  "first_booking.3.title": "Randevunuz kesinleşti ✨",
  "first_booking.3.body": "İlk randevunuz onaylandı. Kendinize ayırdığınız güzel bir zaman.",

  "booking_confirmed.1": "Randevunuz hazır 💛",
  "booking_confirmed.2": "Randevunuz kesinleşti ✨",
  "booking_confirmed.3": "Randevunuz alındı, keyfini çıkarın",
  "booking_confirmed.4": "Her şey tamam, keyifli bir randevu dileriz 🤍",

  "booking_rescheduled.1": "Randevunuz yeni saate alındı ✨",
  "booking_rescheduled.2": "Yeni saatiniz ayarlandı",
  "booking_rescheduled.3": "Randevunuz güncellendi 🤍",

  "booking_cancelled.1": "Randevunuz iptal edildi. Ne zaman isterseniz buradayız.",
  "booking_cancelled.2": "İptal işleminiz tamamlandı. Başka bir zaman görüşmek dileğiyle.",

  "waitlist_joined.1": "Bekleme listesine eklendiniz ✨",
  "waitlist_joined.2": "Yer açılınca size haber vereceğiz",

  // ---- Reviews ------------------------------------------------------------
  "review_submitted.1": "Çok teşekkür ederiz",
  "review_submitted.2": "Paylaştığınız için teşekkürler 🤍",
  "review_submitted.3": "Zaman ayırdığınız için teşekkürler ✨",

  // ---- Job requests -------------------------------------------------------
  "job_posted.1.title": "Talebiniz yayında ✨",
  "job_posted.1.body": "Arkanıza yaslanın. Uzmanlar tekliflerini size gönderecek.",
  "job_posted.2.title": "Talebiniz hazır",
  "job_posted.2.body": "Talebiniz yayınlandı. Teklifler yakında gelmeye başlar.",
  "job_posted.3.title": "Talebiniz yayınlandı",
  "job_posted.3.body": "Bir teklif gelir gelmez size haber vereceğiz 🤍",

  "quote_accepted.1.title": "Harika bir seçim ✨",
  "quote_accepted.1.body": "Teklifi kabul ettiniz, randevunuz oluşturuldu.",
  "quote_accepted.2.title": "Anlaştık 💛",
  "quote_accepted.2.body": "Her şey onaylandı. Randevunuz sizi bekliyor.",
  "quote_accepted.3.title": "Randevunuz hazır",
  "quote_accepted.3.body": "Teklif kabul edildi. Her dakikasının tadını çıkarmanızı dileriz.",

  // ---- Purchases ----------------------------------------------------------
  "voucher_claimed.1": "Artık sizin ✨",
  "voucher_claimed.2": "Harika bir seçim, güle güle kullanın",
  "voucher_claimed.3": "Kendinize güzel bir iyilik yaptınız 💛",

  "gift_card_bought.1": "Ne güzel bir hediye 💛",
  "gift_card_bought.2": "Çok ince bir düşünce ✨",
  "gift_card_bought.3": "Hediye kartınız hazır",

  "order_confirmed.1": "Siparişiniz alındı ✨",
  "order_confirmed.2": "Siparişiniz için teşekkürler 🤍",

  // ---- Profile ------------------------------------------------------------
  "profile_updated.1": "Kaydedildi ✨",
  "profile_updated.2": "Bilgileriniz güncellendi",
  "profile_updated.3": "Kaydettik, teşekkürler 🤍",

  "profile_photo_updated.1": "Yeni fotoğrafınız yüklendi ✨",
  "profile_photo_updated.2": "Fotoğrafınız güncellendi, teşekkürler 🤍",

  // ---- Sharing and loyalty ------------------------------------------------
  "referral_shared.1": "Bağlantı kopyalandı, paylaşmaya hazır 💛",
  "referral_shared.2": "Kopyalandı. Sevdiklerinizle paylaşın ✨",

  "points_earned.1": "+{points} puan, hak ettiniz ✨",
  "points_earned.2": "{points} yeni puanınız var 💛",

  "birthday.1.title": "İyi ki doğdunuz 💛",
  "birthday.1.body": "Hepimiz adına çok güzel bir gün geçirmenizi dileriz.",
  "birthday.2.title": "Bugün sizin gününüz ✨",
  "birthday.2.body": "Doğum gününüz kutlu olsun. Gününüz küçük mutluluklarla dolsun.",
};

export const delightMessages = { en, tr } satisfies Messages<typeof en>;
