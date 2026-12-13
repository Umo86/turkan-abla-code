/**
 * The business front door and the whole staff portal:
 *
 *   - src/app/business/login/page.tsx  (sign in, register, staff sign in, and
 *     the six-step onboarding wizard)
 *   - src/app/staff/login/page.tsx
 *   - src/app/staff/dashboard/page.tsx
 *   - src/components/StaffProfileEditor.tsx
 *
 * Read the style rules in ../t.ts before adding a Turkish value.
 *
 * ---------------------------------------------------------------------------
 * LABEL MAPS - the English side of these is DATA, never change it
 * ---------------------------------------------------------------------------
 * `day.<Monday..Sunday>`   Staff working hours are stored with ENGLISH weekday
 *                          names and BookingCalendar matches format(d,'EEEE')
 *                          against them. Translating the stored value makes
 *                          every staff member look unavailable, silently.
 * `language.<English>`     Written into matching_profile.languages.
 * `accessibility.<English>` Written into matching_profile.accessibility.
 * `mode.<physical|mobile|online>` Delivery mode ids. The business-facing wording
 *                          deliberately differs from the customer-facing
 *                          `delivery.*` map in home.ts ("At a physical location"
 *                          vs "At the provider's location").
 * `legalStructure.*`       Stored as the snake_case value in the option.
 * `status.*`               Staff status strings compared elsewhere as data.
 *
 * Use the `*LabelKey()` helpers below rather than building a key by hand: they
 * return null for a value that is not in the table so the caller can fall back
 * to the raw string instead of rendering a missing key.
 */

import type { Messages, TrOf } from "../t.ts";

