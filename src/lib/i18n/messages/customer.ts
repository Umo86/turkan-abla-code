/**
 * The customer account: sign in / register / verify, the onboarding wizard, the
 * dashboard and its six tabs, My Bookings, and the shared ProfilePage that the
 * business and staff dashboards mount too.
 *
 * Also holds the DISPLAY LABEL maps for values that are stored as data and must
 * never be translated at the source: booking status, order status, voucher
 * status, delivery mode, preferred language, accessibility need and preferred
 * time. The English value stays byte-identical in the database; only the label
 * shown on screen changes language.
 *
 * Read the style rules in ../t.ts before adding a Turkish value.
 */

import type { Messages, TrOf } from "../t.ts";

const en = {
  // =========================================================================
  // Sign in / register / reset / email OTP  (src/app/customer/page.tsx)
  // =========================================================================
  "auth.portal": "Customer account",
  "auth.signInTitle": "Sign in",
  "meta.authTitle": "Sign in or create an account | Turkan Abla",
  "meta.authDescription": "Sign in to Turkan Abla with a 6-digit email code, or create a free customer account to book beauty and wellness appointments.",
  "meta.onboardingTitle": "Set up your profile | Turkan Abla",
  "meta.dashboardTitle": "My account | Turkan Abla",
  "auth.tabSignIn": "Sign in",
  "auth.tabSignUp": "Sign up",
  "auth.field.fullName": "Full name",
  "auth.field.email": "Email address",
  "auth.field.mobile": "Mobile number",
  // Shown when she arrives here from the "Post a job" form.
  "auth.jobSaved": "Your job is saved. Sign in or create an account to post it.",
  "auth.field.password": "Password",
  "auth.field.confirmPassword": "Confirm password",
  "auth.field.countryCode": "Country calling code",
  "auth.showPassword": "Show password",
  "auth.hidePassword": "Hide password",
  "auth.forgotPassword": "Forgot password?",
  "auth.signingIn": "Signing in…",
  "auth.creatingAccount": "Creating account…",
  "auth.createAccount": "Create account",
  // Rendered by splitting on the two tokens so each language keeps its own word
  // order - Turkish puts the verb last, so a lead/link/tail split would break.
  "auth.consent": "I agree to the {terms} and acknowledge the {privacy}.",
  "auth.consent.terms": "Terms",
  "auth.consent.privacy": "Privacy Policy",
  "auth.hero.title": "Keep your appointments within reach",
  "auth.hero.body":
    "Book appointments, manage changes and keep your booking history in one place.",
  "auth.hero.imageAlt": "Customer sign in",

  // ---- auth errors
  "auth.error.unsafeInput": "Please remove any special characters or HTML from this field.",
  "auth.error.weakPassword": "Please choose a stronger password.",
  "auth.error.passwordMismatch": "Passwords do not match.",
  "auth.error.invalidPhone": "Enter a valid mobile number for the country code you selected.",
  "auth.error.acceptTerms": "Please accept the Terms and confirm you have read the Privacy Policy.",
  // Was "A user is already using this phone number or email address" - no full
  // stop, and it read as though a stranger were holding the details hostage.
  "auth.error.accountExists": "An account already exists with this phone number or email address. Try signing in instead.",
  "auth.error.emailRateLimit":
    "Too many emails requested. Please wait a minute and try again.",
  "auth.error.registerFailed": "We couldn’t create your account. Please try again.",
  "auth.error.invalidEmail": "Please enter a valid email address.",
  "auth.error.sendCodeFailed": "We couldn’t send a code to the new email address. Please try again.",
  "auth.error.codeMismatch": "That code did not match. Please check it and try again.",
  "auth.error.resendFailed": "We couldn’t resend the code. Please try again.",
  "auth.error.invalidCredentials": "Incorrect email address or password. Please try again.",
  "auth.error.emailFirst": "Please enter your email address first.",
  "auth.error.resetFailed": "We couldn’t send the reset email. Please try again.",
  "auth.changeEmail": "Change email",

  // ---- verification screen
  "auth.notice.codeSent": "A new 6-digit verification code has been sent to {email}.",
  "auth.status.sendingCode": "Sending a 6-digit code…",
  "auth.status.newCodeSent": "A new code has been sent. Please use the code from the most recent email.",
  "auth.status.notVerified":
    "Your email address is not verified yet. Enter the code we sent, or request a new one.",
  "auth.verify.emailLabel": "Email",
  "auth.verify.emailVerified": "Email verified",
  "auth.verify.codeSentTo": "Code sent to {email}",
  "auth.verify.yourEmail": "your email address",
  "auth.verify.heading": "Enter your 6-digit verification code",
  "auth.verify.body":
    "We’ve sent a 6-digit verification code to {email}. Enter it below to verify your email address.",
  "auth.verify.newEmailLabel": "Enter a new email address",
  "auth.verify.updateAndResend": "Update email and send a new code",
  "auth.verify.codeLabel": "6-digit code",
  "auth.verify.verifying": "Verifying code…",
  "auth.verify.submit": "Verify email",
  "auth.verify.resendIn": "Resend available in {seconds}s",
  "auth.verify.resend": "Resend 6-digit code",

  // ---- password reset request
  "auth.reset.title": "Reset password",
  "auth.reset.checkEmail": "Check your email",
  "auth.reset.sentBody": "If an account exists for that address, a password reset email has been sent.",
  "auth.reset.backToSignIn": "Back to sign in",
  "auth.reset.intro": "Enter your email address and we’ll send you a link to reset your password.",
  "auth.reset.sending": "Sending…",
  "auth.reset.send": "Send reset link",

  // =========================================================================
  // Choose a new password  (src/app/reset-password/page.tsx)
  // =========================================================================
  "resetPassword.title": "Choose a new password",
  "resetPassword.newPassword": "New password",
  "resetPassword.confirmPassword": "Confirm password",
  "resetPassword.updating": "Updating…",
  "resetPassword.submit": "Update password",
  "resetPassword.tooShort": "Use at least 6 characters for your password.",
  "resetPassword.updatedTitle": "Password updated",
  "resetPassword.updatedBody": "You can now sign in with your new password.",
  "resetPassword.customerSignIn": "Customer sign in",
  "resetPassword.businessSignIn": "Business sign in",
  "resetPassword.invalidLink":
    "This reset link is invalid or has expired. Please request a new one from the sign-in page.",
  "resetPassword.failed": "We couldn’t update your password. Please request a new reset link.",

  // =========================================================================
  // Onboarding wizard  (src/app/customer/onboarding/page.tsx)
  // =========================================================================
  "onboarding.eyebrow": "Your profile",
  "onboarding.title": "Tell us what suits you",
  "onboarding.subtitle": "A few details help us recommend salons and professionals that suit you.",
  "onboarding.finish": "Show my matches",
  "onboarding.finishBookingFirst": "Save and finish my booking",
  "onboarding.stepOf": "Step {step} of 4",
  "onboarding.loadingProfile": "Loading your profile…",
  "onboarding.step1.title": "Your essentials",
  "onboarding.step1.subtitle": "The basics for your account. You can change them later from your profile.",
  "onboarding.field.fullName": "Full name",
  "onboarding.field.dob": "Date of birth",
  "onboarding.confirmBirthday": "I can confirm this is my real birthday.",
  // Marketing consent (UK GDPR / PECR): granular per channel, always unticked,
  // never bundled with terms, and the note names the controller, the purpose
  // and both withdrawal routes. The old single pre-ticked key is gone.
  "marketing.emailOptIn": "Email me offers and news about services on Turkan Abla.",
  "marketing.smsOptIn": "Text me offers and news about services on Turkan Abla.",
  "marketing.note":
    "Optional. Turkan Abla sends offers and news about services on the platform only through the channels you tick. You can withdraw your consent at any time in your account settings or from any message we send.",
  "profile.marketing.title": "Marketing preferences",
  "profile.marketing.description":
    "Choose how Turkan Abla may send you offers and news about services on the platform. Changes take effect immediately.",
  "profile.marketing.email": "Email offers and news",
  "profile.marketing.sms": "Text-message offers and news",
  "profile.marketing.saved": "Your marketing preferences have been saved.",
  "profile.marketing.saveFailed": "Your marketing preferences could not be saved. Please try again.",
  "onboarding.step2.title": "What are you looking for?",
  "onboarding.step2.subtitle": "Select everything that interests you. You can change this later.",
  "onboarding.whereService": "Where would you like the service?",
  "onboarding.step3.title": "Location, postcode and timing",
  "onboarding.step3.subtitle": "Select your country, city, area and postcodes to help us recommend salons and professionals near you.",
  "onboarding.howSoon": "How soon?",
  "onboarding.step4.title": "Optional preferences",
  "onboarding.step4.subtitle": "These help us suggest salons and professionals that suit you.",
  // Was a comma splice: "UK and Turkey are now active, more European countries
  // are coming soon."
  "onboarding.countriesNotice":
    "Find Turkish-speaking beauty professionals anywhere. You can join from any country.",
  "onboarding.error.name": "Please enter your name.",
  "onboarding.error.dob": "Please enter your date of birth.",
  "onboarding.error.confirmBirthday": "Please tick the box to confirm this is your real birthday.",
  "onboarding.error.services":
    "Please choose at least one service and where you would like to receive it.",
  "onboarding.error.city": "Please select or enter the city where you want to search.",
  "onboarding.error.saveFailed": "We couldn’t save your answers. Please try again.",
  "onboarding.error.saveFailedShort": "We couldn’t save your answers. Please try again.",

  // ---- onboarding celebration  (src/components/OnboardingCelebration.tsx)
  "celebration.phrase1": "Setting up your account…",
  "celebration.phrase2": "Finding salons that match what you asked for…",
  "celebration.phrase3": "Preparing your rewards and loyalty benefits…",
  "celebration.phrase4": "Almost there…",
  "celebration.allSet": "Your account is ready",
  "celebration.welcomeNamed": "Welcome, {name}",
  "celebration.welcome": "Welcome to Turkan Abla",
  "celebration.goToDashboard": "Go to my dashboard",

  // =========================================================================
  // Shared preference vocabulary (onboarding + ProfilePage)
  // =========================================================================
  "prefs.preferredTimes": "Preferred appointment times",
  "prefs.languages": "Preferred languages",
  "prefs.accessibility": "Accessibility requirements",
  "prefs.practitioner": "Practitioner preference",
  "practitioner.noPreference": "No preference",
  "practitioner.woman": "Female practitioner",
  "practitioner.man": "Male practitioner",
  "timing.asap": "As soon as possible",
  "timing.thisWeek": "This week",
  "timing.thisMonth": "This month",
  "timing.flexible": "I am flexible",

  // Label maps. The ids and the English strings on the left of each map are
  // persisted in recommendation_preferences, so only these labels change.
  "delivery.physical": "At the business’s location",
  "delivery.mobile": "At my home (mobile service)",
  "delivery.online": "Online",
  "language.english": "English",
  "language.turkish": "Turkish",
  "language.russian": "Russian",
  "language.bulgarian": "Bulgarian",
  "language.arabic": "Arabic",
  "language.french": "French",
  "language.german": "German",
  "accessibility.stepFree": "Step-free access",
  "accessibility.quiet": "Quiet appointment",
  "accessibility.wheelchair": "Wheelchair space",
  "accessibility.hearing": "Hearing support",
  "accessibility.visual": "Visual support",
  "time.weekdayMornings": "Weekday mornings",
  "time.weekdayAfternoons": "Weekday afternoons",
  "time.evenings": "Evenings",
  "time.weekends": "Weekends",

  // =========================================================================
  // Stored enums rendered on screen - LABELS ONLY
  // =========================================================================
  // Booking status labels (status.booked … status.no_show) live in
  // messages/booking.ts, which MyBookings merges in - they are shared with the
  // booking flow and the business diary, so there is one set, not three.
  "orderStatus.pending": "Pending",
  "orderStatus.processing": "Processing",
  "orderStatus.ready": "Ready",
  "orderStatus.shipped": "Shipped",
  "orderStatus.completed": "Completed",
  "orderStatus.cancelled": "Cancelled",

  "voucherStatus.valid": "Valid",
  "voucherStatus.redeemed": "Redeemed",
  "voucherStatus.expired": "Expired",

  "tier.bronze": "Bronze",
  "tier.silver": "Silver",
  "tier.gold": "Gold",

  // =========================================================================
  // Dashboard  (src/app/customer/dashboard/page.tsx)
  // =========================================================================
  "dashboard.notFound.title": "Profile not found",
  "dashboard.notFound.body":
    "We could not find your customer profile. Please complete your account setup to continue.",
  "dashboard.notFound.cta": "Complete setup",
  "dashboard.accountHolder": "Account holder",
  "dashboard.defaultName": "Customer account",
  "dashboard.avatarAlt": "Profile picture",
  "dashboard.memberSince": "Joined {date}",
  "dashboard.yourAccount": "Your account",
  "dashboard.tab.overview": "Overview",
  "dashboard.tab.bookings": "My Bookings",
  "dashboard.tab.vouchers": "My Vouchers",
  "dashboard.tab.purchases": "Gift Cards and Purchases",
  "dashboard.tab.reviews": "My Reviews",
  "dashboard.tab.jobs": "My Jobs",
  "dashboard.tab.settings": "Profile and settings",
  "dashboard.reviews.toReview": "Waiting for your review",
  "dashboard.reviews.write": "Write a review",
  // r57: the business's reply under the customer's own review. {name} is the business name.
  "dashboard.reviews.replyFrom": "Reply from {name}",
  "dashboard.reviews.replyDate": "Replied on {date}",
  "dashboard.birthday.title": "Happy birthday, {name}.",
  "dashboard.birthday.body":
    "We hope you enjoy the day. Your appointments and vouchers are always available in your account.",

  "relativeDay.today": "Today",
  "relativeDay.tomorrow": "Tomorrow",
  "relativeDay.inDays": { one: "In 1 day", other: "In {count} days" },

  "dashboard.next.eyebrow": "Next appointment",
  "dashboard.next.manage": "Manage booking",
  "dashboard.next.viewSalon": "View business",
  "dashboard.next.more": {
    one: "1 more appointment booked after this.",
    other: "{count} more appointments booked after this.",
  },
  "dashboard.next.empty.title": "No appointments booked",
  "dashboard.first.title": "Book your first appointment",
  "dashboard.next.empty.body":
    "When you book an appointment it will appear here with the date, the time and how to reach the business.",
  "dashboard.next.empty.cta": "Find an appointment",

  "dashboard.stat.upcoming": "Upcoming",
  "dashboard.stat.appointments": { one: "appointment", other: "appointments" },
  "dashboard.stat.activeVouchers": "Active vouchers",
  "dashboard.stat.giftCredit": "Gift card credit",
  "dashboard.stat.purchases": "Purchases",
  "dashboard.stat.reviewsWritten": { one: "1 review written", other: "{count} reviews written" },

  "dashboard.loyalty.title": "Loyalty",
  "dashboard.loyalty.points": {
    one: "{points} points earned at 1 salon",
    other: "{points} points earned across {count} salons",
  },
  "dashboard.loyalty.toNextTier": "{points} more points to reach {tier}.",
  "dashboard.loyalty.maxTier": "You’ve reached the highest tier.",
  "dashboard.loyalty.balances": "Loyalty balances",
  "dashboard.loyalty.pointsValue": "{points} points",
  "dashboard.loyalty.pointsRate": "100 points = {amount}",

  "dashboard.rec.title": "Recommended for you",
  "dashboard.rec.subtitle": "Matched to your preferred services and availability.",
  "dashboard.rec.subtitleWithLocation":
    "Matched to {location}, your preferred services and availability.",
  "dashboard.rec.viewAll": "View all →",
  "dashboard.rec.match": "{percent}% match",
  "dashboard.rec.from": "From {price}",
  "dashboard.rec.viewDetails": "View details",
  "dashboard.rec.viewAndBook": "View and book",
  "dashboard.rec.empty.title": "No businesses currently match your interests.",
  "dashboard.rec.empty.body": "Try updating your interests to see more salons and professionals.",
  "dashboard.rec.empty.cta": "Update my interests",

  "dashboard.vouchers.empty.title": "No vouchers yet",
  "dashboard.vouchers.empty.body": "Vouchers you buy from the Offers page will appear here.",
  "dashboard.vouchers.empty.cta": "Browse offers",
  "dashboard.vouchers.purchased": "Purchased {date}",
  "dashboard.vouchers.sessions": "{remaining} of {total} sessions remaining",

  "dashboard.purchases.empty.title": "No purchase history",
  "dashboard.purchases.empty.body": "Your receipts and gift card purchases will appear here.",
  "dashboard.purchases.item": "Purchase",
  "dashboard.purchases.giftCodes": "Your gift card codes",
  "dashboard.purchases.giftCodesHint": "Show a code at the business, or enter it when you pay in its shop. Keep the codes private: anyone with a code can use its balance.",
  "dashboard.giftWallet": "Gift-card wallet",
  "dashboard.giftBalance": "Balance: {amount}",
  "dashboard.referral.title": "Refer a friend",
  "dashboard.referral.body":
    "Share your link. When a friend you refer completes their first booking, you both earn 500 loyalty points.",

  "dashboard.reviews.empty.title": "No reviews yet",
  "dashboard.reviews.empty.body":
    "Once you have completed an appointment you can leave a review for the professional here.",

  // =========================================================================
  // My Bookings  (src/components/MyBookings.tsx)
  // =========================================================================
  "bookings.empty.title": "No appointments yet",
  "bookings.empty.body": "Browse salons and book your first appointment.",
  "bookings.empty.cta": "Browse salons",
  "bookings.upcoming": "Upcoming",
  "bookings.nothingUpcoming": "You have no upcoming appointments. New bookings will appear here.",
  "bookings.pastAndCancelled": "Past and cancelled",
  "bookings.withStaff": "{business} · with {staff}",
  "bookings.when": "{date} at {time}",
  "bookings.reschedule": "Reschedule",
  "bookings.cancelBooking": "Cancel",
  "bookings.cancelFailed": "We couldn’t cancel the booking. Please try again.",
  "bookings.cancelDialog.title": "Cancel this appointment?",
  "bookings.cancelDialog.message":
    "{service} on {date} at {time} will be cancelled. The business will be told.",
  "bookings.cancelDialog.confirm": "Cancel appointment",
  "bookings.cancelDialog.keep": "Keep the appointment",
  // Inside the notice period: said before the customer confirms (r56 R4).
  // The server refuses a late cancel, so there is no confirm button then.
  "bookings.cancelDialog.tooLateTitle": "You can't cancel this online",
  "bookings.cancelDialog.tooLate": {
    one: "{business} asks for at least {count} day’s notice to cancel. The free cancellation time has passed. Please contact {business} directly.",
    other: "{business} asks for at least {count} days’ notice to cancel. The free cancellation time has passed. Please contact {business} directly.",
  },
  "bookings.cancelDialog.tooLateHours": {
    one: "{business} asks for at least {count} hour’s notice to cancel. The free cancellation time has passed. Please contact {business} directly.",
    other: "{business} asks for at least {count} hours’ notice to cancel. The free cancellation time has passed. Please contact {business} directly.",
  },
  "bookings.cancelDialog.close": "Close",

  "reschedule.title": "Reschedule",
  "reschedule.tooLate": {
    one: "{business} asks for at least {count} day’s notice to move an appointment, so this one can no longer be moved online. Please contact {business} directly.",
    other: "{business} asks for at least {count} days’ notice to move an appointment, so this one can no longer be moved online. Please contact {business} directly.",
  },
  "reschedule.tooLateHours": {
    one: "{business} asks for at least {count} hour’s notice to move an appointment, so this one can no longer be moved online. Please contact {business} directly.",
    other: "{business} asks for at least {count} hours’ notice to move an appointment, so this one can no longer be moved online. Please contact {business} directly.",
  },
  "reschedule.subtitle": "{service} with {staff} at {business}",
  "reschedule.pickDate": "Pick a new date",
  "reschedule.loadFailed": "We couldn’t load availability. Please try again.",
  "reschedule.noSlots": "There are no free slots on this day. Please choose another date.",
  "reschedule.failed": "We couldn’t reschedule. Please try again.",
  "reschedule.moveTo": "Move to {date} at {time}",
  "reschedule.selectTime": "Select a new time",

  // =========================================================================
  // Confirm / delete dialogs
  // =========================================================================
  "delete.title": "Confirm deletion",
  "delete.cannotUndo": "This action cannot be undone.",
  "delete.aboutLead": "You are about to delete",
  "delete.aboutTail": ".",
  // The word typed to confirm stays "delete" in both languages: it is compared
  // against a literal, so translating it would lock Turkish users out.
  "delete.confirmLead": "To confirm, type the word",
  "delete.confirmTail": "below.",
  "delete.placeholder": "Type “delete” to confirm",
  "delete.confirm": "Yes, delete",

  // =========================================================================
  // ProfilePage  (shared by customer, business and staff)
  // =========================================================================
  "profile.loading": "Loading profile…",
  "profile.tab.personal": "Personal details",
  "profile.tab.security": "Security",
  "profile.tab.billing": "Billing",
  "profile.tab.danger": "Delete account",

  "profile.essentials.title": "Essentials and profile picture",
  "profile.essentials.subtitle": "Your personal details and profile picture preferences.",
  "profile.field.fullName": "Full name",
  "profile.field.nickname": "Nickname (how we’ll greet you)",
  "profile.field.dob": "Date of birth",
  "profile.field.sex": "Sex",
  "profile.sex.select": "Select…",
  "profile.sex.female": "Female",
  "profile.sex.male": "Male",
  "profile.sex.other": "Other / prefer not to say",

  "profile.location.title": "Location, postcode and timing",
  "profile.location.subtitle": "Where you are, and how soon you usually want appointments.",
  "profile.location.titleBusiness": "Location and address",
  "profile.location.subtitleBusiness": "Where you are based. Filled in from your sign-up answers. Change anything that is out of date.",
  "profile.howSoon": "How soon do you need appointments?",
  "profile.addressLine": "Address line (used for billing)",
  "profile.addressPlaceholder": "e.g. 10 Downing Street",
  "profile.addressLineBusiness": "Street address",

  "profile.services.title": "Services and service locations",
  "profile.services.subtitle":
    "Select what you’re looking for and where you’d like to receive services.",
  "profile.serviceInterests": "Service interests",

  "profile.comfort.title": "Comfort and practitioner preferences",
  "profile.comfort.subtitle":
    "Fine-tune your appointment times, languages and practitioner requirements.",

  "profile.saving": "Saving changes…",
  "profile.save": "Save changes",
  "profile.msg.nameRequired": "Full name is required.",
  "profile.msg.disallowed": "One of your fields contains characters we cannot accept.",
  "profile.msg.dobRequired": "Date of birth is required.",
  "profile.msg.saved": "Your profile has been updated.",
  "profile.msg.saveFailed": "We couldn’t save your profile. Please try again.",

  "profile.email.title": "Email address",
  "profile.email.subtitle": "Manage and verify your account email address with a one-time code.",
  "profile.email.verified": "Verified",
  "profile.email.unverified": "Unverified",
  "profile.email.current": "Current email address",
  "profile.email.new": "New email address",
  "profile.email.newPlaceholder": "Enter a new email address…",
  "profile.email.sending": "Sending code…",
  "profile.email.sendCode": "Send verification code",
  "profile.email.otpTitle": "Enter your 6-digit code",
  "profile.email.otpBody": "Enter the 6-digit code we sent to {email}.",
  "profile.email.verifying": "Verifying code…",
  "profile.email.verifySubmit": "Verify and update email",
  "profile.email.resendIn": "Resend in {seconds}s",
  "profile.email.resend": "Resend code",
  "profile.email.sent":
    "A 6-digit verification code has been sent to {email}. Enter it below to finish the update.",
  "profile.email.updated": "Your email address has been updated and verified.",
  "profile.email.otpRequired": "Please enter the 6-digit verification code.",
  "profile.email.sendFailed": "We couldn’t send the verification code. Please try again.",
  "profile.email.verifyFailed": "Verification failed. Please check the code and try again.",

  "profile.location.postcodesCleared": "Your postcodes for the previous town ({codes}) were removed. Add the postcodes for the new town, then save.",
  "profile.phone.title": "Mobile phone number",
  "profile.phone.subtitle":
    "The contact number we keep on file. Account messages come by email; marketing texts are only sent if you switch them on.",
  "profile.phone.registered": "Registered phone number",
  "profile.phone.notSet": "Not set",
  "profile.phone.change": "Change mobile",
  "profile.phone.newTitle": "Enter your new mobile number",
  "profile.phone.save": "Save mobile number",
  "profile.phone.saved": "Mobile number updated.",
  "profile.phone.saveFailed": "We couldn’t save your mobile number. Please try again.",

  "profile.billing.title": "Billing",
  "profile.billing.body":
    "Manage your saved cards. Card details are handled entirely by Stripe. We never see or store your card number.",

  "profile.export.title": "Download my data",
  "profile.export.body":
    "Get a copy of everything Turkan Abla holds about your account (profile, bookings, orders, vouchers, reviews and consent records) as a single file in JSON format.",
  "profile.export.cta": "Download my data",
  "profile.export.working": "Preparing your export…",
  "profile.export.failed": "The export could not be prepared. Please try again.",
  "profile.danger.title": "Delete account",
  "profile.danger.body":
    "Deleting your account permanently removes your profile, bookings, purchases and reviews. This cannot be undone.",
  // Round 8 (K2): customers only. What happens to upcoming bookings: a late
  // cancellation keeps the whole online payment (deposit OR full prepayment).
  "profile.danger.customerBookings":
    "Your upcoming appointments will be cancelled and the businesses will be told. Anything you paid online for them will be refunded, except for appointments inside the business’s notice period: those payments are kept.",
  // r57: business owners only. Their Stripe subscriptions are cancelled first.
  "profile.danger.businessBilling":
    "Your paid plan, priority search placement and any other subscriptions will be cancelled at once. You will not be charged again.",
  // Round 5 (G2): sold deals / gift cards are NOT refunded by deleting.
  "profile.danger.businessUnusedSales":
    "Customers still hold {vouchers} unused deal voucher(s) and {giftCards} gift card(s) with money left. Deleting your account does not refund these. Refund the customers from your Stripe Dashboard (or honour them) before you delete.",
  "profile.danger.cta": "Delete my account",
  "profile.danger.itemName": "your account",
  "profile.danger.failed": "We couldn’t delete your account. Please try again.",
  "profile.danger.deletedTitle": "Your account has been deleted",
  "profile.danger.deletedBody": "Your profile, sign-in and personal data have been removed. Taking you to the home page…",
  "profile.danger.deletedHome": "Go to the home page",
  "delete.word": "delete",

  // ---- r29 menus: the phone bar's short labels and "More"
  "dashboard.nav.more": "More",
  "dashboard.nav.moreTitle": "All sections",
  "dashboard.tabShort.bookings": "Bookings",
  "dashboard.tabShort.vouchers": "Vouchers",
  "dashboard.tabShort.purchases": "Gift Cards",
} as const;

