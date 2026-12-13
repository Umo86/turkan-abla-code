/**
 * "Verify later": the one-screen customer registration, the confirm-email
 * banner and dialog, held jobs, and the server's refusals for unverified
 * accounts. Read the style rules in ../t.ts before adding a Turkish value.
 */

import type { Messages, TrOf } from "../t.ts";

const en = {
  // --- server refusals ------------------------------------------------------
  "api.emailUnverified": "Please confirm your email address to continue. Enter the 6-digit code we emailed you.",
  "api.sessionRefresh": "Your sign-in needs refreshing. Please try again.",
  "api.sessionEnded": "For your security, please sign in again with a new code sent to your email.",
  "api.resendTooSoon": "Please wait a minute before asking for another code.",
  "api.resendLimit": "You have asked for several codes today. Please check your inbox and spam folder, or try again tomorrow.",
  "api.alreadyVerified": "Your email address is already confirmed.",
  "api.changeEmailInvalid": "Please enter a valid email address, e.g. name@example.com.",
  "api.changeEmailSame": "That is the address you already have.",
  "api.changeEmailTaken": "That address already has an account. Sign in with it instead.",
  "api.changeEmailLimit": "You have changed your address several times. Please contact us if you need to change it again.",
  "api.changeEmailVerified": "Your email is confirmed. Change it from your profile settings.",
  "api.unverifiedOpenJob": "You can have one open job until you confirm your email address.",
  "api.registerLimit": "Too many accounts were created from this connection today. Please try again tomorrow.",
  "api.unknownAction": "Unknown request.",

  // --- one-screen registration -------------------------------------------------
  "register.title": "Create your account",
  "register.subtitle": "No password needed. Add your preferences later.",
  "register.returnToBooking": "After signup you’ll return to your selected appointment. Confirm your email to book.",
  "register.firstName": "First name",
  "register.email": "Email address",
  "register.emailHelp": "We’ll email you a six-digit code.",
  "register.submit": "Create account",
  "register.creating": "Creating your account…",
  "register.error.firstName.required": "Please enter your first name.",
  "register.error.firstName.tooLong": "Please keep your first name under 60 characters.",
  "register.error.firstName.unsafe": "Please use letters, spaces, hyphens and apostrophes only.",
  "register.error.email.required": "Please enter your email address.",
  "register.error.email.invalid": "Please check your email address, e.g. name@example.com.",
  "register.error.terms.required": "Please tick the box to accept the terms.",
  "register.error.summary": "Please check the highlighted fields.",
  "register.existing.title": "You already have an account",
  "register.existing.body": "We have emailed a 6-digit sign-in code to {email}. Enter it below and you are in.",
  "register.existing.other": "Use a different email",
  "register.finish.title": "Finish setting up your account",
  "register.finish.body": "Your email is confirmed. Add your first name and date of birth to continue.",

  // --- the code box (registration, banner, dialog) --------------------------------
  "code.label": "6-digit code",
  "code.help": "Codes can take a few minutes and sometimes land in spam. Only the newest code works.",
  "code.invalid": "That code did not work. Check the newest email, or ask for a new code.",
  "code.checking": "Checking…",
  "code.resend": "Send a new code",
  "code.resendIn": "New code in {seconds}s",
  "code.sent": "New code sent to {email}.",
  "code.sendFailed": "We could not send a code just now. Please try again in a minute.",

  // --- the banner in her account ---------------------------------------------------
  "banner.title": "Please confirm your email",
  "banner.body": "We sent a 6-digit code to {email}. Until then you can browse, set up your profile and post a job.",
  "banner.enterCode": "Enter code",
  "banner.resend": "Resend",
  "banner.changeEmail": "Change email",
  "banner.newEmail": "Your correct email address",
  "banner.saveEmail": "Save and send code",
  "banner.cancel": "Cancel",
  "banner.hide": "Hide",
  "banner.confirmed": "Email confirmed. Thank you.",
  "banner.jobsReleased": { one: "Your job has been sent to professionals.", other: "Your {count} jobs have been sent to professionals." },
  "banner.reset": "Email confirmed. To keep your account safe, the details added before it was confirmed on another device were removed. Please add them again.",
  "banner.signInAgain": "Email confirmed. Please sign in again to continue.",

  // --- "Is this you?" (details kept from the browser that started the account) --
  "keep.title": "Check your details",
  "keep.body": "When this account was started, these details were saved: {details}. Are they yours?",
  "keep.firstName": "first name {name}",
  "keep.job": "a saved job request ({category})",
  "keep.profile": "profile details",
  "keep.note": "We ask because the account was started before your email was confirmed. Saved jobs go to professionals once you say yes.",
  "keep.yes": "Yes, these are mine",
  "keep.no": "No, start fresh",
  "keep.working": "One moment…",
  "keep.kept": "Thank you. Your details are kept.",
  "keep.refused": "We could not clear these details automatically. Please contact us and we will help.",
  "keep.failed": "Something went wrong. Please try again.",

  // --- the dialog on a blocked action ----------------------------------------------
  "gate.title": "Confirm your email to continue",
  "gate.body": "Before you pay, book, review or contact a business, please confirm {email}. Enter the 6-digit code we emailed you.",
  "gate.close": "Not now",
  "gate.success": "Confirmed. Carrying on where you were…",
  "gate.wiped.confirmed": "Your email is confirmed.",
  "gate.wiped.body": "It was confirmed on another device, so your account starts fresh here. Please add your name and date of birth again.",
  "gate.wiped.return": "Next, one short page opens with your name filled in. Press \"Save and finish my booking\" there. Then we take you back to the time you chose.",
  "gate.wiped.continue": "Continue",

  // --- jobs ---------------------------------------------------------------------
  "jobs.marked.badge": "Email not yet confirmed",

  // --- referrals ----------------------------------------------------------------
  "referral.confirmFirst": "Confirm your email to start inviting friends and earning rewards.",

  // --- emails ---------------------------------------------------------------------
  "email.reminder.subject": "Please confirm your email for Turkan Abla",
  "email.reminder.preview": "One step left to finish your account",
  "email.reminder.heading": "Confirm your email",
  "email.reminder.intro": "A Turkan Abla account was created with this address on {date}. To finish it, sign in and enter the code we send you.",
  "email.reminder.cta": "Confirm my email",
  "email.reminder.notYou": "Not you? Ignore this email. The account will be removed on {date} and we will not email you about it again.",
  "email.otp.subject.verify": "{code} is your Turkan Abla confirmation code",
  "email.otp.subject.signin": "{code} is your Turkan Abla sign-in code",
  "email.otp.subject.reset": "{code} is your Turkan Abla code",
  "email.otp.heading.verify": "Confirm your email address",
  "email.otp.heading.signin": "Your sign-in code",
  "email.otp.body.verify": "Enter this code on Turkan Abla to confirm this email address. It expires in {minutes} minutes.",
  "email.otp.body.signin": "Enter this code on Turkan Abla to sign in. It expires in {minutes} minutes.",
  "email.otp.notYou": "Did not ask for this? Someone may have typed your address by mistake. You can safely ignore this email: nothing happens unless the code is entered.",
  "email.otp.never": "Turkan Abla will never ask you for this code by phone or message.",

  // --- onboarding fields that moved off the registration screen ----------------
  "onboarding.field.firstName": "First name",
  "onboarding.field.lastName": "Last name (optional)",
  "onboarding.field.mobile": "Mobile number (optional)",
  "onboarding.field.mobileHelp": "Only used for booking updates. You can add it later.",

  // --- phone asked for when it is actually needed ------------------------------------
  "booking.phoneNeeded": "Add a mobile number so the business can reach you about this booking.",
  "booking.phoneSave": "Save number",

  // --- job posted from this device without its photos -------------------------
  "jobs.photosDropped": { one: "Your job is posted. 1 photo could not be carried over. Please add it again below.", other: "Your job is posted. {count} photos could not be carried over. Please add them again below." },

  // --- a job held until her email is confirmed: one state, one message (r27) ---
  "jobs.waiting.badge": "Waiting for email confirmation",
  "jobs.waiting.body": "It will be sent to professionals as soon as you confirm your email.",
  "jobs.waiting.keepBadge": "Waiting for your answer",
  "jobs.waiting.keepBody": "It will be sent to professionals as soon as you confirm your details above.",
} as const;

