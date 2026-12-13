/**
 * Payouts tab (src/components/PayoutsTab.tsx), its Overview nudge
 * (src/components/PayoutsNudge.tsx) and the Settings and Billing link card.
 *
 * There is no commission (owner decision, 5 Dec 2026): card payments go to
 * the business's own Stripe account in full. Never write a rate here.
 *
 * Nothing here promises a payout date: Stripe sets the schedule per country
 * and account, and the owner sees it in their Stripe dashboard.
 */

import type { Messages, TrOf } from "../t.ts";

const en = {
  // ---- Setup status card
  "payoutsTab.setup.title": "Get paid online",
  "payoutsTab.setup.subtitle":
    "Customers can pay online when they book. Stripe pays the money into your bank account on your payout schedule.",
  "payoutsTab.setup.stepsLabel": "Setup steps",
  "payoutsTab.step1.title": "Connect your bank with Stripe",
  "payoutsTab.step1.body": "Fill in a short form on Stripe’s secure site.",
  "payoutsTab.step2.title": "Stripe verifies your details",
  "payoutsTab.step2.body": "Stripe checks your ID and bank account. It may ask for one more thing.",
  "payoutsTab.step3.title": "Ready to take online payments",
  "payoutsTab.step3.body": "Customers can pay when they book, and Stripe pays you out to your bank.",
  "payoutsTab.step.done": "Done",
  "payoutsTab.step.current": "Now",

  "payoutsTab.ownKeysInUse.title": "Not needed — your own Stripe keys are in use",
  "payoutsTab.ownKeysInUse.body": "Card payments go to your own Stripe account through the keys above. You only need Stripe Connect if you remove them.",
  "payoutsTab.state.not_started.title": "Not set up yet",
  "payoutsTab.state.not_started.body":
    "Customers can only pay in person until you connect your bank with Stripe.",
  "payoutsTab.state.details_pending.title": "Details not finished",
  "payoutsTab.state.details_pending.body":
    "You started with Stripe but have not finished the form. Carry on where you left off.",
  "payoutsTab.state.verifying.title": "Stripe is checking your details",
  "payoutsTab.state.verifying.body":
    "Nothing more is needed from you right now. This page updates when Stripe is done.",
  "payoutsTab.state.restricted.title": "Stripe needs a bit more from you",
  "payoutsTab.state.restricted.body":
    "Online payments are paused until Stripe has everything. Open Stripe to finish.",
  "payoutsTab.state.charges_enabled.title": "Online payments are on",
  "payoutsTab.state.charges_enabled.body":
    "Customers can pay online. Stripe is still setting up payouts to your bank, so money is held safely until it is ready.",
  "payoutsTab.state.charges_enabled.dueBody":
    "Customers can pay online, but Stripe needs more from you before it can pay out to your bank. Until then your money stays in your Stripe balance.",
  "payoutsTab.state.payouts_enabled.title": "All set: payments and payouts are on",
  "payoutsTab.state.payouts_enabled.body":
    "Customers can pay online and Stripe pays you out to your bank on your payout schedule.",

  "payoutsTab.due.title": "What Stripe still needs",
  "payoutsTab.due.identity": "Proof of identity (photo ID, date of birth or address)",
  "payoutsTab.due.bank": "Your bank account details",
  "payoutsTab.due.business": "Business details (name, address, website or type of business)",
  "payoutsTab.due.other": "Another detail Stripe will show you when you open it",

  "payoutsTab.cta.connect": "Connect your bank with Stripe",
  "payoutsTab.cta.continue": "Continue with Stripe",
  "payoutsTab.cta.fix": "Give Stripe what it needs",
  "payoutsTab.cta.refresh": "Refresh status",
  "payoutsTab.cta.dashboard": "View payouts in Stripe",
  "payoutsTab.cta.dashboardHint": "Opens in a new tab. See your balance, payout schedule and every payout to your bank.",
  "payoutsTab.cta.opening": "Opening…",

  "payoutsTab.ask.title": "What Stripe will ask for",
  "payoutsTab.ask.id": "Photo ID for you, as the owner (passport or driving licence).",
  "payoutsTab.ask.bank": "The bank account you want to be paid into.",
  "payoutsTab.ask.business": "Basic business details: your business name, address and what you do.",
  "payoutsTab.ask.private":
    "You enter these on Stripe, not here. Turkan Abla never sees or stores your bank details or your ID.",

  "payoutsTab.error.start": "Stripe could not be opened. Please try again.",
  "payoutsTab.error.status": "Your payout status could not be checked. Please try again.",
  "payoutsTab.error.dashboard": "Your Stripe payouts page could not be opened. Please try again.",
  "payoutsTab.error.list": "Your online payments could not be loaded. Please try again later.",
  "payoutsTab.loading": "Loading your payout status…",

  // ---- How you get paid
  "payoutsTab.how.title": "How you get paid",
  "payoutsTab.how.step1": "A customer books and pays by card.",
  "payoutsTab.how.step2": "The whole payment goes to your own Stripe account. Turkan Abla takes no commission.",
  "payoutsTab.how.step3": "Stripe takes its own card fee. That is between you and Stripe.",
  "payoutsTab.how.step4":
    "Stripe pays it into your bank on your payout schedule. You can see the schedule and every payout in Stripe.",
  "payoutsTab.how.ownLink": "No commission on any booking: marketplace, your own link, your widget or walk-ins.",
  "payoutsTab.how.salon": "Bookings paid in person don’t go through Stripe. You take that money yourself.",
  "payoutsTab.how.refunds": "If you refund a customer, the money comes back out of your Stripe balance. Turkan Abla never takes a share, so there is nothing of ours to return.",

  // ---- Recent payments
  "payoutsTab.list.title": "Recent online payments",
  "payoutsTab.list.subtitle": "Your last 20 online payments. Amounts are in the currency the customer paid.",
  "payoutsTab.list.empty": "No online payments yet. When a customer pays online, it shows here.",
  "payoutsTab.list.loading": "Loading payments…",
  "payoutsTab.list.col.date": "Date",
  "payoutsTab.list.col.booking": "Booking",
  "payoutsTab.list.col.amount": "Customer paid",
  "payoutsTab.list.col.commission": "Commission",
  "payoutsTab.list.col.receive": "You receive",
  "payoutsTab.list.col.status": "Status",
  "payoutsTab.list.refunded": "{amount} refunded",
  "payoutsTab.list.manualRefundDue": "Refund owed: {amount}. The booking was cancelled but your Stripe keys were no longer connected, so refund the customer from your Stripe Dashboard.",
  "payoutsTab.list.markRefunded": "Mark as refunded",
  "payoutsTab.list.markRefundedBusy": "Saving…",
  "payoutsTab.list.markRefundedConfirm": "Only do this after you have refunded the customer in your Stripe Dashboard. Mark {amount} as refunded?",
  "payoutsTab.list.markRefundedFailed": "We couldn’t save that. Please try again.",
  "payoutsTab.list.deposit": "Deposit",
  "payoutsTab.list.noShow": "No-show fee",
  "payoutsTab.list.unknownBooking": "Online payment",
  "payoutsTab.status.paid": "Paid",
  "payoutsTab.status.refunded": "Refunded",
  "payoutsTab.status.partially_refunded": "Partly refunded",
  "payoutsTab.status.failed": "Failed",
  "payoutsTab.status.pending": "Processing",


  // ---- Settings and Billing link card
  "payoutsTab.moved.title": "Payouts have moved",
  "payoutsTab.moved.body": "Connecting Stripe, your payout status and your online payments are now in the Payouts tab.",
  "payoutsTab.moved.cta": "Open Payouts",

  // ---- Overview nudge
  "payoutsTab.nudge.title": "Take payments online",
  "payoutsTab.nudge.body":
    "Connect your bank with Stripe so customers can pay when they book. Until then they can only pay in person.",
  "payoutsTab.nudge.incompleteTitle": "Finish setting up payouts",
  "payoutsTab.nudge.incompleteBody": "Stripe still needs a few details before customers can pay you online.",
  "payoutsTab.nudge.cta": "Set up payouts",
  "payoutsTab.noCard.title": "Your customers pay at your business",
  "payoutsTab.noCard.body":
    "Card payments online need a Stripe account, and Stripe does not yet offer accounts to businesses in your country. Customers still book online and pay you in person, and there is nothing to set up here. There is no commission.",
};

