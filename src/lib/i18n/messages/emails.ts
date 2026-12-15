/**
 * Every word of every transactional email: subjects, the shared LifecycleEmail
 * shell, and the six bespoke templates.
 *
 * THE RECIPIENT'S LANGUAGE DECIDES, NOT THE REQUEST'S. Reminders come from a
 * cron job and confirmations can come from a Stripe webhook, so there is no
 * cookie to read - src/lib/bookingEmails.ts resolves the locale from the
 * recipient's stored preference (profiles.extra.locale for a customer,
 * businesses.settings.locale for a salon) and passes it down as a prop.
 *
 * Campaign bodies are NOT here: those are written by the business owner in
 * their own words and must never be machine-translated.
 *
 * REGISTER. An email is the only thing a customer keeps, so this file sets the
 * tone for the whole product: courteous, precise, calm - a good hotel or a
 * private clinic, not a spa flyer. No exclamation marks, no emoji (the ✦ is the
 * brand mark, hard-coded in the same position in every template's footer), no
 * "pamper" or "treat yourself". Where enthusiasm was deleted, useful
 * information took its place - what the reader can do next, and where.
 *
 * Read the style rules in ../t.ts before adding a Turkish value.
 */

import type { Messages, TrOf } from "../t.ts";

const en = {
  // -----------------------------------------------------------------------
  // Subjects
  //
  // A subject line is read even when the email is not, so it states the fact
  // and nothing else. No emoji, no question marks, no exclamation marks.
  // -----------------------------------------------------------------------
  "subject.confirmation": "Appointment confirmed — {service} at {business}",
  // ONE key for both senders. bookingEmails.ts said "Reminder - ... tomorrow"
  // and /api/send-reminder said "Appointment Reminder - ...", for the same
  // event and the same template (whose body reads "your appointment is
  // tomorrow").
  "subject.reminder": "Reminder — {service} at {business} tomorrow",
  "subject.businessNewBooking": "New booking — {service} on {date}",
  "subject.businessCancelled": "Cancelled — {service} on {date}",
  "subject.cancellation": "Appointment cancelled — {service} at {business}",
  "subject.reschedule": "Your appointment at {business} has a new time",
  "subject.reviewRequest": "Thank you for visiting {business}",
  "subject.waitlist": "A time has become available at {business}",
  "subject.rebook": "Book your next appointment at {business}",
  "subject.winBack": "It has been a while since your last visit to {business}",
  "subject.voucher": "Your voucher for {title} is ready",
  "subject.welcomeBusiness": "Welcome to Turkan Abla, {name}",
  "subject.welcomeCustomer": "Welcome to Turkan Abla, {name}",
  "subject.staffInvite": "You have been invited to join {business} on Turkan Abla",
  "subject.staffInviteReminder":
    "Reminder — you have been invited to join {business} on Turkan Abla",

  // -----------------------------------------------------------------------
  // Shared shell (LifecycleEmail) and defaults
  // -----------------------------------------------------------------------
  "shell.greeting": "Hello {name},",
  // Two keys, one register. The templates that used to open informally now
  // open the same way as the rest; the key stays because six components call
  // it by name.
  "shell.greetingHi": "Hello {name},",
  "shell.greetingPlain": "Hello,",
  "shell.defaultName": "there",
  "shell.defaultPreview": "An update about your appointment",
  "shell.defaultHeroAlt": "Turkan Abla",
  "shell.defaultEyebrow": "TURKAN ABLA",
  "shell.defaultHeading": "An update for you",
  "shell.defaultDetailsTitle": "Appointment details",
  "shell.reviewPrompt": "How was your experience?",
  "shell.reviewHint": "Select a star rating to leave your review",
  "shell.footerPlatform": "Turkan Abla Platform • London, UK",
  "shell.footerTagline": "Find Turkish-speaking beauty professionals anywhere, and book in a few taps.",
  "shell.contactEmail": "Contact {business}:",
  "shell.contactPhone": "Call {business}:",
  "shell.website": "Website",
  "shell.myAccount": "My Account",
  "shell.unsubscribe": "Unsubscribe",
  "shell.staffPortal": "Team sign in",
  "shell.businessDashboard": "Business Dashboard",
  "shell.openInMaps": "Open in Maps",

  // -----------------------------------------------------------------------
  // Appointment detail rows
  // -----------------------------------------------------------------------
  "detail.service": "Service",
  "detail.specialist": "Professional",
  "detail.salon": "Salon",
  "detail.date": "Date",
  "detail.time": "Time",
  "detail.address": "Address",
  "detail.customer": "Customer",
  "detail.email": "Email",
  "detail.phone": "Phone",
  "detail.deposit": "Deposit",
  "detail.voucher": "Voucher",
  "detail.amountPaid": "Amount paid",
  "detail.reason": "Reason: {reason}",

  // The app writes two sentinel cancellation reasons into
  // bookings.cancellation_reason. The STORED value stays English (it is data,
  // and older rows already hold it); these are the display labels. A reason
  // typed by a business owner is free text and passes through untranslated.
  "reason.cancelledByCustomer": "Cancelled by customer",
  "reason.cancelledByBusiness": "Cancelled by business",
  // r58 round 7 (J4): the reasons account deletion writes.
  "reason.businessClosed": "The business has closed its account",
  "reason.customerDeletedAccount": "The customer deleted their account",

  // Fallbacks used when a booking row has a blank field.
  "value.appointment": "Appointment",
  "value.yourAppointment": "your appointment",
  "value.anAppointment": "an appointment",
  "value.yourSpecialist": "Your professional",
  "value.yourSpecialistLower": "your professional",
  "value.unassigned": "Unassigned",
  "value.aCustomer": "A customer",
  "value.yourBusiness": "your business",
  "value.treatment": "treatment",
  "value.visit": "visit",
  "value.theSalon": "The salon",
  "value.aBusiness": "a business",
  "value.partner": "Business",

  // -----------------------------------------------------------------------
  // Business notification: new booking / cancelled booking
  // -----------------------------------------------------------------------
  "businessBooking.previewCreated": "{customer} booked {service}",
  "businessBooking.previewCancelled": "{customer} cancelled {service}",
  "businessBooking.heroAltCreated": "New booking — Turkan Abla",
  "businessBooking.heroAltCancelled": "Booking cancelled — Turkan Abla",
  "businessBooking.eyebrowCreated": "NEW BOOKING",
  "businessBooking.eyebrowCancelled": "BOOKING CANCELLED",
  "businessBooking.headingCreated": "You have a\nnew booking",
  "businessBooking.headingCancelled": "A booking has\nbeen cancelled",
  "businessBooking.introCreated":
    "{customer} has just booked with you. The details are below. The appointment is already in your calendar, so no action is required to accept it.",
  "businessBooking.introCancelled":
    "{customer} has cancelled the appointment below. That time is free again and available to book on your public profile.",
  "businessBooking.detailsTitleCreated": "New appointment",
  "businessBooking.detailsTitleCancelled": "Cancelled appointment",
  "businessBooking.cta": "Open my calendar",
  "businessBooking.outro":
    "You are receiving this because you manage this business on Turkan Abla.",

  // -----------------------------------------------------------------------
  // Customer cancellation
  // -----------------------------------------------------------------------
  "cancellation.preview": "Your {service} at {business} has been cancelled",
  "cancellation.heroAlt": "Booking cancelled — Turkan Abla",
  "cancellation.eyebrow": "BOOKING CANCELLED",
  "cancellation.heading": "Your appointment\nhas been cancelled",
  "cancellation.subheading": "Here are the details, {name}",
  "cancellation.intro":
    "The appointment below has been cancelled and no further action is needed. You can book a new time whenever you are ready.",
  "cancellation.introRefunded":
    "The appointment below has been cancelled and the {amount} you paid online has been refunded to your card. Refunds usually take 5–10 working days to show. You can book a new time whenever you are ready.",
  "cancellation.introRefundOwed":
    "The appointment below has been cancelled. You paid {amount} online, and {business} will refund it to you. If you do not hear back from {business}, please contact them directly.",
  "cancellation.detailsTitle": "Cancelled appointment",
  "cancellation.cta": "Book a new appointment",
  "cancellation.outro":
    "If this was a mistake or you have any questions, please contact {business} directly.",
  // r58 round 7 (J4): the business closed its account - it cannot be
  // contacted through the site any more, so the email never sends people to it.
  "cancellation.introRefundOwedClosed":
    "The appointment below has been cancelled because {business} has closed its account. You paid {amount} online, and {business} will refund it to you.",
  "cancellation.outroBusinessClosed":
    "{business} has closed its Turkan Abla account, so it no longer takes bookings here. If you paid anything online for this appointment, it goes back to your card automatically - you do not need to do anything. You can find another professional on Turkan Abla.",
  "cancellation.outroBusinessClosedOwed":
    "{business} has closed its Turkan Abla account, so it no longer takes bookings here. {business} will refund what you paid online to your card. You can find another professional on Turkan Abla.",

  // -----------------------------------------------------------------------
  // Reschedule
  // -----------------------------------------------------------------------
  "reschedule.preview": "Your appointment at {business} has moved to {date}",
  "reschedule.heroAlt": "Booking rescheduled — Turkan Abla",
  "reschedule.eyebrow": "BOOKING UPDATED",
  "reschedule.heading": "Your appointment\nhas a new time",
  "reschedule.subheading": "Your updated details are below, {name}",
  "reschedule.intro":
    "Your appointment has been rescheduled. Please update your calendar with the new details below.",
  "reschedule.detailsTitle": "Updated appointment",
  "reschedule.cta": "View my appointments",
  "reschedule.outro":
    "If this time does not suit you, you can reschedule again from your dashboard, or contact {business} directly.",

  // -----------------------------------------------------------------------
  // Thank you / review request
  // -----------------------------------------------------------------------
  "review.preview": "Share your experience of {service} at {business}",
  "review.heroAlt": "Thank you — Turkan Abla",
  "review.eyebrow": "THANK YOU",
  "review.heading": "Thank you\nfor your visit",
  "review.subheading": "We hope you enjoyed your {service}, {name}",
  "review.intro":
    "Thank you for visiting {business}. Your feedback helps other customers choose with confidence. It also tells {staff} what went well. Please take a moment to share how it went.",
  "review.cta": "Book your next appointment",
  "review.outro":
    "Thank you for choosing Turkan Abla. Your appointment history is always available in your account.",

  // -----------------------------------------------------------------------
  // Waitlist opening
  // -----------------------------------------------------------------------
  "waitlist.preview": "A {service} appointment is available on {date}",
  "waitlist.heroAlt": "A time has become available — Turkan Abla",
  "waitlist.eyebrow": "WAITLIST",
  "waitlist.heading": "A time has\nbecome available",
  "waitlist.subheading": "A booking has been cancelled, {name}",
  "waitlist.intro":
    "You are on the waitlist for {service} at {business} on {date}. A booking has just been cancelled, so a time is now free that day. You can take it below.",
  "waitlist.cta": "Book this time",
  "waitlist.outro":
    "Cancellations are usually booked quickly, so we wanted you to be the first to know.",

  // -----------------------------------------------------------------------
  // Rebook nudge
  // -----------------------------------------------------------------------
  "rebook.preview": "Book your next {service} at {business}",
  "rebook.heroAlt": "Your next appointment — Turkan Abla",
  "rebook.eyebrow": "YOUR NEXT APPOINTMENT",
  "rebook.heading": "Book your\nnext appointment",
  "rebook.subheading": "It’s time to book again, {name}",
  "rebook.intro":
    "It has been a few weeks since your last {service} with {staff} at {business}. You can book your next appointment below and choose a time that suits you.",
  "rebook.cta": "Book again",
  "rebook.outro": "You can manage your appointments at any time from your account.",

  // -----------------------------------------------------------------------
  // Win-back
  // -----------------------------------------------------------------------
  "winBack.preview": "Book your next visit to {business} whenever it suits you",
  "winBack.heroAlt": "We hope to see you again — Turkan Abla",
  "winBack.eyebrow": "YOUR NEXT VISIT",
  "winBack.heading": "We would be glad\nto see you again",
  "winBack.subheading": "It has been a while, {name}",
  "winBack.intro":
    "We have not seen you at {business} for a couple of months, and we would be glad to welcome you back. You can book your next appointment whenever it suits you.",
  "winBack.cta": "Book an appointment",
  "winBack.outro": "We hope to see you soon.",

  // -----------------------------------------------------------------------
  // BookingConfirmationEmail
  // -----------------------------------------------------------------------
  "confirm.preview": "Your appointment is confirmed — {service} at {business} on {date}",
  "confirm.heroAlt": "Booking confirmed — Turkan Abla",
  "confirm.heading": "Your appointment\nis confirmed",
  "confirm.subheading": "We look forward to welcoming you, {name}",
  "confirm.intro":
    "Your appointment has been booked. The details are below. Please keep this email for your records.",
  "confirm.detailsTitle": "Appointment details",
  "confirm.depositPaid": "{amount} paid",
  "confirm.cta": "Reschedule appointment",
  "confirm.deadlineNote": "If you need to change or cancel, please do it by {deadline} to avoid a cancellation fee.",
  "confirm.outro":
    "If you have any questions, please contact {business} directly or reply to this email.",

  // -----------------------------------------------------------------------
  // AppointmentReminderEmail
  // -----------------------------------------------------------------------
  "reminderEmail.preview": "Reminder: your {service} at {business} is tomorrow at {time}",
  "reminderEmail.heroAlt": "Appointment reminder — Turkan Abla",
  "reminderEmail.eyebrow": "APPOINTMENT REMINDER",
  "reminderEmail.heading": "Your appointment\nis tomorrow",
  "reminderEmail.subheading": "We look forward to seeing you, {name}",
  "reminderEmail.intro":
    "This is a reminder that your appointment is tomorrow. A summary of the booking is below.",
  "reminderEmail.detailsTitle": "Your appointment",
  "reminderEmail.cta": "View my appointment",
  "reminderEmail.outro":
    "Need to change something? Please do it soon, in your dashboard or by contacting {business}.",
  "reminderEmail.signoff": "We look forward to seeing you tomorrow.",

  // -----------------------------------------------------------------------
  // BusinessWelcomeEmail
  // -----------------------------------------------------------------------
  "businessWelcome.preview": "Welcome to Turkan Abla — the next steps for {business}",
  "businessWelcome.heroAlt": "Grow your business with Turkan Abla",
  "businessWelcome.eyebrow": "TURKAN ABLA FOR BUSINESS",
  "businessWelcome.heading": "Welcome to\nTurkan Abla",
  "businessWelcome.subheading": "Everything you need to run {business} efficiently",
  "businessWelcome.intro":
    "We are pleased to welcome {business} to Turkan Abla. Our tools make the day-to-day running of your business simpler and help you find new customers.",
  "businessWelcome.cardTitle": "Your next steps",
  "businessWelcome.step1Label": "Finish your checklist:",
  "businessWelcome.step1Body": "Add a photo, your business details and your policies, then press Go live. Your page is not public until you do",
  "businessWelcome.step2Label": "Add services:",
  "businessWelcome.step2Body": "List your services, how long each takes and their prices",
  "businessWelcome.step3Label": "Invite your team:",
  "businessWelcome.step3Body": "Let team members manage their own schedules",
  "businessWelcome.step4Label": "How customers pay:",
  "businessWelcome.step4Body": "Cash at your salon, card online or both. For card, connect your own Stripe account: the money goes straight to you, and we take no commission.",
  "businessWelcome.step4BodyCash": "Your customers pay you in person. No commission, ever.",
  // Turkey (flat membership): no Stripe payouts to set up - the fourth step is the membership.
  "businessWelcome.cta": "Go to your dashboard",
  // Was "getting setup" - setup is a noun.
  "businessWelcome.outro":
    "If you need any help getting set up, reply to this email and our support team will assist you.",
  "businessWelcome.signoff": "We wish you every success on Turkan Abla.",

  // -----------------------------------------------------------------------
  // CustomerWelcomeEmail
  // -----------------------------------------------------------------------
  "customerWelcome.preview": "Welcome to Turkan Abla — find and book your next appointment",
  "customerWelcome.heroAlt": "Welcome to Turkan Abla",
  "customerWelcome.heading": "Welcome to\nTurkan Abla",
  "customerWelcome.subheading": "Find and book beauty and wellness appointments",
  "customerWelcome.intro":
    "Welcome to Turkan Abla. You can now find, book and manage beauty and wellness appointments with salons and professionals in your area, all from one account.",
  "customerWelcome.cardTitle": "Getting started",
  "customerWelcome.step1Label": "Discover:",
  "customerWelcome.step1Body": "Browse salons and independent professionals near you",
  "customerWelcome.step2Label": "Book online:",
  "customerWelcome.step2Body": "Choose a time from live availability and confirm in seconds",
  "customerWelcome.step3Label": "Vouchers:",
  "customerWelcome.step3Body": "Browse the vouchers and packages on offer",
  "customerWelcome.step4Label": "Manage:",
  "customerWelcome.step4Body": "View, reschedule or cancel your upcoming appointments",
  "customerWelcome.cta": "Book your first appointment",
  // Was "help center" - the site says Help Centre.
  "customerWelcome.outro":
    "If you need help, reply to this email or visit our Help Centre.",
  "customerWelcome.signoff":
    "Your appointments and receipts are always available in your account.",

  // -----------------------------------------------------------------------
  // StaffInviteEmail
  // -----------------------------------------------------------------------
  "staffInvite.preview": "Set up your team member account at {business}",
  "staffInvite.heroAlt": "Team invitation — Turkan Abla",
  "staffInvite.heading": "Welcome to\nthe team",
  "staffInvite.subheading": "{business} has invited you to join their team",
  "staffInvite.intro": "Accept the invitation and enter the code sent to this email address to join {business}.",
  "staffInvite.cardTitle": "What you will be able to do",
  "staffInvite.point1": "View only appointments assigned to you",
  "staffInvite.point2": "Block annual leave and other days off",
  "staffInvite.point3": "Update your working hours",
  "staffInvite.point4": "Build your professional profile",
  // Was "Setup Account" - set up is the verb.
  "staffInvite.cta": "Accept invitation and set up account",
  "staffInvite.outro":
    "If you have any questions, please speak to your manager at {business}.",
  "staffInvite.signoff": "We look forward to working with you.",

  // -----------------------------------------------------------------------
  // VoucherPurchaseEmail
  // -----------------------------------------------------------------------
  "voucher.preview": "Your voucher for {title} is ready — code {code}",
  "voucher.heroAlt": "Voucher purchased — Turkan Abla",
  "voucher.heading": "Your voucher\nis ready",
  "voucher.subheading": "Use it yourself, or give it as a gift",
  "voucher.intro":
    "Thank you for purchasing {title} at {business} for {amount}. Show the code below at the business to use it.",
  "voucher.codeLabel": "YOUR VOUCHER CODE",
  "voucher.codeHint": "Show this code at {business} to use it",
  "voucher.summaryTitle": "Purchase summary",
  "voucher.cta": "View my vouchers",
  "voucher.outro": "Your vouchers are always available in your account.",

  // -----------------------------------------------------------------------
  // Gift card (issued by a business, or bought in its shop)
  // -----------------------------------------------------------------------
  "subject.giftCard": "Your {amount} gift card for {business}",
  "giftCard.preview": "A {amount} gift card for {business} — code inside",
  "giftCard.heroAlt": "Gift card — Turkan Abla",
  "giftCard.eyebrow": "Gift card",
  "giftCard.heading": "Your gift card\nis ready",
  "giftCard.subheading": "{amount} to spend at {business}",
  "giftCard.introIssued": "{business} has sent you a gift card worth {amount}.",
  "giftCard.introBought": "Here is your {amount} gift card for {business}.",
  "giftCard.introGift": "{from} has sent you a gift card worth {amount} for {business}.",
  "giftCard.howToUse": "How to use it: show the code at {business}, or enter it when you pay in their online shop. You can spend it in parts until the balance runs out.",
  "giftCard.detailsTitle": "Gift card details",
  "giftCard.detail.code": "Gift card code",
  "giftCard.detail.value": "Value",
  "giftCard.detail.business": "Business",
  "giftCard.detail.expires": "Valid until",
  "giftCard.detail.message": "Message",
  "giftCard.cta": "Visit {business}",
  "giftCard.outro": "Anyone with this code can use the balance, so treat it like cash.",

  // -----------------------------------------------------------------------
  // Booking-confirmation text message (dormant - no SMS is sent today)
  // -----------------------------------------------------------------------
  "sms.confirmation":
    "Hello {name}, your {service} at {business} is confirmed for {date} at {time}. Manage it at {url}",
  "sms.reminder":
    "Hello {name}, a reminder of your {service} at {business} on {date} at {time}.",
} as const;