const tr: TrOf<typeof en> = {
  // =========================================================================
  // Giriş / kayıt / şifre sıfırlama / e-posta kodu
  // =========================================================================
  "auth.portal": "Müşteri hesabı",
  "auth.signInTitle": "Giriş yapın",
  "meta.authTitle": "Giriş yapın veya hesap oluşturun | Turkan Abla",
  "meta.authDescription": "Turkan Abla’ya 6 haneli e-posta koduyla giriş yapın ya da güzellik ve bakım randevuları almak için ücretsiz müşteri hesabı oluşturun.",
  "meta.onboardingTitle": "Profilinizi oluşturun | Turkan Abla",
  "meta.dashboardTitle": "Hesabım | Turkan Abla",
  "auth.tabSignIn": "Giriş yap",
  "auth.tabSignUp": "Kayıt ol",
  "auth.field.fullName": "Ad soyad",
  "auth.field.email": "E-posta adresi",
  "auth.field.mobile": "Cep telefonu numarası",
  "auth.jobSaved": "Talebiniz kaydedildi. Yayınlamak için giriş yapın veya hesap oluşturun.",
  "auth.field.password": "Şifre",
  "auth.field.confirmPassword": "Şifre tekrarı",
  "auth.field.countryCode": "Ülke telefon kodu",
  "auth.showPassword": "Şifreyi göster",
  "auth.hidePassword": "Şifreyi gizle",
  "auth.forgotPassword": "Şifrenizi mi unuttunuz?",
  "auth.signingIn": "Giriş yapılıyor…",
  "auth.creatingAccount": "Hesap oluşturuluyor…",
  "auth.createAccount": "Hesap oluştur",
  "auth.consent": "{terms} metnini kabul ediyorum ve {privacy} metnini okudum.",
  "auth.consent.terms": "Kullanım Koşulları",
  "auth.consent.privacy": "Gizlilik Politikası",
  "auth.hero.title": "Randevularınız her zaman elinizin altında",
  "auth.hero.body":
    "Randevu alın, değişiklikleri yönetin ve randevu geçmişinizi tek bir yerde tutun.",
  "auth.hero.imageAlt": "Müşteri girişi",

  // ---- hatalar
  "auth.error.unsafeInput": "Lütfen bu alandaki özel karakterleri veya HTML’i kaldırın.",
  "auth.error.weakPassword": "Lütfen daha güçlü bir şifre seçin.",
  "auth.error.passwordMismatch": "Şifreler eşleşmiyor.",
  "auth.error.invalidPhone": "Seçtiğiniz ülke koduna uygun geçerli bir cep telefonu numarası girin.",
  "auth.error.acceptTerms": "Lütfen Kullanım Koşulları’nı kabul edin ve Gizlilik Politikası’nı okuduğunuzu onaylayın.",
  "auth.error.accountExists": "Bu telefon numarası veya e-posta adresiyle zaten bir hesap var. Bunun yerine giriş yapmayı deneyin.",
  "auth.error.emailRateLimit": "Çok fazla e-posta istendi. Lütfen bir dakika bekleyip tekrar deneyin.",
  "auth.error.registerFailed": "Hesabınızı oluşturamadık. Lütfen tekrar deneyin.",
  "auth.error.invalidEmail": "Lütfen geçerli bir e-posta adresi girin.",
  "auth.error.sendCodeFailed": "Yeni e-posta adresine kod gönderemedik. Lütfen tekrar deneyin.",
  "auth.error.codeMismatch": "Girdiğiniz kod doğru değil. Lütfen kontrol edip tekrar deneyin.",
  "auth.error.resendFailed": "Kodu yeniden gönderemedik. Lütfen tekrar deneyin.",
  "auth.error.invalidCredentials": "E-posta adresi veya şifre hatalı. Lütfen tekrar deneyin.",
  "auth.error.emailFirst": "Lütfen önce e-posta adresinizi girin.",
  "auth.error.resetFailed": "Sıfırlama e-postası gönderilemedi. Lütfen tekrar deneyin.",
  "auth.changeEmail": "E-postayı değiştir",

  // ---- doğrulama ekranı
  "auth.notice.codeSent": "Yeni 6 haneli doğrulama kodu şu adrese gönderildi: {email}.",
  "auth.status.sendingCode": "6 haneli kod gönderiliyor…",
  "auth.status.newCodeSent": "Yeni kod gönderildi. Lütfen en son gelen e-postadaki kodu kullanın.",
  "auth.status.notVerified":
    "E-posta adresiniz henüz doğrulanmadı. Gönderdiğimiz kodu girin ya da yeni bir kod isteyin.",
  "auth.verify.emailLabel": "E-posta",
  "auth.verify.emailVerified": "E-posta doğrulandı",
  "auth.verify.codeSentTo": "Kod şu adrese gönderildi: {email}",
  "auth.verify.yourEmail": "e-posta adresiniz",
  "auth.verify.heading": "6 haneli doğrulama kodunuzu girin",
  "auth.verify.body":
    "6 haneli doğrulama kodunu şu adrese gönderdik: {email}. E-posta adresinizi doğrulamak için kodu aşağıya girin.",
  "auth.verify.newEmailLabel": "Yeni e-posta adresini girin",
  "auth.verify.updateAndResend": "E-postayı güncelle ve yeni kod gönder",
  "auth.verify.codeLabel": "6 haneli kod",
  "auth.verify.verifying": "Kod doğrulanıyor…",
  "auth.verify.submit": "E-postayı doğrula",
  "auth.verify.resendIn": "Yeniden gönder ({seconds} sn)",
  "auth.verify.resend": "6 haneli kodu yeniden gönder",

  // ---- şifre sıfırlama isteği
  "auth.reset.title": "Şifre sıfırlama",
  "auth.reset.checkEmail": "E-postanızı kontrol edin",
  "auth.reset.sentBody":
    "Bu adrese ait bir hesap varsa şifre sıfırlama e-postası gönderilmiştir.",
  "auth.reset.backToSignIn": "Girişe dön",
  "auth.reset.intro":
    "E-posta adresinizi girin, şifrenizi sıfırlamanız için size bir bağlantı gönderelim.",
  "auth.reset.sending": "Gönderiliyor…",
  "auth.reset.send": "Sıfırlama bağlantısı gönder",

  // =========================================================================
  // Yeni şifre belirleme
  // =========================================================================
  "resetPassword.title": "Yeni bir şifre belirleyin",
  "resetPassword.newPassword": "Yeni şifre",
  "resetPassword.confirmPassword": "Şifre tekrarı",
  "resetPassword.updating": "Güncelleniyor…",
  "resetPassword.submit": "Şifreyi güncelle",
  "resetPassword.tooShort": "Şifreniz için en az 6 karakter kullanın.",
  "resetPassword.updatedTitle": "Şifre güncellendi",
  "resetPassword.updatedBody": "Artık yeni şifrenizle giriş yapabilirsiniz.",
  "resetPassword.customerSignIn": "Müşteri girişi",
  "resetPassword.businessSignIn": "İşletme girişi",
  "resetPassword.invalidLink":
    "Bu sıfırlama bağlantısı geçersiz ya da süresi dolmuş. Lütfen giriş sayfasından yenisini isteyin.",
  "resetPassword.failed":
    "Şifrenizi güncelleyemedik. Lütfen yeni bir sıfırlama bağlantısı isteyin.",

  // =========================================================================
  // Onboarding sihirbazı
  // =========================================================================
  "onboarding.eyebrow": "Profiliniz",
  "onboarding.title": "Tercihlerinizi bizimle paylaşın",
  "onboarding.subtitle":
    "Birkaç bilgi, size uygun uzmanları önermemize yardımcı olur.",
  "onboarding.finish": "Eşleşmelerimi göster",
  "onboarding.finishBookingFirst": "Kaydet ve randevumu tamamla",
  "onboarding.stepOf": "Adım {step} / 4",
  "onboarding.loadingProfile": "Profiliniz yükleniyor…",
  "onboarding.step1.title": "Temel bilgileriniz",
  "onboarding.step1.subtitle": "Hesabınız için temel bilgiler. Bunları daha sonra profilinizden değiştirebilirsiniz.",
  "onboarding.field.fullName": "Ad soyad",
  "onboarding.field.dob": "Doğum tarihi",
  "onboarding.confirmBirthday": "Bunun gerçek doğum tarihim olduğunu onaylıyorum.",
  "marketing.emailOptIn": "Turkan Abla’daki hizmetlerle ilgili fırsat ve haberler bana e-posta ile gönderilsin.",
  "marketing.smsOptIn": "Turkan Abla’daki hizmetlerle ilgili fırsat ve haberler bana SMS ile gönderilsin.",
  "marketing.note":
    "İsteğe bağlıdır. Turkan Abla, platformdaki hizmetlerle ilgili fırsat ve haberleri yalnızca işaretlediğiniz kanallardan gönderir. Onayınızı istediğiniz zaman hesap ayarlarınızdan veya size gönderilen herhangi bir mesaj üzerinden geri çekebilirsiniz.",
  "profile.marketing.title": "Pazarlama tercihleri",
  "profile.marketing.description":
    "Turkan Abla’nın platformdaki hizmetlerle ilgili fırsat ve haberleri size nasıl göndereceğini seçin. Değişiklikler anında geçerli olur.",
  "profile.marketing.email": "E-posta ile fırsat ve haberler",
  "profile.marketing.sms": "SMS ile fırsat ve haberler",
  "profile.marketing.saved": "Pazarlama tercihleriniz kaydedildi.",
  "profile.marketing.saveFailed": "Pazarlama tercihleriniz kaydedilemedi. Lütfen tekrar deneyin.",
  "onboarding.step2.title": "Ne arıyorsunuz?",
  "onboarding.step2.subtitle":
    "İlginizi çeken her şeyi seçin. Bu seçimleri daha sonra değiştirebilirsiniz.",
  "onboarding.whereService": "Hizmeti nerede almak istersiniz?",
  "onboarding.step3.title": "Konum, posta kodu ve zamanlama",
  "onboarding.step3.subtitle":
    "Size yakın uzmanları önerebilmemiz için ülkenizi, şehrinizi, bölgenizi ve posta kodlarınızı seçin.",
  "onboarding.howSoon": "Ne kadar yakın zamanda?",
  "onboarding.step4.title": "İsteğe bağlı tercihler",
  "onboarding.step4.subtitle":
    "Bu tercihler, size uygun salonları ve uzmanları önermemize yardımcı olur.",
  "onboarding.countriesNotice":
    "Dünyanın her yerinde Türkçe konuşan güzellik uzmanlarını bulun. Hangi ülkede olursanız olun katılabilirsiniz.",
  "onboarding.error.name": "Lütfen adınızı girin.",
  "onboarding.error.dob": "Lütfen doğum tarihinizi girin.",
  "onboarding.error.confirmBirthday":
    "Bunun gerçek doğum tarihiniz olduğunu onaylamak için lütfen kutucuğu işaretleyin.",
  "onboarding.error.services":
    "Lütfen en az bir hizmet seçin ve bu hizmeti nerede almak istediğinizi belirtin.",
  "onboarding.error.city": "Lütfen arama yapmak istediğiniz şehri seçin ya da yazın.",
  "onboarding.error.saveFailed": "Yanıtlarınızı kaydedemedik. Lütfen tekrar deneyin.",
  "onboarding.error.saveFailedShort": "Yanıtlarınızı kaydedemedik. Lütfen tekrar deneyin.",

  // ---- kutlama ekranı
  "celebration.phrase1": "Hesabınız hazırlanıyor…",
  "celebration.phrase2": "İstediklerinize uyan işletmeler aranıyor…",
  "celebration.phrase3": "Ödülleriniz ve sadakat avantajlarınız hazırlanıyor…",
  "celebration.phrase4": "Neredeyse hazır…",
  "celebration.allSet": "Hesabınız hazır",
  "celebration.welcomeNamed": "Hoş geldiniz, {name}",
  "celebration.welcome": "Turkan Abla’ya hoş geldiniz",
  "celebration.goToDashboard": "Panelime git",

  // =========================================================================
  // Ortak tercih sözlüğü
  // =========================================================================
  "prefs.preferredTimes": "Tercih ettiğiniz randevu saatleri",
  "prefs.languages": "Tercih ettiğiniz diller",
  "prefs.accessibility": "Erişilebilirlik ihtiyaçları",
  "prefs.practitioner": "Uzman tercihi",
  "practitioner.noPreference": "Fark etmez",
  "practitioner.woman": "Kadın uzman",
  "practitioner.man": "Erkek uzman",
  "timing.asap": "En kısa sürede",
  "timing.thisWeek": "Bu hafta",
  "timing.thisMonth": "Bu ay",
  "timing.flexible": "Zamanım esnek",

  "delivery.physical": "İşletmede",
  "delivery.mobile": "Evimde (adrese hizmet)",
  "delivery.online": "Çevrimiçi",
  "language.english": "İngilizce",
  "language.turkish": "Türkçe",
  "language.russian": "Rusça",
  "language.bulgarian": "Bulgarca",
  "language.arabic": "Arapça",
  "language.french": "Fransızca",
  "language.german": "Almanca",
  "accessibility.stepFree": "Basamaksız giriş",
  "accessibility.quiet": "Sessiz randevu",
  "accessibility.wheelchair": "Tekerlekli sandalye alanı",
  "accessibility.hearing": "İşitme desteği",
  "accessibility.visual": "Görme desteği",
  "time.weekdayMornings": "Hafta içi sabahları",
  "time.weekdayAfternoons": "Hafta içi öğleden sonraları",
  "time.evenings": "Akşamları",
  "time.weekends": "Hafta sonları",

  // =========================================================================
  // Ekranda görünen sabit değerlerin etiketleri
  // =========================================================================
  "orderStatus.pending": "Beklemede",
  "orderStatus.processing": "Hazırlanıyor",
  "orderStatus.ready": "Hazır",
  "orderStatus.shipped": "Kargoya verildi",
  "orderStatus.completed": "Tamamlandı",
  "orderStatus.cancelled": "İptal edildi",

  "voucherStatus.valid": "Geçerli",
  "voucherStatus.redeemed": "Kullanıldı",
  "voucherStatus.expired": "Süresi doldu",

  "tier.bronze": "Bronz",
  "tier.silver": "Gümüş",
  "tier.gold": "Altın",

  // =========================================================================
  // Panel
  // =========================================================================
  "dashboard.notFound.title": "Profil bulunamadı",
  "dashboard.notFound.body":
    "Müşteri profilinizi bulamadık. Devam etmek için lütfen hesap kurulumunuzu tamamlayın.",
  "dashboard.notFound.cta": "Kurulumu tamamla",
  "dashboard.accountHolder": "Hesap sahibi",
  "dashboard.defaultName": "Müşteri hesabı",
  "dashboard.avatarAlt": "Profil fotoğrafı",
  "dashboard.memberSince": "Kayıt tarihi: {date}",
  "dashboard.yourAccount": "Hesabınız",
  "dashboard.tab.overview": "Genel Bakış",
  "dashboard.tab.bookings": "Randevularım",
  "dashboard.tab.vouchers": "Kuponlarım",
  "dashboard.tab.purchases": "Hediye Kartları ve Alımlar",
  "dashboard.tab.reviews": "Değerlendirmelerim",
  "dashboard.tab.jobs": "Taleplerim",
  "dashboard.tab.settings": "Profil ve ayarlar",
  "dashboard.reviews.toReview": "Değerlendirmenizi bekleyenler",
  "dashboard.reviews.write": "Değerlendirme yaz",
  "dashboard.reviews.replyFrom": "{name} işletmesinin yanıtı",
  "dashboard.reviews.replyDate": "Yanıt tarihi: {date}",
  "dashboard.birthday.title": "İyi ki doğdunuz, {name}.",
  "dashboard.birthday.body":
    "Güzel bir gün geçirmenizi dileriz. Randevularınıza ve kuponlarınıza hesabınızdan her zaman ulaşabilirsiniz.",

  "relativeDay.today": "Bugün",
  "relativeDay.tomorrow": "Yarın",
  "relativeDay.inDays": { one: "1 gün sonra", other: "{count} gün sonra" },

  "dashboard.next.eyebrow": "Sıradaki randevu",
  "dashboard.next.manage": "Randevuyu yönet",
  "dashboard.next.viewSalon": "İşletmeyi gör",
  "dashboard.next.more": {
    one: "Bundan sonra 1 randevunuz daha var.",
    other: "Bundan sonra {count} randevunuz daha var.",
  },
  "dashboard.next.empty.title": "Planlanmış randevunuz yok",
  "dashboard.first.title": "İlk randevunuzu alın",
  "dashboard.next.empty.body":
    "Randevu aldığınızda tarihi, saati ve işletmeye nasıl ulaşacağınız burada görünür.",
  "dashboard.next.empty.cta": "Randevu bul",

  "dashboard.stat.upcoming": "Yaklaşan",
  "dashboard.stat.appointments": { one: "randevu", other: "randevu" },
  "dashboard.stat.activeVouchers": "Geçerli kupon",
  "dashboard.stat.giftCredit": "Hediye kartı bakiyesi",
  "dashboard.stat.purchases": "Satın alımlar",
  "dashboard.stat.reviewsWritten": {
    one: "1 değerlendirme yazıldı",
    other: "{count} değerlendirme yazıldı",
  },

  "dashboard.loyalty.title": "Sadakat",
  "dashboard.loyalty.points": {
    one: "1 işletmede toplam {points} puan kazandınız",
    other: "{count} işletmede toplam {points} puan kazandınız",
  },
  "dashboard.loyalty.toNextTier": "{tier} seviyesine ulaşmak için {points} puan daha gerekiyor.",
  "dashboard.loyalty.maxTier": "En üst seviyeye ulaştınız.",
  "dashboard.loyalty.balances": "Sadakat bakiyeleri",
  "dashboard.loyalty.pointsValue": "{points} puan",
  "dashboard.loyalty.pointsRate": "100 puan = {amount}",

  "dashboard.rec.title": "Size özel öneriler",
  "dashboard.rec.subtitle": "Tercih ettiğiniz hizmetlere ve müsaitliğinize göre seçildi.",
  "dashboard.rec.subtitleWithLocation":
    "{location} bölgesine, tercih ettiğiniz hizmetlere ve müsaitliğinize göre seçildi.",
  "dashboard.rec.viewAll": "Tümünü gör →",
  "dashboard.rec.match": "%{percent} uyum",
  // "{price} üzeri" said "above {price}", which is not what "From {price}"
  // means. "…’den itibaren" would be the idiom but needs a case suffix on the
  // placeholder, so the label carries the sense instead.
  "dashboard.rec.from": "Başlangıç: {price}",
  "dashboard.rec.viewDetails": "Ayrıntıları gör",
  "dashboard.rec.viewAndBook": "İncele ve randevu al",
  "dashboard.rec.empty.title": "İlgi alanlarınıza uyan bir işletme şu anda bulunmuyor.",
  "dashboard.rec.empty.body":
    "Daha fazla uzman görmek için ilgi alanlarınızı güncellemeyi deneyin.",
  "dashboard.rec.empty.cta": "İlgi alanlarımı güncelle",

  "dashboard.vouchers.empty.title": "Henüz kupon yok",
  "dashboard.vouchers.empty.body":
    "Fırsatlar sayfasından aldığınız kuponlar burada görünür.",
  "dashboard.vouchers.empty.cta": "Fırsatlara göz at",
  "dashboard.vouchers.purchased": "Satın alma: {date}",
  "dashboard.vouchers.sessions": "{total} seansın {remaining} tanesi kaldı",

  "dashboard.purchases.empty.title": "Satın alma geçmişi yok",
  "dashboard.purchases.empty.body":
    "Makbuzlarınız ve hediye kartı satın alımlarınız burada görünecek.",
  "dashboard.purchases.item": "Satın alma",
  "dashboard.purchases.giftCodes": "Hediye kartı kodlarınız",
  "dashboard.purchases.giftCodesHint": "Kodu işletmede gösterin ya da mağazasında ödeme yaparken girin. Kodları kimseyle paylaşmayın: kodu bilen herkes bakiyeyi kullanabilir.",
  "dashboard.giftWallet": "Hediye kartı cüzdanı",
  "dashboard.giftBalance": "Bakiye: {amount}",
  "dashboard.referral.title": "Arkadaşınızı davet edin",
  "dashboard.referral.body":
    "Bağlantınızı paylaşın. Davet ettiğiniz arkadaşınız ilk randevusunu tamamladığında ikiniz de 500 sadakat puanı kazanırsınız.",

  "dashboard.reviews.empty.title": "Henüz değerlendirme yok",
  "dashboard.reviews.empty.body":
    "Bir randevuyu tamamladıktan sonra uzman için buradan değerlendirme bırakabilirsiniz.",

  // =========================================================================
  // Randevularım
  // =========================================================================
  "bookings.empty.title": "Henüz randevu yok",
  "bookings.empty.body": "İşletmelere göz atın ve ilk randevunuzu alın.",
  "bookings.empty.cta": "İşletmelere göz at",
  "bookings.upcoming": "Yaklaşan",
  "bookings.nothingUpcoming": "Yaklaşan randevunuz yok. Yeni aldığınız randevular burada görünür.",
  "bookings.pastAndCancelled": "Geçmiş ve iptal edilenler",
  "bookings.withStaff": "{business} · {staff} ile",
  "bookings.when": "{date} saat {time}",
  "bookings.reschedule": "Ertele",
  // Cancelling an appointment is "İptal et"; "Vazgeç" means "close this" (r54 E15).
  "bookings.cancelBooking": "İptal et",
  "bookings.cancelFailed": "Randevuyu iptal edemedik. Lütfen tekrar deneyin.",
  "bookings.cancelDialog.title": "Bu randevu iptal edilsin mi?",
  "bookings.cancelDialog.message":
    "{service} — {date} saat {time} randevunuz iptal edilecek. İşletme bilgilendirilecek.",
  "bookings.cancelDialog.confirm": "Randevuyu iptal et",
  "bookings.cancelDialog.keep": "Randevu kalsın",
  "bookings.cancelDialog.tooLateTitle": "Bu randevu çevrimiçi iptal edilemez",
  "bookings.cancelDialog.tooLate": {
    one: "{business}, iptal için en az {count} gün önceden haber verilmesini istiyor. Ücretsiz iptal süresi geçti. Lütfen doğrudan {business} ile iletişime geçin.",
    other: "{business}, iptal için en az {count} gün önceden haber verilmesini istiyor. Ücretsiz iptal süresi geçti. Lütfen doğrudan {business} ile iletişime geçin.",
  },
  "bookings.cancelDialog.tooLateHours": {
    one: "{business}, iptal için en az {count} saat önceden haber verilmesini istiyor. Ücretsiz iptal süresi geçti. Lütfen doğrudan {business} ile iletişime geçin.",
    other: "{business}, iptal için en az {count} saat önceden haber verilmesini istiyor. Ücretsiz iptal süresi geçti. Lütfen doğrudan {business} ile iletişime geçin.",
  },
  "bookings.cancelDialog.close": "Kapat",

  "reschedule.title": "Randevuyu ertele",
  "reschedule.tooLate": {
    one: "{business}, randevu değişikliği için en az {count} gün önceden haber verilmesini istiyor; bu nedenle bu randevu artık çevrimiçi olarak değiştirilemez. Lütfen doğrudan {business} ile iletişime geçin.",
    other: "{business}, randevu değişikliği için en az {count} gün önceden haber verilmesini istiyor; bu nedenle bu randevu artık çevrimiçi olarak değiştirilemez. Lütfen doğrudan {business} ile iletişime geçin.",
  },
  "reschedule.tooLateHours": {
    one: "{business}, randevu değişikliği için en az {count} saat önceden haber verilmesini istiyor; bu nedenle bu randevu artık çevrimiçi olarak değiştirilemez. Lütfen doğrudan {business} ile iletişime geçin.",
    other: "{business}, randevu değişikliği için en az {count} saat önceden haber verilmesini istiyor; bu nedenle bu randevu artık çevrimiçi olarak değiştirilemez. Lütfen doğrudan {business} ile iletişime geçin.",
  },
  "reschedule.subtitle": "{service} · {staff} · {business}",
  "reschedule.pickDate": "Yeni bir tarih seçin",
  "reschedule.loadFailed": "Müsait saatler yüklenemedi. Lütfen tekrar deneyin.",
  "reschedule.noSlots": "Seçtiğiniz günde boş saat yok. Lütfen başka bir tarih seçin.",
  "reschedule.failed": "Randevuyu erteleyemedik. Lütfen tekrar deneyin.",
  "reschedule.moveTo": "{date} saat {time} olarak ertele",
  "reschedule.selectTime": "Yeni bir saat seçin",

  // =========================================================================
  // Onay ve silme pencereleri
  // =========================================================================
  "delete.title": "Silme işlemini onaylayın",
  "delete.cannotUndo": "Bu işlem geri alınamaz.",
  "delete.aboutLead": "Şunu silmek üzeresiniz:",
  "delete.aboutTail": ".",
  "delete.confirmLead": "Bu işlemi onaylamak için lütfen aşağıya",
  "delete.confirmTail": "kelimesini yazın:",
  "delete.placeholder": "Onaylamak için ‘sil’ yazın",
  "delete.confirm": "Evet, sil",

  // =========================================================================
  // Profil sayfası
  // =========================================================================
  "profile.loading": "Profil yükleniyor…",
  "profile.tab.personal": "Kişisel bilgiler",
  "profile.tab.security": "Güvenlik",
  "profile.tab.billing": "Faturalandırma",
  "profile.tab.danger": "Hesabı sil",

  "profile.essentials.title": "Temel bilgiler ve profil fotoğrafı",
  "profile.essentials.subtitle": "Kişisel bilgileriniz ve profil fotoğrafı tercihleriniz.",
  "profile.field.fullName": "Ad soyad",
  "profile.field.nickname": "Takma ad (size nasıl hitap edelim)",
  "profile.field.dob": "Doğum tarihi",
  "profile.field.sex": "Cinsiyet",
  "profile.sex.select": "Seçin…",
  "profile.sex.female": "Kadın",
  "profile.sex.male": "Erkek",
  "profile.sex.other": "Diğer / belirtmek istemiyorum",

  "profile.location.title": "Konum, posta kodu ve zamanlama",
  "profile.location.subtitle": "Nerede olduğunuz ve genellikle ne kadar erken randevu istediğiniz.",
  "profile.location.titleBusiness": "Konum ve adres",
  "profile.location.subtitleBusiness": "Bulunduğunuz yer. Kayıt sırasında verdiğiniz bilgilerle dolduruldu. Güncel olmayanları değiştirin.",
  "profile.howSoon": "Ne kadar yakın zamanda randevu almak istersiniz?",
  "profile.addressLine": "Adres satırı (fatura için kullanılır)",
  "profile.addressPlaceholder": "örn. Bağdat Caddesi No: 10",
  "profile.addressLineBusiness": "Açık adres",

  "profile.services.title": "Hizmetler ve hizmet konumları",
  "profile.services.subtitle":
    "Ne aradığınızı ve hizmeti nerede almak istediğinizi seçin.",
  "profile.serviceInterests": "İlgilendiğiniz hizmetler",

  "profile.comfort.title": "Konfor ve uzman tercihleri",
  "profile.comfort.subtitle":
    "Randevu saatlerinizi, dil tercihlerinizi ve uzman beklentilerinizi ayarlayın.",

  "profile.saving": "Değişiklikler kaydediliyor…",
  "profile.save": "Değişiklikleri kaydet",
  "profile.msg.nameRequired": "Ad soyad zorunludur.",
  "profile.msg.disallowed": "Alanlardan biri kabul edemediğimiz karakterler içeriyor.",
  "profile.msg.dobRequired": "Doğum tarihi zorunludur.",
  "profile.msg.saved": "Profiliniz güncellendi.",
  "profile.msg.saveFailed": "Profilinizi kaydedemedik. Lütfen tekrar deneyin.",

  "profile.email.title": "E-posta adresi",
  "profile.email.subtitle":
    "Hesabınızın e-posta adresini tek kullanımlık kodla yönetin ve doğrulayın.",
  "profile.email.verified": "Doğrulandı",
  "profile.email.unverified": "Doğrulanmadı",
  "profile.email.current": "Mevcut e-posta adresi",
  "profile.email.new": "Yeni e-posta adresi",
  "profile.email.newPlaceholder": "Yeni e-posta adresini girin…",
  "profile.email.sending": "Kod gönderiliyor…",
  "profile.email.sendCode": "Doğrulama kodu gönder",
  "profile.email.otpTitle": "6 haneli kodunuzu girin",
  "profile.email.otpBody": "Şu adrese gönderdiğimiz 6 haneli kodu girin: {email}.",
  "profile.email.verifying": "Kod doğrulanıyor…",
  "profile.email.verifySubmit": "Doğrula ve e-postayı güncelle",
  "profile.email.resendIn": "Yeniden gönder ({seconds} sn)",
  "profile.email.resend": "Kodu yeniden gönder",
  "profile.email.sent":
    "6 haneli doğrulama kodu şu adrese gönderildi: {email}. Güncellemeyi tamamlamak için kodu aşağıya girin.",
  "profile.email.updated": "E-posta adresiniz güncellendi ve doğrulandı.",
  "profile.email.otpRequired": "Lütfen 6 haneli doğrulama kodunu girin.",
  "profile.email.sendFailed": "Doğrulama kodunu gönderemedik. Lütfen tekrar deneyin.",
  "profile.email.verifyFailed": "Doğrulama başarısız oldu. Lütfen kodu kontrol edip tekrar deneyin.",

  "profile.location.postcodesCleared": "Önceki şehre ait posta kodlarınız ({codes}) kaldırıldı. Yeni şehrin posta kodlarını ekleyip kaydedin.",
  "profile.phone.title": "Cep telefonu numarası",
  "profile.phone.subtitle":
    "Kayıtlarımızda tuttuğumuz iletişim numarası. Hesap bildirimleri e-postayla gelir; pazarlama amaçlı kısa mesajlar yalnızca bu seçeneği açarsanız gönderilir.",
  "profile.phone.registered": "Kayıtlı telefon numarası",
  "profile.phone.notSet": "Belirtilmemiş",
  "profile.phone.change": "Numarayı değiştir",
  "profile.phone.newTitle": "Yeni cep telefonu numaranızı girin",
  "profile.phone.save": "Numarayı kaydet",
  "profile.phone.saved": "Cep telefonu numarası güncellendi.",
  "profile.phone.saveFailed": "Cep telefonu numaranızı kaydedemedik. Lütfen tekrar deneyin.",

  "profile.billing.title": "Faturalandırma",
  "profile.billing.body": "Kayıtlı kartlarınızı yönetin. Kart bilgileri tamamen Stripe tarafından işlenir. Kart numaranızı hiçbir zaman görmeyiz ve saklamayız.",

  "profile.export.title": "Verilerimi indir",
  "profile.export.body":
    "Turkan Abla’nın hesabınız hakkında tuttuğu her şeyin (profil, randevular, siparişler, kuponlar, değerlendirmeler ve onay kayıtları) bir kopyasını tek bir JSON dosyası olarak alın.",
  "profile.export.cta": "Verilerimi indir",
  "profile.export.working": "Dışa aktarım hazırlanıyor…",
  "profile.export.failed": "Dışa aktarım hazırlanamadı. Lütfen tekrar deneyin.",
  "profile.danger.title": "Hesabı sil",
  "profile.danger.body":
    "Hesabınızı silmek profilinizi, randevularınızı, satın alımlarınızı ve değerlendirmelerinizi kalıcı olarak kaldırır. Bu işlem geri alınamaz.",
  "profile.danger.customerBookings":
    "Yaklaşan randevularınız iptal edilir ve işletmelere bildirilir. Bu randevular için çevrimiçi yaptığınız ödemeler iade edilir; ancak ücretsiz iptal süresi geçmiş randevuların ödemesi iade edilmez.",
  "profile.danger.businessBilling":
    "Ücretli planınız, aramada öncelikli sıralama ve diğer tüm abonelikleriniz hemen iptal edilir. Sizden bir daha ücret alınmaz.",
  "profile.danger.businessUnusedSales":
    "Müşterilerinizin elinde kullanılmamış {vouchers} fırsat kuponu ve bakiyesi olan {giftCards} hediye kartı var. Hesabınızı silmek bunları iade etmez. Silmeden önce müşterilere Stripe Panelinizden iade yapın (ya da bunları kullandırın).",
  "profile.danger.cta": "Hesabımı sil",
  "profile.danger.itemName": "hesabınız",
  "profile.danger.failed": "Hesabınızı silemedik. Lütfen tekrar deneyin.",
  "profile.danger.deletedTitle": "Hesabınız silindi",
  "profile.danger.deletedBody": "Profiliniz, giriş bilgileriniz ve kişisel verileriniz kaldırıldı. Ana sayfaya yönlendiriliyorsunuz…",
  "profile.danger.deletedHome": "Ana sayfaya git",
  "delete.word": "sil",

  "dashboard.nav.more": "Daha fazla",
  "dashboard.nav.moreTitle": "Tüm bölümler",
  "dashboard.tabShort.bookings": "Randevular",
  "dashboard.tabShort.vouchers": "Kuponlar",
  "dashboard.tabShort.purchases": "Hediyeler",
};

export const customerMessages: Messages<typeof en> = { en, tr };