const en = {
  // =========================================================================
  // Sign in / register shell  (src/app/business/login/page.tsx)
  // =========================================================================
  "auth.portal": "Business account",
  "meta.loginTitle": "Business sign in or create an account | Turkan Abla",
  "meta.loginDescription": "Sign in to your Turkan Abla business account with a 6-digit email code, or create an account for your salon, clinic or studio.",
  "meta.staffLoginTitle": "Team sign in | Turkan Abla",
  "auth.joinTeam": "Join {business}",
  "auth.joinYourTeam": "Join your team",
  // The three pills across the top are the page's primary tab bar, so they take
  // Title Case exactly as the dashboard tabs in dashboard.ts do.
  "auth.tab.login": "Business sign in",
  "auth.tab.register": "Create business account",
  "auth.tab.staff": "Team sign in",
  // Phones under 640px (r30 check): three equal pills are ~90px each, so the
  // first two use these shorter words there instead of wrapping onto 2-3 lines.
  "auth.tab.loginShort": "Sign in",
  "auth.tab.registerShort": "Create account",
  "auth.staffTitle": "Team sign in",
  "auth.staffHint": "Sign in with the email address your salon used to invite you.",
  "auth.forgotPassword": "Forgot password?",
  "auth.acceptInvitation": "Accept invitation",
  "auth.createAccount": "Create business account",

  // ---- shared field labels
  "field.email": "Email address",
  "field.password": "Password",
  "field.confirmPassword": "Confirm password",
  "field.firstName": "First name",
  "field.lastName": "Last name",
  "field.nickname": "Nickname (optional)",
  "field.mobile": "Mobile number",
  "field.countryCode": "Country calling code",
  "field.fullName": "Full name",
  "field.phone": "Phone number",
  "field.dob": "Date of birth",
  "field.otherCategory": "What does your business do?",
  "field.otherCategoryPlaceholder": "For example: henna artist",
  "field.otherCategoryHelp": "Shown on your page instead of \"Other\". 2 to 60 characters.",
  "field.about": "About",
  "field.roleTitle": "Role or title",
  "field.status": "Status",
  "field.homeAddress": "Home address",
  "field.emergencyName": "Emergency contact name",
  "field.emergencyPhone": "Emergency contact phone",

  // ---- progress / button states not already in common.ts
  "action.signingIn": "Signing in…",
  "action.creatingAccount": "Creating account…",
  "action.verifying": "Verifying…",
  "action.sending": "Sending…",
  "action.showPassword": "Show password",
  "action.hidePassword": "Hide password",

  // ---- terms checkbox, rendered as five fragments around two links so the
  // Turkish word order can differ from the English one.
  "terms.intro": "I agree to the",
  "terms.terms": "Terms",
  "terms.and": "and acknowledge the",
  "terms.privacy": "Privacy Policy",
  "terms.end": ".",

  // ---- forgot password
  "reset.title": "Reset password",
  "reset.sent": "If an account exists for that email address, a reset link will arrive shortly.",
  "reset.submit": "Send reset link",
  "reset.back": "Back to sign in",

  // ---- the marketing half of the split screen
  "hero.imageAlt": "Business owner in a salon",
  "hero.title": "Help the right customers find you",
  "hero.body": "A complete service profile helps the right customers find your business.",

  "alert.changeEmail": "Change email",

  // =========================================================================
  // The onboarding wizard
  // =========================================================================
  "wizard.eyebrow": "Business setup",
  "wizard.title": "Complete your business profile",
  "wizard.subtitle": "Your listing goes live once you finish these steps and it passes our go-live checks. The Verified badge is added once your documents have been reviewed.",
  "wizard.finish": "Finish setup",
  "wizard.saveContinue": "Save and continue",

  // ---- marketing consent (final step; optional, unticked, gates nothing)
  "marketing.title": "Marketing preferences (optional)",
  "marketing.emailOptIn":
    "Email me offers and news for businesses on Turkan Abla, such as new features and placement offers.",
  "marketing.smsOptIn": "Text me offers and news for businesses on Turkan Abla.",
  "marketing.note":
    "Optional. Turkan Abla sends offers and news about services on the platform only through the channels you tick. You can withdraw your consent at any time in your account settings or from any message we send.",

  // ---- step 2: verify the email address
  "step2.title": "Verify your email address",
  "step2.text": "We sent a 6-digit code to your email address. Enter it below to confirm the address is yours.",
  "step2.statusTitle": "Email verification",
  "step2.verified": "Email verified",
  "step2.enterCode": "Enter the code sent to {email}",
  "step2.enterCodeNoEmail": "Enter the code sent to your email address",
  "step2.codeLabel": "6-digit email code",
  "step2.verifyEmail": "Verify email",
  "step2.changeEmail": "Change email",
  "step2.newEmailLabel": "Enter your new email address",
  "step2.updateResend": "Update and resend code",
  "step2.noCode": "If the code has not arrived, check your spam folder or send it again.",
  "step2.resendIn": "Resend email in {seconds}s",
  "step2.resend": "Resend verification email",
  "notice.codeSentTo": "Verification code sent to {email}.",
  "notice.codeSent": "Verification code sent.",
  "notice.newCodeSent": "New 6-digit verification code sent to {email}.",
  "notice.finishSignup": "Your email is verified. Check your details below, accept the terms and press “Create business account” to finish signing up.",

  // ---- step 3: identity and public contact
  "step3.title": "Business identity and public contact details",
  "step3.text": "Owner details are kept private and separate from the information customers see.",
  "field.tradingName": "Trading name",
  "field.businessName": "Business name",
  "field.category": "Category",
  "field.categoryPlaceholder": "Choose your main category",
  "validate.businessName": "Enter your business name.",
  "field.legalName": "Legal name",
  "field.legalStructure": "Legal structure",
  "legalStructure.sole_trader": "Sole trader",
  "legalStructure.limited_company": "Limited company",
  "legalStructure.partnership": "Partnership",
  "legalStructure.other": "Other",
  "field.registrationNumber": "Registration number (if applicable)",
  "field.publicEmail": "Booking email address",
  "field.publicPhone": "Booking phone number",
  "field.website": "Website (optional)",
  "step3.authorisedRep": "I am authorised to represent this business.",
  "step3.dobLabel": "Your date of birth",
  "step3.showEmail": "Show my email address publicly",
  "step3.showPhone": "Show my phone number publicly",
  "step3.showAddress": "Show my address publicly",

  // ---- step 4: categories, location and service area
  "step4.title": "Your services and where you work",
  "step4.text":
    "Choose your categories here. You’ll add individual services and prices in your dashboard straight afterwards.",
  "step4.offerTitle": "Service categories",
  "step4.offerText":
    "Select every category that applies. Your first selection becomes your main category.",
  "field.streetAddress": "Street address (required for a physical location)",
  "step4.modesTitle": "How you provide services",
  "mode.physical": "At a physical location",
  "mode.mobile": "Mobile (I travel to the customer)",
  "mode.online": "Online",
  "step4.travelTitle": "Areas you travel to",
  "step4.travelText":
    "Customers searching these postcodes will see you for mobile appointments.",
  "step4.postcodesLabel": "Postcodes you cover",

  // ---- step 5: availability, accessibility and trust
  "step5.title": "Availability, accessibility and trust",
  "step5.text":
    "These details help customers find the right business and know what to expect.",
  "step5.previewLabel": "Listing preview",
  "step5.yourBusiness": "Your business",
  "step5.noCategories": "No categories yet",
  "step5.travelsTo": "Travels to {postcodes}",
  "step5.publicContact": "Public contact: {contacts}",
  "contact.email": "email",
  "contact.phone": "phone",
  "contact.address": "address",
  "contact.none": "none selected",
  "step5.sameDay": "Same-day appointments",
  "step5.evenings": "Evening appointments",
  "step5.weekends": "Weekend appointments",
  "field.maxAdvance": "How far ahead customers can book (days)",
  "step5.languagesTitle": "Languages offered",
  "step5.otherLanguage": "Other language",
  "step5.otherLanguagePlaceholder": "Other language…",
  "step5.accessibilityTitle": "Accessibility and amenities",
  "field.qualifications": "Qualifications, licences and relevant experience",
  "step5.insurance":
    "I confirm that my professional insurance is current and can be supplied for review.",
  "field.cancellationPolicy": "Cancellation and no-show policy",
  "field.depositPolicy": "Deposit and refund policy (optional)",
  "step5.publicationLabel": "Publication status:",
  "step5.publicationGb":
    "Your listing goes live once you finish setup and it passes our go-live checks. The Verified badge is added once we have reviewed your insurance and qualifications.",

  // ---- language label map (stored English values)
  "language.English": "English",
  "language.Turkish": "Turkish",
  "language.Kurdish": "Kurdish",
  "language.Russian": "Russian",
  "language.Bulgarian": "Bulgarian",
  "language.Arabic": "Arabic",
  "language.French": "French",
  "language.German": "German",

  // ---- accessibility label map (stored English values)
  "accessibility.Step-free access": "Step-free access",
  "accessibility.Wheelchair space": "Wheelchair space",
  "accessibility.Accessible toilet": "Accessible toilet",
  "accessibility.Quiet appointments": "Quiet appointments",
  "accessibility.Hearing support": "Hearing support",
  "accessibility.Parking": "Parking",

  // ---- step 6: the Turkish membership
  "step6.tr.includes":
    "Includes your listing, {seats} team logins and an email notification for every booking. Customers pay you directly at your salon.",
  "step6.tr.checkAgain": "Check again",
  "step6.tr.opening": "Opening secure checkout…",

  // ---- step 6: Stripe Connect payouts
  "step6.gb.title": "Get paid for online bookings",
  "step6.gb.text":
    "Stripe handles the payout account, identity checks and bank details. We never see or store them.",
  "step6.gb.notReadyBody":
    "You can finish setup now and connect payouts later from the Payouts tab in your dashboard. Until then you can still take bookings, but not online payments.",
  "step6.notReady": "You can complete this later",

  // =========================================================================
  // Errors and per-field validation
  // =========================================================================
  "validate.nameEmail": "Enter your name and email address.",
  "validate.passwordMismatch": "Passwords do not match.",
  "validate.acceptTerms": "Accept the Terms and confirm you have read the Privacy Policy to continue.",
  "error.accountExists": "This email address is already registered. Sign in instead.",
  "error.couldNotCreate": "We couldn’t create the account. Please try again.",
  "error.couldNotSignIn": "We couldn’t sign in. Please try again.",
  "error.invalidInvite": "This invitation link isn’t valid. Please ask your salon to send you a new one.",
  "error.profileMissing": "We couldn’t find your account details. Please sign in again, or contact support if this keeps happening.",
  "error.signInAgain": "Please sign in again.",
  "error.invalidEmail": "Please enter a valid email address.",
  "error.sendCodeFailed": "We couldn’t send the code to the new email address. Please try again.",
  "error.codeMismatch": "That code did not match. Please check it and try again.",
  "error.emailRateLimit": "Too many emails requested. Please wait a minute and try again.",
  "error.resendFailed":
    "We couldn’t resend the verification email. Please try again shortly.",
  "error.verifyEmailFirst": "Verify your email address before continuing.",
  "error.saveFailed": "We couldn’t save your setup details. Please try again.",
  "error.resetFailed": "We couldn’t send the reset email. Please try again.",
  "error.fixFields": "Please correct the highlighted fields below.",
  "register.title": "Create your free business account",
  "login.title": "Sign in to your business",
  "login.newHere": "New to Turkan Abla?",
  "login.listBusiness": "List your business",
  "fieldError.code.invalid_phone": "That doesn’t look like a mobile number. Example: 07911 123456",
  "fieldError.code.invalid_email": "That doesn’t look like an email address. Example: name@example.com",
  "fieldError.code.invalid_website": "That doesn’t look like a website address. Example: www.yoursalon.com",
  "fieldError.code.invalid_postcode": "That doesn’t look like a postcode. Example: N1 9GU",
  "fieldError.code.invalid_district": "Use a postcode area such as N1 or SW1A.",
  "fieldError.code.invalid_company_number": "A UK company number has 8 characters, for example 01234567 or SC123456.",
  "fieldError.code.invalid_registration": "Use letters and numbers only.",
  "fieldError.code.invalid_choice": "Choose a number from 1 to 365.",
  "fieldError.code.country_locked": "Your business country is already set. Need to change it? Contact us.",
  "fieldError.mobileRequired": "Enter your mobile number so we can reach you about bookings.",

  "fieldError.businessName": "Enter your trading name.",
  "fieldError.legalName": "Enter the registered legal name of this business.",
  "fieldError.authorisedRep": "Confirm you are authorised to represent this business.",
  "fieldError.otherCategory": "Tell us what your business does, in 2 to 60 characters.",
  "error.phoneTaken": "This phone number is already linked to another account.",
  "fieldError.categories": "Choose at least one category so customers can find you.",
  "fieldError.deliveryModes": "Choose at least one way you provide services.",
  "fieldError.city": "Enter your town or city.",
  "fieldError.localArea": "Enter your local area.",
  "fieldError.postcode": "Enter your postcode.",
  "fieldError.streetAddress": "A physical location needs a street address.",
  "fieldError.serviceAreaCity": "Enter the city you travel in.",
  "fieldError.serviceAreaPostcodes": "Add at least one postcode you cover.",
  "fieldError.insurance": "Confirm your professional insurance is current.",
  "fieldError.cancellationPolicy": "Describe your cancellation and no-show policy.",

  // =========================================================================
  // Staff sign in  (src/app/staff/login/page.tsx)
  // =========================================================================
  "staff.portal": "Team member area",
  "meta.staffTitle": "Team member area | Turkan Abla",
  "staff.reset.title": "Reset password",
  "staff.reset.text": "Enter your email address and we’ll send you a password reset link.",
  "staff.reset.sent": "We have sent a link to reset your password. Please check your inbox.",
  "staff.reset.submit": "Send reset link",
  "staff.reset.back": "Back to sign in",
  "staff.login.title": "Welcome back",
  "staff.login.text": "Sign in to manage your calendar and profile.",
  "staff.login.forgot": "Forgot password?",
  "staff.login.submit": "Sign in",
  "staff.error.bothFields": "Please enter both your email address and password.",
  "staff.error.emailForReset": "Please enter your email address to reset your password.",
  "staff.error.accessDenied": "This sign-in is for team members. If you own the business, use Business sign in instead.",
  "staff.error.signInFailed": "Could not sign in. Check your email address and password.",
  "staff.error.resetFailed": "We couldn’t send the reset email. Please try again.",
  "staff.quote": "Tools that help beauty professionals do their best work.",
  "staff.quoteAttrib": "Turkan Abla Staff Platform",
  "staff.imageAlt": "Beauty professional at work",

  // =========================================================================
  // Staff dashboard  (src/app/staff/dashboard/page.tsx)
  // =========================================================================
  // dash.nav.* is the portal's primary navigation, so Title Case; dash.title.*
  // is the page heading it opens, so sentence case.
  "dash.nav.calendar": "My Calendar",
  "dash.nav.timeOff": "Time Off",
  "dash.nav.redeem": "Redeem",
  "dash.title.redeem": "Redeem a code",
  "dash.nav.profile": "My Profile",
  "dash.nav.settings": "Account Settings",
  "dash.title.calendar": "My calendar",
  "dash.title.timeOff": "Time off",
  "dash.title.profile": "My profile",
  "dash.title.settings": "Account settings",
  "dash.schedule": "Your schedule",
  "dash.activeShift": "Active shift",
  "dash.offToday": "Not working today",
  "dash.saveSuccess": "Your profile settings have been saved.",
  "dash.saveFailed": "We couldn’t save your profile settings. Please try again.",
  // Header fallbacks for a profiles row with no display_name / roleTitle. The
  // sentinel held in state stays English because the profile editor writes
  // that same object back through /api/staff/self - these are display only.
  "dash.defaultName": "Team member",
  "dash.defaultRole": "Team member",

  // =========================================================================
  // Staff profile editor  (src/components/StaffProfileEditor.tsx)
  // =========================================================================
  "editor.editPerson": "Edit {name}",
  "editor.myProfile": "My profile",
  "editor.subtitleTheir": "Manage their details, services and availability.",
  "editor.subtitleYour": "Manage your details, services and availability.",
  "editor.tab.general": "General",
  "editor.tab.services": "Services",
  "editor.tab.hours": "Hours",
  "editor.accountDetails": "Account details",
  "editor.aboutPlaceholder": "Specialities, experience and anything customers should know…",
  "status.Active": "Active",
  "status.Inactive": "Inactive",
  "status.Pending Invite": "Invitation sent",
  "editor.hideFromProfile": "Do not show on business profile",
  "editor.personalInfo": "Personal information",
  "editor.fullAddressPlaceholder": "Full address",
  "editor.emergencyNamePlaceholder": "Jane Doe",
  "editor.servicesTitleTheir": "Services they offer",
  "editor.servicesTitleYour": "Services you offer",
  "editor.servicesHintTheir":
    "Select one from the salon menu, or add a service of their own. Set the price and duration for each.",
  "editor.servicesHintYour":
    "Select one from the salon menu, or add a service of your own. Set the price and duration for each.",
  "editor.fromMenu": "From your salon’s menu",
  "editor.fromMenuHint": "Select to add. You can change the price afterwards.",
  "editor.addService": "Add a service",
  "editor.servicePlaceholder": "e.g. Cut and blow dry",
  "editor.serviceNamePlaceholder": "Service name",
  "editor.serviceNameAria": "Service name",
  "editor.priceAria": "Price",
  "editor.durationAria": "Duration in minutes",
  "editor.minutesShort": "min",
  "editor.minutesAbbrev": "m",
  "editor.error.name": "Give the service a name.",
  "editor.error.price": "Enter a price, or 0 if the service is free.",
  "editor.error.duration": "Enter a duration of at least 5 minutes.",
  "editor.error.fullName": "Enter the team member’s full name.",
  "editor.noServicesTitle": "No services yet.",
  "editor.noServicesTheir": "Add a service above and they can start taking bookings for it.",
  "editor.noServicesYour": "Add a service above and you can start taking bookings for it.",
  "editor.serviceCount": { one: "1 service", other: "{count} services" },
  "editor.untitledService": "Untitled service",
  "editor.serviceFallback": "Service",
  "editor.done": "Done",
  "editor.removeService": "Remove {name}",
  "editor.categoryAria": "Category",
  "editor.categoryOptional": "Category (optional)",
  "editor.workingHours": "Working hours",
  "editor.hoursHint": "Set your standard weekly availability.",
  "editor.sameAsBusiness": "Same as business hours",
  "editor.sameAsBusinessHint": "Follows the business's opening hours, including any later changes. Untick to set their own hours.",
  "editor.hoursInvalid": "Check the working hours: the finishing time must be after the starting time.",
  "editor.hoursInvalidDay": "The finishing time must be after the starting time.",
  "editor.working": "Working",
  "editor.to": "to",
  "editor.off": "Off",
  "editor.saveChanges": "Save changes",

  // ---- weekday label map. The LEFT-HAND side is the stored availability key.
  "day.Monday": "Monday",
  "day.Tuesday": "Tuesday",
  "day.Wednesday": "Wednesday",
  "day.Thursday": "Thursday",
  "day.Friday": "Friday",
  "day.Saturday": "Saturday",
  "day.Sunday": "Sunday",
} as const;