const tr: TrOf<typeof en> = {
  "api.emailUnverified": "Devam etmek için lütfen e-posta adresinizi onaylayın. Size e-postayla gönderdiğimiz 6 haneli kodu girin.",
  "api.sessionRefresh": "Oturumunuzun yenilenmesi gerekiyor. Lütfen tekrar deneyin.",
  "api.sessionEnded": "Güvenliğiniz için lütfen e-postanıza gönderilecek yeni bir kodla yeniden giriş yapın.",
  "api.resendTooSoon": "Yeni bir kod istemeden önce lütfen bir dakika bekleyin.",
  "api.resendLimit": "Bugün birkaç kez kod istediniz. Lütfen gelen kutunuzu ve istenmeyen klasörünü kontrol edin ya da yarın tekrar deneyin.",
  "api.alreadyVerified": "E-posta adresiniz zaten onaylandı.",
  "api.changeEmailInvalid": "Lütfen geçerli bir e-posta adresi girin, örneğin ad@ornek.com.",
  "api.changeEmailSame": "Bu zaten kayıtlı adresiniz.",
  "api.changeEmailTaken": "Bu adresle oluşturulmuş bir hesap var. Lütfen bu adresle giriş yapın.",
  "api.changeEmailLimit": "Adresinizi birkaç kez değiştirdiniz. Yeniden değiştirmeniz gerekirse lütfen bizimle iletişime geçin.",
  "api.changeEmailVerified": "E-posta adresiniz onaylandı. Değiştirmek için profil ayarlarınızı kullanın.",
  "api.unverifiedOpenJob": "E-posta adresinizi onaylayana kadar yalnızca bir açık talebiniz olabilir.",
  "api.registerLimit": "Bugün bu bağlantıdan çok fazla hesap oluşturuldu. Lütfen yarın tekrar deneyin.",
  "api.unknownAction": "Bilinmeyen istek.",

  "register.title": "Hesabınızı oluşturun",
  "register.subtitle": "Şifre gerekmez. Tercihlerinizi daha sonra ekleyebilirsiniz.",
  "register.returnToBooking": "Kayıttan sonra seçtiğiniz randevuya döneceksiniz. Randevu almak için e-postanızı doğrulayın.",
  "register.firstName": "Adınız",
  "register.email": "E-posta adresi",
  "register.emailHelp": "E-postanıza altı haneli bir kod göndereceğiz.",
  "register.submit": "Hesap oluştur",
  "register.creating": "Hesabınız oluşturuluyor…",
  "register.error.firstName.required": "Lütfen adınızı girin.",
  "register.error.firstName.tooLong": "Lütfen adınızı 60 karakterin altında tutun.",
  "register.error.firstName.unsafe": "Lütfen yalnızca harf, boşluk, kısa çizgi ve kesme işareti kullanın.",
  "register.error.email.required": "Lütfen e-posta adresinizi girin.",
  "register.error.email.invalid": "Lütfen e-posta adresinizi kontrol edin, örneğin ad@ornek.com.",
  "register.error.terms.required": "Koşulları kabul etmek için lütfen kutuyu işaretleyin.",
  "register.error.summary": "Lütfen işaretli alanları kontrol edin.",
  "register.existing.title": "Zaten bir hesabınız var",
  "register.existing.body": "{email} adresine 6 haneli bir giriş kodu gönderdik. Kodu aşağıya girmeniz yeterli.",
  "register.existing.other": "Başka bir e-posta kullanın",
  "register.finish.title": "Hesabınızın kurulumunu tamamlayın",
  "register.finish.body": "E-posta adresiniz onaylandı. Devam etmek için adınızı ve doğum tarihinizi ekleyin.",

  "code.label": "6 haneli kod",
  "code.help": "Kodların gelmesi birkaç dakika sürebilir ve bazen istenmeyen klasörüne düşebilir. Yalnızca en son kod geçerlidir.",
  "code.invalid": "Bu kod geçerli değil. En son e-postayı kontrol edin ya da yeni bir kod isteyin.",
  "code.checking": "Kontrol ediliyor…",
  "code.resend": "Yeni kod gönder",
  "code.resendIn": "{seconds} sn sonra yeni kod",
  "code.sent": "Yeni kod gönderildi: {email}",
  "code.sendFailed": "Şu anda kod gönderemedik. Lütfen bir dakika sonra tekrar deneyin.",

  "banner.title": "Lütfen e-posta adresinizi onaylayın",
  "banner.body": "{email} adresine 6 haneli bir kod gönderdik. O zamana kadar işletmelere göz atabilir, profilinizi hazırlayabilir ve talep oluşturabilirsiniz.",
  "banner.enterCode": "Kodu girin",
  "banner.resend": "Yeniden gönder",
  "banner.changeEmail": "E-postayı değiştir",
  "banner.newEmail": "Doğru e-posta adresiniz",
  "banner.saveEmail": "Kaydet ve kod gönder",
  "banner.cancel": "Vazgeç",
  "banner.hide": "Gizle",
  "banner.confirmed": "E-posta adresiniz onaylandı. Teşekkür ederiz.",
  "banner.jobsReleased": { one: "Talebiniz uzmanlara gönderildi.", other: "{count} talebiniz uzmanlara gönderildi." },
  "banner.reset": "E-posta adresiniz onaylandı. Hesabınızın güvenliği için, onaydan önce başka bir cihazda eklenen bilgiler silindi. Lütfen bilgilerinizi yeniden ekleyin.",
  "banner.signInAgain": "E-posta adresiniz onaylandı. Devam etmek için lütfen yeniden giriş yapın.",

  "keep.title": "Bilgilerinizi kontrol edin",
  "keep.body": "Bu hesap oluşturulurken şu bilgiler kaydedildi: {details}. Bunlar sizin mi?",
  "keep.firstName": "ad: {name}",
  "keep.job": "kaydedilmiş bir talep ({category})",
  "keep.profile": "profil bilgileri",
  "keep.note": "Bunu, hesap e-postanız onaylanmadan önce oluşturulduğu için soruyoruz. Kaydedilmiş talepler, siz onayladığınızda uzmanlara gönderilir.",
  "keep.yes": "Evet, bunlar benim",
  "keep.no": "Hayır, sıfırdan başlayın",
  "keep.working": "Bir saniye…",
  "keep.kept": "Teşekkürler. Bilgileriniz saklandı.",
  "keep.refused": "Bu bilgileri otomatik olarak silemedik. Lütfen bizimle iletişime geçin, size yardımcı olalım.",
  "keep.failed": "Bir sorun oluştu. Lütfen tekrar deneyin.",

  "gate.title": "Devam etmek için e-postanızı onaylayın",
  "gate.body": "Ödeme yapmadan, randevu almadan, değerlendirme yazmadan ya da bir işletmeyle iletişime geçmeden önce lütfen {email} adresini onaylayın. Size gönderdiğimiz 6 haneli kodu girin.",
  "gate.close": "Şimdi değil",
  "gate.success": "Onaylandı. Kaldığınız yerden devam ediliyor…",
  "gate.wiped.confirmed": "E-postanız onaylandı.",
  "gate.wiped.body": "Onay başka bir cihazda yapıldı. Bu yüzden hesabınız burada yeniden başlıyor. Lütfen adınızı ve doğum tarihinizi yeniden girin.",
  "gate.wiped.return": "Ardından adınızın dolu olduğu kısa bir sayfa açılır. Orada \"Kaydet ve randevumu tamamla\" düğmesine basın. Sonra sizi seçtiğiniz saate geri götürürüz.",
  "gate.wiped.continue": "Devam et",

  "jobs.marked.badge": "E-posta henüz onaylanmadı",

  "referral.confirmFirst": "Arkadaşlarınızı davet edip ödül kazanmak için e-postanızı onaylayın.",

  "email.reminder.subject": "Turkan Abla için lütfen e-posta adresinizi onaylayın",
  "email.reminder.preview": "Hesabınızı tamamlamak için tek bir adım kaldı",
  "email.reminder.heading": "E-posta adresinizi onaylayın",
  "email.reminder.intro": "Bu adresle {date} tarihinde bir Turkan Abla hesabı oluşturuldu. Tamamlamak için giriş yapın ve size gönderdiğimiz kodu girin.",
  "email.reminder.cta": "E-postamı onayla",
  "email.reminder.notYou": "Siz değil misiniz? Bu e-postayı dikkate almayın. Hesap {date} tarihinde silinecek ve bu konuda size bir daha e-posta göndermeyeceğiz.",
  "email.otp.subject.verify": "Turkan Abla onay kodunuz: {code}",
  "email.otp.subject.signin": "Turkan Abla giriş kodunuz: {code}",
  "email.otp.subject.reset": "Turkan Abla kodunuz: {code}",
  "email.otp.heading.verify": "E-posta adresinizi onaylayın",
  "email.otp.heading.signin": "Giriş kodunuz",
  "email.otp.body.verify": "Bu e-posta adresini onaylamak için kodu Turkan Abla’ya girin. Kodun süresi {minutes} dakika içinde dolar.",
  "email.otp.body.signin": "Giriş yapmak için kodu Turkan Abla’ya girin. Kodun süresi {minutes} dakika içinde dolar.",
  "email.otp.notYou": "Bu kodu siz istemediniz mi? Biri adresinizi yanlışlıkla yazmış olabilir. Bu e-postayı güvenle yok sayabilirsiniz: kod girilmedikçe hiçbir şey olmaz.",
  "email.otp.never": "Turkan Abla bu kodu sizden asla telefonla ya da mesajla istemez.",

  "onboarding.field.firstName": "Adınız",
  "onboarding.field.lastName": "Soyadınız (isteğe bağlı)",
  "onboarding.field.mobile": "Cep telefonu (isteğe bağlı)",
  "onboarding.field.mobileHelp": "Yalnızca randevu bildirimleri için kullanılır. Daha sonra da ekleyebilirsiniz.",

  "booking.phoneNeeded": "İşletmenin bu randevu için size ulaşabilmesi için bir cep telefonu numarası ekleyin.",
  "booking.phoneSave": "Numarayı kaydet",

  "jobs.photosDropped": { one: "Talebiniz yayınlandı. 1 fotoğraf aktarılamadı, lütfen aşağıdan yeniden ekleyin.", other: "Talebiniz yayınlandı. {count} fotoğraf aktarılamadı, lütfen aşağıdan yeniden ekleyin." },

  "jobs.waiting.badge": "E-posta onayı bekleniyor",
  "jobs.waiting.body": "E-postanızı onayladığınız anda uzmanlara gönderilecek.",
  "jobs.waiting.keepBadge": "Yanıtınız bekleniyor",
  "jobs.waiting.keepBody": "Yukarıdaki bilgilerinizi onayladığınız anda uzmanlara gönderilecek.",
};

export const verifyMessages = { en, tr } satisfies Messages<typeof en>;