const tr: TrOf<typeof en> = {
  "payoutsTab.setup.title": "Çevrimiçi ödeme alın",
  "payoutsTab.setup.subtitle": "Müşteriler randevu alırken çevrimiçi ödeyebilir. Stripe, parayı aktarım takviminize göre banka hesabınıza yatırır.",
  "payoutsTab.setup.stepsLabel": "Kurulum adımları",
  "payoutsTab.step1.title": "Banka hesabınızı Stripe’a bağlayın",
  "payoutsTab.step1.body": "Stripe’ın güvenli sitesinde kısa bir form doldurun.",
  "payoutsTab.step2.title": "Stripe bilgilerinizi doğrular",
  "payoutsTab.step2.body": "Stripe kimliğinizi ve banka hesabınızı kontrol eder. Sizden bir bilgi daha isteyebilir.",
  "payoutsTab.step3.title": "Çevrimiçi ödeme almaya hazırsınız",
  "payoutsTab.step3.body": "Müşteriler randevu alırken ödeme yapabilir; Stripe da parayı banka hesabınıza aktarır.",
  "payoutsTab.step.done": "Tamamlandı",
  "payoutsTab.step.current": "Şu an",

  "payoutsTab.ownKeysInUse.title": "Gerekmiyor — kendi Stripe anahtarlarınız kullanılıyor",
  "payoutsTab.ownKeysInUse.body": "Kart ödemeleri yukarıdaki anahtarlar üzerinden kendi Stripe hesabınıza gidiyor. Stripe Connect'e yalnızca anahtarları kaldırırsanız ihtiyacınız olur.",
  "payoutsTab.state.not_started.title": "Henüz kurulmadı",
  "payoutsTab.state.not_started.body":
    "Banka hesabınızı Stripe’a bağlayana kadar müşteriler yalnızca yerinde ödeme yapabilir.",
  "payoutsTab.state.details_pending.title": "Bilgiler tamamlanmadı",
  "payoutsTab.state.details_pending.body":
    "Stripe’ta kaydı başlattınız ama formu tamamlamadınız. Kaldığınız yerden devam edin.",
  "payoutsTab.state.verifying.title": "Stripe bilgilerinizi kontrol ediyor",
  "payoutsTab.state.verifying.body":
    "Şu anda sizden başka bir şey gerekmiyor. Stripe kontrolü bitirdiğinde bu sayfa güncellenir.",
  "payoutsTab.state.restricted.title": "Stripe sizden biraz daha bilgi istiyor",
  "payoutsTab.state.restricted.body":
    "Stripe gereken her şeyi alana kadar çevrimiçi ödemeler duraklatıldı. Tamamlamak için Stripe’ı açın.",
  "payoutsTab.state.charges_enabled.title": "Çevrimiçi ödemeler açık",
  "payoutsTab.state.charges_enabled.body":
    "Müşteriler çevrimiçi ödeme yapabilir. Stripe, banka hesabınıza aktarım kurulumunu hâlâ tamamlıyor; bu hazır olana kadar paranız güvenle tutulur.",
  "payoutsTab.state.charges_enabled.dueBody":
    "Müşteriler çevrimiçi ödeme yapabilir, ancak Stripe’ın banka hesabınıza aktarım yapabilmesi için sizden ek bilgi alması gerekiyor. O zamana kadar paranız Stripe bakiyenizde kalır.",
  "payoutsTab.state.payouts_enabled.title": "Her şey hazır: çevrimiçi ödemeler ve aktarımlar açık",
  "payoutsTab.state.payouts_enabled.body":
    "Müşteriler çevrimiçi ödeme yapabilir; Stripe da parayı aktarım takviminize göre banka hesabınıza yatırır.",

  "payoutsTab.due.title": "Stripe’ın hâlâ ihtiyaç duyduğu bilgiler",
  "payoutsTab.due.identity": "Kimlik doğrulama (fotoğraflı kimlik, doğum tarihi ya da adres)",
  "payoutsTab.due.bank": "Banka hesabı bilgileriniz",
  "payoutsTab.due.business": "İşletme bilgileri (ad, adres, web sitesi ya da işletme türü)",
  "payoutsTab.due.other": "Stripe’ı açtığınızda size gösterilecek başka bir bilgi",

  "payoutsTab.cta.connect": "Banka hesabını Stripe’a bağla",
  "payoutsTab.cta.continue": "Stripe ile devam et",
  "payoutsTab.cta.fix": "Eksik bilgileri Stripe’a ilet",
  "payoutsTab.cta.refresh": "Durumu yenile",
  "payoutsTab.cta.dashboard": "Aktarımları Stripe’ta gör",
  "payoutsTab.cta.dashboardHint": "Yeni sekmede açılır. Bakiyenizi, aktarım takviminizi ve banka hesabınıza yapılan her aktarımı görebilirsiniz.",
  "payoutsTab.cta.opening": "Açılıyor…",

  "payoutsTab.ask.title": "Stripe neler isteyecek?",
  "payoutsTab.ask.id": "İşletme sahibi olarak sizin fotoğraflı kimliğiniz (pasaport ya da ehliyet).",
  "payoutsTab.ask.bank": "Paranın yatırılmasını istediğiniz banka hesabı.",
  "payoutsTab.ask.business": "Temel işletme bilgileri: işletmenizin adı, adresi ve ne iş yaptığınız.",
  "payoutsTab.ask.private":
    "Bu bilgileri burada değil, Stripe’ın sitesinde girersiniz. Turkan Abla banka bilgilerinizi ya da kimliğinizi hiçbir zaman görmez ve saklamaz.",

  "payoutsTab.error.start": "Stripe açılamadı. Lütfen tekrar deneyin.",
  "payoutsTab.error.status": "Ödeme alma durumunuz kontrol edilemedi. Lütfen tekrar deneyin.",
  "payoutsTab.error.dashboard": "Stripe’taki aktarım sayfanız açılamadı. Lütfen tekrar deneyin.",
  "payoutsTab.error.list": "Çevrimiçi ödemeleriniz yüklenemedi. Lütfen daha sonra tekrar deneyin.",
  "payoutsTab.loading": "Ödeme alma durumunuz yükleniyor…",

  "payoutsTab.how.title": "Paranız size nasıl ulaşır?",
  "payoutsTab.how.step1": "Müşteri randevu alır ve kartla öder.",
  "payoutsTab.how.step2": "Ödemenin tamamı kendi Stripe hesabınıza geçer. Turkan Abla komisyon almaz.",
  "payoutsTab.how.step3": "Stripe kendi kart işlem ücretini alır. Bu sizinle Stripe arasındadır.",
  "payoutsTab.how.step4":
    "Stripe bu tutarı aktarım takviminize göre banka hesabınıza yatırır. Takvimi ve her aktarımı Stripe’ta görebilirsiniz.",
  "payoutsTab.how.ownLink": "Hiçbir randevudan komisyon yok: pazar yeri, kendi bağlantınız, widget’ınız ya da randevusuz gelen müşteriler.",
  "payoutsTab.how.salon": "Yerinde ödenen randevular Stripe’tan geçmez. Bu parayı doğrudan siz tahsil edersiniz.",
  "payoutsTab.how.refunds": "Bir müşteriye iade yaparsanız tutar Stripe bakiyenizden geri alınır. Turkan Abla hiçbir pay almadığı için iade edilecek bir payımız da yoktur.",

  "payoutsTab.list.title": "Son çevrimiçi ödemeler",
  "payoutsTab.list.subtitle": "Son 20 çevrimiçi ödemeniz. Tutarlar müşterinin ödediği para birimindedir.",
  "payoutsTab.list.empty": "Henüz çevrimiçi ödeme yok. Bir müşteri çevrimiçi ödeme yaptığında burada görünür.",
  "payoutsTab.list.loading": "Ödemeler yükleniyor…",
  "payoutsTab.list.col.date": "Tarih",
  "payoutsTab.list.col.booking": "Randevu",
  "payoutsTab.list.col.amount": "Müşterinin ödediği",
  "payoutsTab.list.col.commission": "Komisyon",
  "payoutsTab.list.col.receive": "Size kalan",
  "payoutsTab.list.col.status": "Durum",
  "payoutsTab.list.refunded": "{amount} iade edildi",
  "payoutsTab.list.manualRefundDue": "Yapılması gereken iade: {amount}. Randevu iptal edildi ancak Stripe anahtarlarınız artık bağlı değildi; müşteriye iadeyi Stripe Panelinizden yapın.",
  "payoutsTab.list.markRefunded": "İade edildi olarak işaretle",
  "payoutsTab.list.markRefundedBusy": "Kaydediliyor…",
  "payoutsTab.list.markRefundedConfirm": "Bunu yalnızca müşteriye Stripe Panelinizden iade yaptıktan sonra yapın. {amount} iade edildi olarak işaretlensin mi?",
  "payoutsTab.list.markRefundedFailed": "Bunu kaydedemedik. Lütfen tekrar deneyin.",
  "payoutsTab.list.deposit": "Kapora",
  "payoutsTab.list.noShow": "Gelmeme ücreti",
  "payoutsTab.list.unknownBooking": "Çevrimiçi ödeme",
  "payoutsTab.status.paid": "Ödendi",
  "payoutsTab.status.refunded": "İade edildi",
  "payoutsTab.status.partially_refunded": "Kısmen iade edildi",
  "payoutsTab.status.failed": "Başarısız",
  "payoutsTab.status.pending": "İşleniyor",


  "payoutsTab.moved.title": "Kazançlar artık ayrı bir sekmede",
  "payoutsTab.moved.body": "Stripe bağlantısı, ödeme alma durumunuz ve çevrimiçi ödemeleriniz artık Kazançlar sekmesinde.",
  "payoutsTab.moved.cta": "Kazançlar sekmesini aç",

  "payoutsTab.nudge.title": "Çevrimiçi ödeme alın",
  "payoutsTab.nudge.body":
    "Müşterilerin randevu alırken ödeme yapabilmesi için banka hesabınızı Stripe’a bağlayın. O zamana kadar yalnızca yerinde ödeme yapabilirler.",
  "payoutsTab.nudge.incompleteTitle": "Ödeme alma kurulumunu tamamlayın",
  "payoutsTab.nudge.incompleteBody": "Müşterilerin size çevrimiçi ödeme yapabilmesi için Stripe’ın birkaç bilgiye daha ihtiyacı var.",
  "payoutsTab.nudge.cta": "Kurulumu başlat",
  "payoutsTab.noCard.title": "Müşterileriniz ödemeyi işletmenizde yapar",
  "payoutsTab.noCard.body":
    "Çevrimiçi kartla ödeme için Stripe hesabı gerekir ve Stripe, ülkenizdeki işletmelere henüz hesap açmıyor. Müşterileriniz yine çevrimiçi randevu alır ve ödemeyi size yüz yüze yapar; burada kurmanız gereken bir şey yok. Komisyon yok.",
};

export const payoutsMessages: Messages<typeof en> = { en, tr };