const tr: TrOf<typeof en> = {
  // ---- sign in / register shell
  "auth.portal": "İşletme hesabı",
  "meta.loginTitle": "İşletme girişi veya hesap oluşturma | Turkan Abla",
  "meta.loginDescription": "Turkan Abla işletme hesabınıza 6 haneli e-posta koduyla giriş yapın ya da salonunuz, kliniğiniz veya stüdyonuz için hesap oluşturun.",
  "meta.staffLoginTitle": "Çalışan girişi | Turkan Abla",
  "auth.joinTeam": "{business} ekibine katılın",
  "auth.joinYourTeam": "Ekibinize katılın",
  "auth.tab.login": "İşletme Girişi",
  "auth.tab.register": "İşletme Hesabı Oluştur",
  "auth.tab.staff": "Çalışan Girişi",
  "auth.tab.loginShort": "Giriş Yap",
  "auth.tab.registerShort": "Hesap Oluştur",
  "auth.staffTitle": "Çalışan girişi",
  "auth.staffHint": "İşletmenizin sizi davet ettiği e-posta adresiyle giriş yapın.",
  "auth.forgotPassword": "Şifrenizi mi unuttunuz?",
  "auth.acceptInvitation": "Daveti kabul et",
  "auth.createAccount": "İşletme hesabı oluştur",

  // ---- shared field labels
  "field.email": "E-posta adresi",
  "field.password": "Şifre",
  "field.confirmPassword": "Şifre tekrarı",
  "field.firstName": "Ad",
  "field.lastName": "Soyad",
  "field.nickname": "Takma ad (isteğe bağlı)",
  "field.mobile": "Cep telefonu numarası",
  "field.countryCode": "Ülke telefon kodu",
  "field.fullName": "Ad soyad",
  "field.phone": "Telefon numarası",
  "field.dob": "Doğum tarihi",
  "field.otherCategory": "İşletmeniz ne yapıyor?",
  "field.otherCategoryPlaceholder": "Örneğin: kına sanatçısı",
  "field.otherCategoryHelp": "Sayfanızda \"Diğer\" yerine bu yazı görünür. 2-60 karakter.",
  "field.about": "Hakkında",
  "field.roleTitle": "Görev / unvan",
  "field.status": "Durum",
  "field.homeAddress": "Ev adresi",
  "field.emergencyName": "Acil durumda aranacak kişi",
  "field.emergencyPhone": "Acil durum telefonu",

  // ---- progress / button states
  "action.signingIn": "Giriş yapılıyor…",
  "action.creatingAccount": "Hesap oluşturuluyor…",
  "action.verifying": "Doğrulanıyor…",
  "action.sending": "Gönderiliyor…",
  "action.showPassword": "Şifreyi göster",
  "action.hidePassword": "Şifreyi gizle",

  // ---- terms checkbox. Turkish puts the verb last, so the fragments are
  // arranged as a list rather than as an English-shaped sentence.
  "terms.intro": "Şunları onaylıyorum:",
  "terms.terms": "Kullanım Koşulları’nı kabul ediyorum",
  "terms.and": "ve",
  "terms.privacy": "Gizlilik Politikası’nı okudum",
  "terms.end": ".",

  // ---- forgot password
  "reset.title": "Şifre sıfırlama",
  "reset.sent":
    "Bu e-posta adresine ait bir hesap varsa, sıfırlama bağlantısı kısa süre içinde ulaşır.",
  "reset.submit": "Sıfırlama bağlantısı gönder",
  "reset.back": "Girişe dön",

  // ---- marketing half
  "hero.imageAlt": "Güzellik salonunda bir işletme sahibi",
  "hero.title": "Doğru müşterilerin sizi bulmasını sağlayın",
  "hero.body":
    "Eksiksiz bir hizmet profili, doğru müşterilerin işletmenizi bulmasını sağlar.",

  "alert.changeEmail": "E-postayı değiştir",

  // ---- wizard chrome
  "wizard.eyebrow": "İşletme kurulumu",
  "wizard.title": "İşletme profilinizi tamamlayın",
  "wizard.subtitle": "Bu adımları tamamladığınızda ve sayfanız yayına alma kontrollerimizden geçtiğinde yayına girer. Belgeleriniz incelendikten sonra Doğrulanmış rozeti eklenir.",
  "wizard.finish": "Kurulumu tamamla",
  "wizard.saveContinue": "Kaydet ve devam et",

  // ---- pazarlama tercihleri
  "marketing.title": "Pazarlama tercihleri (isteğe bağlı)",
  "marketing.emailOptIn":
    "Turkan Abla’daki işletmelere yönelik fırsat ve haberler — örneğin yeni özellikler ve öne çıkarma fırsatları — bana e-posta ile gönderilsin.",
  "marketing.smsOptIn": "Turkan Abla’daki işletmelere yönelik fırsat ve haberler bana SMS ile gönderilsin.",
  "marketing.note":
    "İsteğe bağlıdır. Turkan Abla, platformdaki hizmetlerle ilgili fırsat ve haberleri yalnızca işaretlediğiniz kanallardan gönderir. Onayınızı istediğiniz zaman hesap ayarlarınızdan veya size gönderilen herhangi bir mesaj üzerinden geri çekebilirsiniz.",

  // ---- step 2
  "step2.title": "E-posta adresinizi doğrulayın",
  "step2.text":
    "E-posta adresinize 6 haneli bir kod gönderdik. Adresin size ait olduğunu doğrulamak için kodu aşağıya girin.",
  "step2.statusTitle": "E-posta doğrulaması",
  "step2.verified": "E-posta doğrulandı",
  "step2.enterCode": "Şu adrese gönderilen kodu girin: {email}",
  "step2.enterCodeNoEmail": "E-posta adresinize gönderilen kodu girin",
  "step2.codeLabel": "6 haneli e-posta kodu",
  "step2.verifyEmail": "E-postayı doğrula",
  "step2.changeEmail": "E-postayı değiştir",
  "step2.newEmailLabel": "Yeni e-posta adresinizi girin",
  "step2.updateResend": "Güncelle ve kodu yeniden gönder",
  "step2.noCode":
    "Kod ulaşmadıysa spam klasörünüzü kontrol edin ya da kodu yeniden gönderin.",
  "step2.resendIn": "Yeniden gönder ({seconds} sn)",
  "step2.resend": "E-postayı yeniden gönder",
  "notice.codeSentTo": "Doğrulama kodu şu adrese gönderildi: {email}.",
  "notice.codeSent": "Doğrulama kodu gönderildi.",
  "notice.newCodeSent": "Yeni 6 haneli doğrulama kodu şu adrese gönderildi: {email}.",
  "notice.finishSignup": "E-postanız doğrulandı. Aşağıdaki bilgilerinizi kontrol edin, koşulları kabul edin ve kaydı tamamlamak için “İşletme hesabı oluştur” düğmesine basın.",

  // ---- step 3
  "step3.title": "İşletme kimliği ve herkese açık iletişim bilgileri",
  "step3.text":
    "İşletme sahibine ait bilgiler gizli tutulur ve müşterilerin gördüğü bilgilerden ayrı saklanır.",
  "field.tradingName": "İşletme adı",
  "field.businessName": "İşletme adı",
  "field.category": "Kategori",
  "field.categoryPlaceholder": "Ana kategorinizi seçin",
  "validate.businessName": "İşletme adınızı girin.",
  "field.legalName": "Yasal unvan",
  "field.legalStructure": "Hukuki yapı",
  "legalStructure.sole_trader": "Şahıs işletmesi",
  "legalStructure.limited_company": "Limited şirket",
  "legalStructure.partnership": "Adi ortaklık",
  "legalStructure.other": "Diğer",
  "field.registrationNumber": "Sicil numarası (varsa)",
  "field.publicEmail": "Randevu e-posta adresi",
  "field.publicPhone": "Randevu telefon numarası",
  "field.website": "Web sitesi (isteğe bağlı)",
  "step3.authorisedRep": "Bu işletmeyi temsil etmeye yetkiliyim.",
  "step3.dobLabel": "Doğum tarihiniz",
  "step3.showEmail": "E-posta adresimi herkese açık göster",
  "step3.showPhone": "Telefon numaramı herkese açık göster",
  "step3.showAddress": "Adresimi herkese açık göster",

  // ---- step 4
  "step4.title": "Hizmetleriniz ve çalışma bölgeniz",
  "step4.text":
    "Şimdilik yalnızca kategorilerinizi seçin. Hizmetlerinizi ve fiyatlarını hemen ardından panelinizden ekleyeceksiniz.",
  "step4.offerTitle": "Hizmet kategorileri",
  "step4.offerText":
    "Size uyan tüm kategorileri seçin. İlk seçtiğiniz kategori ana kategoriniz olur.",
  "field.streetAddress": "Açık adres (sabit bir işletme adresi için zorunludur)",
  "step4.modesTitle": "Hizmet verme şekliniz",
  "mode.physical": "Sabit bir işletme adresinde",
  "mode.mobile": "Adrese hizmet (müşterinin adresinde)",
  "mode.online": "Çevrimiçi",
  "step4.travelTitle": "Gittiğiniz bölgeler",
  "step4.travelText":
    "Bu posta kodlarında arama yapan müşteriler, adrese hizmet randevuları için sizi görür.",
  "step4.postcodesLabel": "Hizmet verdiğiniz posta kodları",

  // ---- step 5
  "step5.title": "Müsaitlik, erişilebilirlik ve güven",
  "step5.text": "Bu bilgiler müşterilerin doğru işletmeyi bulmasına ve ne bekleyeceklerini bilmesine yardımcı olur.",
  "step5.previewLabel": "Profil önizlemesi",
  "step5.yourBusiness": "İşletmeniz",
  "step5.noCategories": "Henüz kategori yok",
  "step5.travelsTo": "Gidilen posta kodları: {postcodes}",
  "step5.publicContact": "Herkese açık iletişim: {contacts}",
  "contact.email": "e-posta",
  "contact.phone": "telefon",
  "contact.address": "adres",
  "contact.none": "hiçbiri seçilmedi",
  "step5.sameDay": "Aynı gün randevuları",
  "step5.evenings": "Akşam randevuları",
  "step5.weekends": "Hafta sonu randevuları",
  "field.maxAdvance": "Randevular en fazla kaç gün öncesinden alınabilir",
  "step5.languagesTitle": "Hizmet verdiğiniz diller",
  "step5.otherLanguage": "Diğer dil",
  "step5.otherLanguagePlaceholder": "Diğer dil…",
  "step5.accessibilityTitle": "Erişilebilirlik ve olanaklar",
  "field.qualifications": "Mesleki yeterlilik, belgeler ve ilgili deneyim",
  "step5.insurance":
    "Mesleki sigortamın güncel olduğunu ve inceleme için sunulabileceğini onaylıyorum.",
  "field.cancellationPolicy": "İptal ve randevuya gelmeme politikası",
  "field.depositPolicy": "Kapora ve iade politikası (isteğe bağlı)",
  "step5.publicationLabel": "Yayın durumu:",
  "step5.publicationGb": "kurulumu tamamladığınızda ve sayfanız yayına alma kontrollerimizden geçtiğinde yayına girer. Sigortanızı ve belgelerinizi inceledikten sonra Doğrulanmış rozetini ekleriz.",

  // ---- language label map
  "language.English": "İngilizce",
  "language.Turkish": "Türkçe",
  "language.Kurdish": "Kürtçe",
  "language.Russian": "Rusça",
  "language.Bulgarian": "Bulgarca",
  "language.Arabic": "Arapça",
  "language.French": "Fransızca",
  "language.German": "Almanca",

  // ---- accessibility label map
  "accessibility.Step-free access": "Basamaksız giriş",
  "accessibility.Wheelchair space": "Tekerlekli sandalye alanı",
  "accessibility.Accessible toilet": "Engelli tuvaleti",
  "accessibility.Quiet appointments": "Sessiz randevular",
  "accessibility.Hearing support": "İşitme desteği",
  "accessibility.Parking": "Otopark",

  // ---- step 6, Turkish membership
  "step6.tr.includes":
    "Profiliniz, {seats} çalışan girişi ve her randevu için bir e-posta bildirimi dahildir. Müşteriler ödemeyi doğrudan işletmenizde yapar.",
  "step6.tr.checkAgain": "Yeniden kontrol et",
  "step6.tr.opening": "Güvenli ödeme sayfası açılıyor…",

  // ---- step 6, Stripe Connect
  "step6.gb.title": "Çevrimiçi randevuların ödemesini alın",
  "step6.gb.text":
    "Ödeme hesabınızı, kimlik kontrollerini ve banka bilgilerinizi Stripe yönetir. Bu bilgileri hiçbir zaman görmeyiz ve saklamayız.",
  "step6.gb.notReadyBody":
    "Kurulumu şimdi tamamlayıp ödeme hesabınızı daha sonra panelinizdeki Kazançlar sekmesinden bağlayabilirsiniz. O zamana kadar randevu kabul etmeye devam edebilirsiniz, ancak çevrimiçi ödeme alamazsınız.",
  "step6.notReady": "Bu adımı daha sonra da tamamlayabilirsiniz",

  // ---- errors and per-field validation
  "validate.nameEmail": "Adınızı ve e-posta adresinizi girin.",
  "validate.passwordMismatch": "Şifreler eşleşmiyor.",
  "validate.acceptTerms":
    "Devam etmek için Kullanım Koşulları’nı kabul edin ve Gizlilik Politikası’nı okuduğunuzu onaylayın.",
  "error.accountExists": "Bu e-posta adresi zaten kayıtlı. Bunun yerine giriş yapın.",
  "error.couldNotCreate": "Hesap oluşturulamadı. Lütfen tekrar deneyin.",
  "error.couldNotSignIn": "Giriş yapılamadı. Lütfen tekrar deneyin.",
  "error.invalidInvite": "Bu davet bağlantısı geçerli değil. Lütfen işletmenizden yeni bir davet göndermesini isteyin.",
  "error.profileMissing": "Hesap bilgileriniz bulunamadı. Lütfen tekrar giriş yapın; sorun devam ederse destek ekibiyle iletişime geçin.",
  "error.signInAgain": "Lütfen tekrar giriş yapın.",
  "error.invalidEmail": "Lütfen geçerli bir e-posta adresi girin.",
  "error.sendCodeFailed": "Yeni e-posta adresine kod gönderilemedi. Lütfen tekrar deneyin.",
  "error.codeMismatch": "Girdiğiniz kod doğru değil. Lütfen kontrol edip tekrar deneyin.",
  "error.emailRateLimit": "Çok fazla e-posta istendi. Lütfen bir dakika bekleyip tekrar deneyin.",
  "error.resendFailed":
    "Doğrulama e-postası yeniden gönderilemedi. Lütfen kısa süre sonra tekrar deneyin.",
  "error.verifyEmailFirst": "Devam etmeden önce e-posta adresinizi doğrulayın.",
  "error.saveFailed": "Kurulum bilgileriniz kaydedilemedi. Lütfen tekrar deneyin.",
  "error.resetFailed": "Sıfırlama e-postası gönderilemedi. Lütfen tekrar deneyin.",
  "error.fixFields": "Lütfen aşağıda işaretlenen alanları düzeltin.",
  "register.title": "Ücretsiz işletme hesabınızı oluşturun",
  "login.title": "İşletme hesabınıza giriş yapın",
  "login.newHere": "Turkan Abla’da yeni misiniz?",
  "login.listBusiness": "İşletmenizi ekleyin",
  "fieldError.code.invalid_phone": "Bu bir cep telefonu numarası gibi görünmüyor. Örnek: 0532 123 45 67",
  "fieldError.code.invalid_email": "Bu bir e-posta adresi gibi görünmüyor. Örnek: ad@ornek.com",
  "fieldError.code.invalid_website": "Bu bir web sitesi adresi gibi görünmüyor. Örnek: www.salonunuz.com",
  "fieldError.code.invalid_postcode": "Bu geçerli bir posta kodu gibi görünmüyor. Örnek: N1 9GU",
  "fieldError.code.invalid_district": "N1 ya da SW1A gibi bir posta kodu bölgesi girin.",
  "fieldError.code.invalid_company_number": "Birleşik Krallık şirket numarası 8 karakterdir, örneğin 01234567 ya da SC123456.",
  "fieldError.code.invalid_registration": "Yalnızca harf ve rakam kullanın.",
  "fieldError.code.invalid_choice": "1 ile 365 arasında bir sayı seçin.",
  "fieldError.code.country_locked": "İşletmenizin ülkesi zaten kayıtlı. Değiştirmeniz mi gerekiyor? Bize ulaşın.",
  "fieldError.mobileRequired": "Randevularla ilgili size ulaşabilmemiz için cep telefonu numaranızı girin.",

  "fieldError.businessName": "İşletme adınızı girin.",
  "fieldError.legalName": "Bu işletmenin resmî kayıtlardaki yasal unvanını girin.",
  "fieldError.authorisedRep":
    "Bu işletmeyi temsil etmeye yetkili olduğunuzu onaylayın.",
  "fieldError.otherCategory": "İşletmenizin ne yaptığını 2-60 karakterle yazın.",
  "error.phoneTaken": "Bu telefon numarası zaten başka bir hesaba bağlı.",
  "fieldError.categories":
    "Müşterilerin sizi bulabilmesi için en az bir kategori seçin.",
  "fieldError.deliveryModes": "En az bir hizmet verme şekli seçin.",
  "fieldError.city": "İlçenizi veya şehrinizi girin.",
  "fieldError.localArea": "Bulunduğunuz semti girin.",
  "fieldError.postcode": "Posta kodunuzu girin.",
  "fieldError.streetAddress": "Fiziksel bir konum için açık adres gerekir.",
  "fieldError.serviceAreaCity": "Hizmet verdiğiniz şehri girin.",
  "fieldError.serviceAreaPostcodes":
    "Hizmet verdiğiniz en az bir posta kodu ekleyin.",
  "fieldError.insurance": "Mesleki sigortanızın güncel olduğunu onaylayın.",
  "fieldError.cancellationPolicy":
    "İptal ve randevuya gelmeme politikanızı açıklayın.",

  // ---- staff sign in
  "staff.portal": "Çalışan paneli",
  "meta.staffTitle": "Çalışan paneli | Turkan Abla",
  "staff.reset.title": "Şifre sıfırlama",
  "staff.reset.text":
    "E-posta adresinizi girin, size bir şifre sıfırlama bağlantısı gönderelim.",
  "staff.reset.sent":
    "Şifrenizi sıfırlamanız için bir bağlantı gönderdik. Lütfen gelen kutunuzu kontrol edin.",
  "staff.reset.submit": "Sıfırlama bağlantısı gönder",
  "staff.reset.back": "Girişe dön",
  "staff.login.title": "Tekrar hoş geldiniz",
  "staff.login.text": "Takviminizi ve profilinizi yönetmek için giriş yapın.",
  "staff.login.forgot": "Şifrenizi mi unuttunuz?",
  "staff.login.submit": "Giriş yap",
  "staff.error.bothFields": "Lütfen hem e-posta adresinizi hem de şifrenizi girin.",
  "staff.error.emailForReset":
    "Şifrenizi sıfırlamak için lütfen e-posta adresinizi girin.",
  "staff.error.accessDenied": "Bu giriş çalışanlar içindir. İşletme sahibiyseniz İşletme Girişi’ni kullanın.",
  "staff.error.signInFailed":
    "Giriş yapılamadı. E-posta adresinizi ve şifrenizi kontrol edin.",
  "staff.error.resetFailed":
    "Sıfırlama e-postası gönderilemedi. Lütfen tekrar deneyin.",
  "staff.quote": "Güzellik uzmanlarının işini en iyi şekilde yapmasına yardımcı olan araçlar.",
  "staff.quoteAttrib": "Turkan Abla Çalışan Platformu",
  "staff.imageAlt": "İş başında bir güzellik uzmanı",

  // ---- staff dashboard
  "dash.nav.calendar": "Takvimim",
  "dash.nav.timeOff": "İzinler",
  "dash.nav.redeem": "Kodlar",
  "dash.title.redeem": "Kod kullanımı",
  "dash.nav.profile": "Profilim",
  "dash.nav.settings": "Hesap Ayarları",
  "dash.title.calendar": "Takvimim",
  "dash.title.timeOff": "İzinler",
  "dash.title.profile": "Profilim",
  "dash.title.settings": "Hesap ayarları",
  "dash.schedule": "Programınız",
  "dash.activeShift": "Aktif vardiya",
  "dash.offToday": "Bugün çalışmıyor",
  "dash.saveSuccess": "Profil ayarlarınız kaydedildi.",
  "dash.saveFailed": "Profil ayarlarınız kaydedilemedi. Lütfen tekrar deneyin.",
  "dash.defaultName": "Çalışan",
  "dash.defaultRole": "Çalışan",

  // ---- staff profile editor
  "editor.editPerson": "Düzenle: {name}",
  "editor.myProfile": "Profilim",
  // "availability" here is literally the Hours tab, so the Turkish names the
  // tab ("çalışma saatleri") rather than the abstract "uygunluk".
  "editor.subtitleTheir":
    "Bu kişinin bilgilerini, hizmetlerini ve çalışma saatlerini yönetin.",
  "editor.subtitleYour": "Bilgilerinizi, hizmetlerinizi ve çalışma saatlerinizi yönetin.",
  "editor.tab.general": "Genel",
  "editor.tab.services": "Hizmetler",
  "editor.tab.hours": "Saatler",
  "editor.accountDetails": "Hesap bilgileri",
  "editor.aboutPlaceholder":
    "Uzmanlık alanları, deneyim ve müşterilerin bilmesi gereken diğer bilgiler…",
  "status.Active": "Aktif",
  "status.Inactive": "Pasif",
  "status.Pending Invite": "Davet gönderildi",
  "editor.hideFromProfile": "İşletme profilinde gösterilmesin",
  "editor.personalInfo": "Kişisel bilgiler",
  "editor.fullAddressPlaceholder": "Açık adres",
  "editor.emergencyNamePlaceholder": "Ayşe Yılmaz",
  "editor.servicesTitleTheir": "Sunduğu hizmetler",
  "editor.servicesTitleYour": "Sunduğunuz hizmetler",
  "editor.servicesHintTheir":
    "İşletme menüsünden bir hizmet seçin ya da bu kişiye özel bir hizmet ekleyin. Her hizmetin fiyatını ve süresini siz belirleyin.",
  "editor.servicesHintYour":
    "İşletme menüsünden bir hizmet seçin ya da kendi hizmetinizi ekleyin. Her hizmetin fiyatını ve süresini siz belirleyin.",
  "editor.fromMenu": "İşletmenizin menüsünden",
  "editor.fromMenuHint": "Eklemek için seçin. Fiyatı sonradan değiştirebilirsiniz.",
  "editor.addService": "Hizmet ekleyin",
  "editor.servicePlaceholder": "örn. Kesim ve fön",
  "editor.serviceNamePlaceholder": "Hizmet adı",
  "editor.serviceNameAria": "Hizmet adı",
  "editor.priceAria": "Fiyat",
  "editor.durationAria": "Dakika cinsinden süre",
  "editor.minutesShort": "dk",
  "editor.minutesAbbrev": "dk",
  "editor.error.name": "Hizmete bir ad verin.",
  "editor.error.price": "Bir fiyat girin; hizmet ücretsizse 0 yazın.",
  "editor.error.duration": "En az 5 dakikalık bir süre girin.",
  "editor.error.fullName": "Çalışanın adını ve soyadını girin.",
  "editor.noServicesTitle": "Henüz hizmet yok.",
  "editor.noServicesTheir":
    "Yukarıdan bir hizmet ekleyin; bu kişi o hizmet için randevu kabul etmeye başlayabilir.",
  "editor.noServicesYour":
    "Yukarıdan bir hizmet ekleyin; o hizmet için randevu kabul etmeye başlayabilirsiniz.",
  "editor.serviceCount": { one: "1 hizmet", other: "{count} hizmet" },
  "editor.untitledService": "Adsız hizmet",
  "editor.serviceFallback": "Hizmet",
  "editor.done": "Tamam",
  "editor.removeService": "Kaldır: {name}",
  "editor.categoryAria": "Kategori",
  "editor.categoryOptional": "Kategori (isteğe bağlı)",
  "editor.workingHours": "Çalışma saatleri",
  "editor.hoursHint": "Her hafta düzenli olarak çalıştığınız saatleri belirleyin.",
  "editor.sameAsBusiness": "İşletmenin çalışma saatleriyle aynı",
  "editor.sameAsBusinessHint": "İşletmenin çalışma saatlerini, sonradan yapılan değişiklikler dahil, otomatik olarak izler. Kendi saatlerini belirlemek için işareti kaldırın.",
  "editor.hoursInvalid": "Çalışma saatlerini kontrol edin: bitiş saati başlangıç saatinden sonra olmalı.",
  "editor.hoursInvalidDay": "Bitiş saati başlangıç saatinden sonra olmalı.",
  "editor.working": "Çalışıyor",
  "editor.to": "–",
  "editor.off": "Çalışmıyor",
  "editor.saveChanges": "Değişiklikleri kaydet",

  // ---- weekday labels
  "day.Monday": "Pazartesi",
  "day.Tuesday": "Salı",
  "day.Wednesday": "Çarşamba",
  "day.Thursday": "Perşembe",
  "day.Friday": "Cuma",
  "day.Saturday": "Cumartesi",
  "day.Sunday": "Pazar",
};