const tr: TrOf<typeof en> = {
  // ---- Subjects
  "subject.confirmation": "Randevunuz onaylandı – {service} ({business})",
  "subject.reminder": "Hatırlatma – yarın {service} ({business})",
  "subject.businessNewBooking": "Yeni randevu – {date} tarihinde {service}",
  "subject.businessCancelled": "İptal edildi – {date} tarihinde {service}",
  "subject.cancellation": "Randevunuz iptal edildi – {service} ({business})",
  "subject.reschedule": "Randevunuzun saati değişti – {business}",
  "subject.reviewRequest": "{business} ziyaretiniz için teşekkür ederiz",
  "subject.waitlist": "Bir randevu saati açıldı – {business}",
  "subject.rebook": "Sonraki randevunuzu alın – {business}",
  "subject.winBack": "Son ziyaretinizin üzerinden bir süre geçti – {business}",
  "subject.voucher": "{title} kuponunuz hazır",
  "subject.welcomeBusiness": "Turkan Abla’ya hoş geldiniz, {name}",
  "subject.welcomeCustomer": "Turkan Abla’ya hoş geldiniz, {name}",
  "subject.staffInvite": "Turkan Abla’da {business} ekibine davet edildiniz",
  "subject.staffInviteReminder":
    "Hatırlatma: Turkan Abla’da {business} ekibine davet edildiniz",

  // ---- Shared shell
  "shell.greeting": "Merhaba {name},",
  "shell.greetingHi": "Merhaba {name},",
  "shell.greetingPlain": "Merhaba,",
  "shell.defaultName": "değerli müşterimiz",
  "shell.defaultPreview": "Randevunuzla ilgili bir güncelleme",
  "shell.defaultHeroAlt": "Turkan Abla",
  "shell.defaultEyebrow": "TURKAN ABLA",
  "shell.defaultHeading": "Bir güncellememiz var",
  "shell.defaultDetailsTitle": "Randevu bilgileri",
  "shell.reviewPrompt": "Deneyiminiz nasıldı?",
  "shell.reviewHint": "Değerlendirmenizi bırakmak için bir yıldız seçin",
  "shell.footerPlatform": "Turkan Abla Platformu • Londra, Birleşik Krallık",
  "shell.footerTagline":
    "Dünyanın her yerinde Türkçe konuşan güzellik uzmanlarını bulun ve birkaç dokunuşla randevu alın.",
  "shell.contactEmail": "{business} ile iletişim – e-posta:",
  "shell.contactPhone": "{business} ile iletişim – telefon:",
  "shell.website": "Web sitesi",
  "shell.myAccount": "Hesabım",
  "shell.unsubscribe": "Abonelikten çık",
  "shell.staffPortal": "Çalışan girişi",
  "shell.businessDashboard": "İşletme Paneli",
  "shell.openInMaps": "Haritada aç",

  // ---- Detail rows
  "detail.service": "Hizmet",
  "detail.specialist": "Uzman",
  "detail.salon": "İşletme",
  "detail.date": "Tarih",
  "detail.time": "Saat",
  "detail.address": "Adres",
  "detail.customer": "Müşteri",
  "detail.email": "E-posta",
  "detail.phone": "Telefon",
  "detail.deposit": "Kapora",
  "detail.voucher": "Kupon",
  "detail.amountPaid": "Ödenen tutar",
  "detail.reason": "Gerekçe: {reason}",

  "reason.cancelledByCustomer": "Müşteri iptal etti",
  "reason.cancelledByBusiness": "İşletme iptal etti",
  "reason.businessClosed": "İşletme hesabını kapattı",
  "reason.customerDeletedAccount": "Müşteri hesabını sildi",

  "value.appointment": "Randevu",
  "value.yourAppointment": "randevunuz",
  "value.anAppointment": "bir randevu",
  "value.yourSpecialist": "Uzmanınız",
  "value.yourSpecialistLower": "uzmanınız",
  "value.unassigned": "Atanmamış",
  "value.aCustomer": "Bir müşteri",
  "value.yourBusiness": "işletmeniz",
  "value.treatment": "bakım",
  "value.visit": "ziyaret",
  "value.theSalon": "İşletme",
  "value.aBusiness": "bir işletme",
  "value.partner": "İşletme",

  // ---- Business notification
  "businessBooking.previewCreated": "{customer} randevu aldı – {service}",
  "businessBooking.previewCancelled": "{customer} randevusunu iptal etti – {service}",
  "businessBooking.heroAltCreated": "Yeni randevu – Turkan Abla",
  "businessBooking.heroAltCancelled": "Randevu iptal edildi – Turkan Abla",
  "businessBooking.eyebrowCreated": "YENİ RANDEVU",
  "businessBooking.eyebrowCancelled": "RANDEVU İPTAL EDİLDİ",
  "businessBooking.headingCreated": "Yeni bir\nrandevunuz var",
  "businessBooking.headingCancelled": "Bir randevu\niptal edildi",
  "businessBooking.introCreated":
    "{customer} az önce sizden randevu aldı. Ayrıntılar aşağıda. Randevu takviminize eklendi; onaylamak için yapmanız gereken bir şey yok.",
  "businessBooking.introCancelled":
    "{customer} aşağıdaki randevuyu iptal etti. Bu saat yeniden boşa çıktı ve herkese açık profilinizde randevuya açık.",
  "businessBooking.detailsTitleCreated": "Yeni randevu",
  "businessBooking.detailsTitleCancelled": "İptal edilen randevu",
  "businessBooking.cta": "Takvimimi aç",
  "businessBooking.outro":
    "Bu e-postayı, Turkan Abla üzerinde bu işletmeyi yönettiğiniz için alıyorsunuz.",

  // ---- Customer cancellation
  "cancellation.preview": "{business} işletmesindeki {service} randevunuz iptal edildi",
  "cancellation.heroAlt": "Randevu iptal edildi – Turkan Abla",
  "cancellation.eyebrow": "RANDEVU İPTAL EDİLDİ",
  "cancellation.heading": "Randevunuz\niptal edildi",
  "cancellation.subheading": "Ayrıntılar aşağıda, {name}",
  "cancellation.intro":
    "Aşağıdaki randevu iptal edildi; yapmanız gereken başka bir şey yok. Dilediğiniz zaman yeni bir randevu alabilirsiniz.",
  "cancellation.introRefunded":
    "Aşağıdaki randevu iptal edildi ve çevrimiçi ödediğiniz {amount} kartınıza iade edildi. İadenin hesabınıza yansıması genellikle 5–10 iş günü sürer. Dilediğiniz zaman yeni bir randevu alabilirsiniz.",
  "cancellation.introRefundOwed":
    "Aşağıdaki randevu iptal edildi. Çevrimiçi ödediğiniz {amount} tutarını {business} size iade edecek. {business} sizinle iletişime geçmezse lütfen doğrudan onlara ulaşın.",
  "cancellation.detailsTitle": "İptal edilen randevu",
  "cancellation.cta": "Yeni randevu al",
  "cancellation.outro":
    "Bu bir hataysa ya da sorularınız varsa lütfen doğrudan {business} ile iletişime geçin.",
  "cancellation.introRefundOwedClosed":
    "{business} hesabını kapattığı için aşağıdaki randevu iptal edildi. Çevrimiçi ödediğiniz {amount} tutarını {business} size iade edecek.",
  "cancellation.outroBusinessClosed":
    "{business}, Turkan Abla hesabını kapattı; artık burada randevu almıyor. Bu randevu için çevrimiçi bir ödeme yaptıysanız tutar kendiliğinden kartınıza geri döner, sizin bir şey yapmanıza gerek yok. Turkan Abla'da başka bir uzman bulabilirsiniz.",
  "cancellation.outroBusinessClosedOwed":
    "{business}, Turkan Abla hesabını kapattı; artık burada randevu almıyor. Çevrimiçi ödediğiniz tutarı {business} kartınıza iade edecek. Turkan Abla'da başka bir uzman bulabilirsiniz.",

  // ---- Reschedule
  "reschedule.preview": "{business} işletmesindeki randevunuz {date} tarihine taşındı",
  "reschedule.heroAlt": "Randevu ertelendi – Turkan Abla",
  "reschedule.eyebrow": "RANDEVU GÜNCELLENDİ",
  "reschedule.heading": "Randevunuzun\nsaati değişti",
  "reschedule.subheading": "Güncel bilgileriniz aşağıda, {name}",
  "reschedule.intro":
    "Randevunuz ertelendi. Lütfen takviminizi aşağıdaki yeni bilgilerle güncelleyin.",
  "reschedule.detailsTitle": "Güncellenen randevu",
  "reschedule.cta": "Randevularımı gör",
  "reschedule.outro":
    "Bu saat size uygun değilse panelinizden yeniden erteleyebilir ya da doğrudan {business} ile iletişime geçebilirsiniz.",

  // ---- Review request
  "review.preview": "{business} işletmesindeki {service} deneyiminizi paylaşın",
  "review.heroAlt": "Teşekkürler – Turkan Abla",
  "review.eyebrow": "TEŞEKKÜRLER",
  "review.heading": "Ziyaretiniz için\nteşekkür ederiz",
  "review.subheading": "{service} hizmetinden memnun kaldığınızı umarız, {name}",
  "review.intro":
    "{business} işletmesini tercih ettiğiniz için teşekkür ederiz. Görüşleriniz diğer müşterilerin güvenle seçim yapmasına yardımcı olur. Ayrıca {staff} için neyin iyi gittiğini gösterir. Deneyiminizi paylaşmak için lütfen birkaç dakikanızı ayırın.",
  "review.cta": "Sonraki randevunuzu alın",
  "review.outro":
    "Turkan Abla’yı tercih ettiğiniz için teşekkür ederiz. Geçmiş randevularınıza her zaman hesabınızdan ulaşabilirsiniz.",

  // ---- Waitlist
  "waitlist.preview": "{date} tarihinde {service} için bir randevu saati açıldı",
  "waitlist.heroAlt": "Bir randevu saati açıldı – Turkan Abla",
  "waitlist.eyebrow": "BEKLEME LİSTESİ",
  "waitlist.heading": "Bir randevu saati\naçıldı",
  "waitlist.subheading": "Bir randevu iptal edildi, {name}",
  "waitlist.intro":
    "{business} işletmesinde {date} tarihli {service} randevusu için bekleme listesindesiniz. Az önce bir randevu iptal edildi ve o gün bir saat boşaldı. Aşağıdan bu saati alabilirsiniz.",
  "waitlist.cta": "Bu saati al",
  "waitlist.outro":
    "İptal edilen saatler genellikle hızla doluyor; bu nedenle ilk sizin haberiniz olsun istedik.",

  // ---- Rebook
  "rebook.preview": "{business} işletmesinden sonraki {service} randevunuzu alın",
  "rebook.heroAlt": "Sonraki randevunuz – Turkan Abla",
  "rebook.eyebrow": "SONRAKİ RANDEVUNUZ",
  "rebook.heading": "Sonraki randevunuzu\nalın",
  "rebook.subheading": "Yeniden randevu alma zamanı, {name}",
  "rebook.intro":
    "{business} işletmesinde {staff} ile aldığınız son {service} randevusunun üzerinden birkaç hafta geçti. Aşağıdan size uygun bir saat seçerek yeni randevunuzu alabilirsiniz.",
  "rebook.cta": "Yeniden randevu al",
  "rebook.outro": "Randevularınızı istediğiniz zaman hesabınızdan yönetebilirsiniz.",

  // ---- Win-back
  "winBack.preview": "{business} işletmesinden sonraki randevunuzu dilediğiniz zaman alabilirsiniz",
  "winBack.heroAlt": "Sizi yeniden bekliyoruz – Turkan Abla",
  "winBack.eyebrow": "SONRAKİ ZİYARETİNİZ",
  "winBack.heading": "Sizi yeniden\nağırlamak isteriz",
  "winBack.subheading": "Uzun zaman oldu, {name}",
  "winBack.intro":
    "{business} işletmesinde sizi birkaç aydır göremedik; yeniden ağırlamaktan memnuniyet duyarız. Size uygun olan zamanda yeni randevunuzu alabilirsiniz.",
  "winBack.cta": "Randevu al",
  "winBack.outro": "Sizi yeniden görmeyi umuyoruz.",

  // ---- BookingConfirmationEmail
  "confirm.preview": "Randevunuz onaylandı – {date} tarihinde {service} ({business})",
  "confirm.heroAlt": "Randevu onaylandı – Turkan Abla",
  "confirm.heading": "Randevunuz\nonaylandı",
  "confirm.subheading": "Sizi ağırlamaktan memnuniyet duyacağız, {name}",
  "confirm.intro":
    "Randevunuz oluşturuldu. Bilgileriniz aşağıda yer alıyor. Lütfen bu e-postayı kayıtlarınız için saklayın.",
  "confirm.detailsTitle": "Randevu bilgileri",
  "confirm.depositPaid": "{amount} ödendi",
  "confirm.cta": "Randevuyu ertele",
  "confirm.deadlineNote":
    "Değişiklik ya da iptal gerekirse, iptal ücreti ödememek için lütfen {deadline} tarihine kadar yapın.",
  "confirm.outro":
    "Sorularınız varsa lütfen doğrudan {business} ile iletişime geçin ya da bu e-postayı yanıtlayın.",

  // ---- AppointmentReminderEmail
  "reminderEmail.preview":
    "Hatırlatma: {business} işletmesindeki {service} randevunuz yarın saat {time}",
  "reminderEmail.heroAlt": "Randevu hatırlatması – Turkan Abla",
  "reminderEmail.eyebrow": "RANDEVU HATIRLATMASI",
  "reminderEmail.heading": "Randevunuz\nyarın",
  "reminderEmail.subheading": "Sizi yarın bekliyoruz, {name}",
  "reminderEmail.intro":
    "Yarınki randevunuzu hatırlatmak isteriz. Randevunuzun özeti aşağıda yer alıyor.",
  "reminderEmail.detailsTitle": "Randevunuz",
  "reminderEmail.cta": "Randevumu gör",
  "reminderEmail.outro":
    "Bir değişiklik mi gerekiyor? Lütfen en kısa sürede panelinizden yapın ya da {business} ile iletişime geçin.",
  "reminderEmail.signoff": "Yarın görüşmek üzere.",

  // ---- BusinessWelcomeEmail
  "businessWelcome.preview":
    "Turkan Abla’ya hoş geldiniz – {business} için sıradaki adımlar",
  "businessWelcome.heroAlt": "Turkan Abla ile işletmenizi büyütün",
  "businessWelcome.eyebrow": "İŞLETMELER İÇİN TURKAN ABLA",
  "businessWelcome.heading": "Turkan Abla’ya\nhoş geldiniz",
  "businessWelcome.subheading":
    "{business} işletmesini verimli yönetmek için ihtiyacınız olan her şey",
  "businessWelcome.intro":
    "{business} işletmesini Turkan Abla’da ağırlamaktan memnuniyet duyuyoruz. Araçlarımız günlük işlerinizi kolaylaştırır ve yeni müşteriler bulmanıza yardımcı olur.",
  "businessWelcome.cardTitle": "Sıradaki adımlarınız",
  "businessWelcome.step1Label": "Kontrol listenizi tamamlayın:",
  "businessWelcome.step1Body": "Bir fotoğraf, işletme bilgilerinizi ve politikalarınızı ekleyin, ardından Yayına al düğmesine basın. O zamana kadar sayfanız herkese açık değildir",
  "businessWelcome.step2Label": "Hizmetlerinizi ekleyin:",
  "businessWelcome.step2Body": "Hizmetlerinizi, her birinin süresini ve fiyatını ekleyin",
  "businessWelcome.step3Label": "Ekibinizi davet edin:",
  "businessWelcome.step3Body": "Çalışanlarınız kendi takvimlerini yönetsin",
  "businessWelcome.step4Label": "Müşteriler nasıl öder:",
  "businessWelcome.step4Body": "Salonunuzda nakit, çevrimiçi kart ya da ikisi birden. Kart için kendi Stripe hesabınızı bağlayın: ödemeler doğrudan size geçer ve komisyon almıyoruz.",
  "businessWelcome.step4BodyCash": "Müşterileriniz ödemeyi size yerinde yapar. Hiçbir zaman komisyon alınmaz.",
  // Turkey (flat membership): no Stripe payouts to set up - the fourth step is the membership.
  "businessWelcome.cta": "Panelinize gidin",
  "businessWelcome.outro": "Kurulum sırasında yardıma ihtiyacınız olursa bu e-postayı yanıtlamanız yeterli; destek ekibimiz size yardımcı olur.",
  "businessWelcome.signoff": "Turkan Abla’da başarılar dileriz.",

  // ---- CustomerWelcomeEmail
  "customerWelcome.preview":
    "Turkan Abla’ya hoş geldiniz – sonraki randevunuzu bulun ve alın",
  "customerWelcome.heroAlt": "Turkan Abla’ya hoş geldiniz",
  "customerWelcome.heading": "Turkan Abla’ya\nhoş geldiniz",
  "customerWelcome.subheading": "Güzellik ve bakım randevularınızı bulun ve alın",
  "customerWelcome.intro": "Turkan Abla’ya hoş geldiniz. Artık bölgenizdeki salonlar ve uzmanlarla güzellik ve bakım randevularınızı tek bir hesap üzerinden bulabilir, alabilir ve yönetebilirsiniz.",
  "customerWelcome.cardTitle": "Başlarken",
  "customerWelcome.step1Label": "Keşfedin:",
  "customerWelcome.step1Body": "Yakınınızdaki salonlara ve bağımsız uzmanlara göz atın",
  "customerWelcome.step2Label": "Çevrimiçi randevu alın:",
  "customerWelcome.step2Body": "Güncel müsaitlikten bir saat seçin ve saniyeler içinde onaylayın",
  "customerWelcome.step3Label": "Kuponlar:",
  "customerWelcome.step3Body": "Sunulan kuponlara ve paketlere göz atın",
  "customerWelcome.step4Label": "Yönetin:",
  "customerWelcome.step4Body":
    "Yaklaşan randevularınızı görüntüleyin, erteleyin ya da iptal edin",
  "customerWelcome.cta": "İlk randevunuzu alın",
  "customerWelcome.outro":
    "Yardıma ihtiyacınız olursa bu e-postayı yanıtlayabilir ya da Yardım Merkezimizi ziyaret edebilirsiniz.",
  "customerWelcome.signoff":
    "Randevularınıza ve makbuzlarınıza her zaman hesabınızdan ulaşabilirsiniz.",

  // ---- StaffInviteEmail
  "staffInvite.preview": "{business} işletmesindeki çalışan hesabınızı oluşturun",
  "staffInvite.heroAlt": "Ekip daveti – Turkan Abla",
  "staffInvite.heading": "Ekibe\nhoş geldiniz",
  "staffInvite.subheading": "{business} sizi ekibine katılmaya davet etti",
  "staffInvite.intro": "{business} ekibine katılmak için daveti kabul edin ve bu e-posta adresine gönderilen kodu girin.",
  "staffInvite.cardTitle": "Neler yapabileceksiniz",
  "staffInvite.point1": "Yalnızca size atanan randevuları görüntüleyin",
  "staffInvite.point2": "Yıllık izin ve diğer izin günlerinizi ekleyin",
  "staffInvite.point3": "Çalışma saatlerinizi güncelleyin",
  "staffInvite.point4": "Mesleki profilinizi oluşturun",
  "staffInvite.cta": "Daveti kabul et ve hesap oluştur",
  "staffInvite.outro":
    "Sorularınız varsa lütfen {business} ekibindeki yöneticinizle görüşün.",
  "staffInvite.signoff": "Birlikte çalışmak dileğiyle.",

  // ---- VoucherPurchaseEmail
  "voucher.preview": "{title} kuponunuz hazır – kod {code}",
  "voucher.heroAlt": "Kupon satın alındı – Turkan Abla",
  "voucher.heading": "Kuponunuz\nhazır",
  "voucher.subheading": "Kendiniz kullanın ya da hediye edin",
  "voucher.intro":
    "{business} işletmesinden {title} kuponunu {amount} karşılığında satın aldığınız için teşekkür ederiz. Kullanmak için aşağıdaki kodu işletmede gösterin.",
  "voucher.codeLabel": "KUPON KODUNUZ",
  "voucher.codeHint": "Kullanmak için bu kodu {business} ekibine gösterin",
  "voucher.summaryTitle": "Satın alma özeti",
  "voucher.cta": "Kuponlarımı gör",
  "voucher.outro": "Kuponlarınıza her zaman hesabınızdan ulaşabilirsiniz.",

  // ---- Hediye kartı
  "subject.giftCard": "{business} için {amount} tutarında hediye kartınız",
  "giftCard.preview": "{business} için {amount} tutarında hediye kartı – kod içeride",
  "giftCard.heroAlt": "Hediye kartı – Turkan Abla",
  "giftCard.eyebrow": "Hediye kartı",
  "giftCard.heading": "Hediye kartınız\nhazır",
  "giftCard.subheading": "{business} için {amount}",
  "giftCard.introIssued": "{business} size {amount} tutarında bir hediye kartı gönderdi.",
  "giftCard.introBought": "{business} için {amount} tutarındaki hediye kartınız burada.",
  "giftCard.introGift": "{from} size {business} için {amount} tutarında bir hediye kartı gönderdi.",
  "giftCard.howToUse": "Nasıl kullanılır: Kodu {business} işletmesinde gösterin ya da işletmenin çevrimiçi mağazasında ödeme yaparken girin. Bakiye bitene kadar parça parça harcayabilirsiniz.",
  "giftCard.detailsTitle": "Hediye kartı bilgileri",
  "giftCard.detail.code": "Hediye kartı kodu",
  "giftCard.detail.value": "Tutar",
  "giftCard.detail.business": "İşletme",
  "giftCard.detail.expires": "Son geçerlilik tarihi",
  "giftCard.detail.message": "Mesaj",
  "giftCard.cta": "{business} sayfasına gidin",
  "giftCard.outro": "Bu kodu bilen herkes bakiyeyi kullanabilir. Kodu nakit gibi saklayın.",

  // ---- SMS
  "sms.confirmation":
    "Merhaba {name}, {business} işletmesindeki {service} randevunuz {date} saat {time} için onaylandı. Yönetmek için: {url}",
  "sms.reminder":
    "Merhaba {name}, hatırlatma: {business} işletmesindeki {service} randevunuz {date} saat {time}.",
};

export const emailMessages: Messages<typeof en> = { en, tr };