export const businessAuthMessages: Messages<typeof en> = { en, tr };

type BusinessAuthKey = keyof typeof en;

function keyIn(key: string): BusinessAuthKey | null {
  return key in en ? (key as BusinessAuthKey) : null;
}

/**
 * The label key for a stored ENGLISH weekday name, or null when the value is
 * not one of Monday..Sunday. NEVER translate the stored value: BookingCalendar
 * matches format(day, "EEEE") against it.
 */
export function dayLabelKey(day: string): BusinessAuthKey | null {
  return keyIn(`day.${day}`);
}

/** Label key for a stored language, or null for a custom one the owner typed. */
export function languageLabelKey(language: string): BusinessAuthKey | null {
  return keyIn(`language.${language}`);
}

/** Label key for a stored accessibility feature. */
export function accessibilityLabelKey(feature: string): BusinessAuthKey | null {
  return keyIn(`accessibility.${feature}`);
}

/** Label key for a delivery mode id (physical / mobile / online). */
export function deliveryModeLabelKey(mode: string): BusinessAuthKey | null {
  return keyIn(`mode.${mode}`);
}

/** Label key for a staff status value. The value itself stays English. */
export function staffStatusLabelKey(status: string): BusinessAuthKey | null {
  return keyIn(`status.${status}`);
}
