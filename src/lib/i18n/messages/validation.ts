/**
 * Strings owned by the pure helpers in src/lib: validation.ts, errors.ts and
 * clientSegments.ts.
 *
 * These live in their own namespace because their callers are NOT React. A
 * form validator, an API route and a node test all need the same sentence, so
 * the helper takes a `locale` argument and reads this table directly rather
 * than going through LocaleContext.
 *
 * Read the style rules in ../t.ts before adding a Turkish value.
 */

import type { Messages, TrOf } from "../t.ts";

const en = {
  // ---- password policy
  //
  // One WHOLE sentence per combination of unmet requirements. The old code
  // comma-joined English noun fragments ("at least 6 characters", "a capital
  // letter"), which cannot be translated: Turkish needs the verb agreement and
  // the case endings to change with the list, and the joining comma is not the
  // right connector in either language.
  "password.error.length": "Your password must be at least 6 characters long.",
  "password.error.capital": "Your password must include a capital letter.",
  "password.error.symbol": "Your password must include a symbol, for example ! ? # $ %.",
  "password.error.lengthCapital":
    "Your password must be at least 6 characters long and include a capital letter.",
  "password.error.lengthSymbol":
    "Your password must be at least 6 characters long and include a symbol, for example ! ? # $ %.",
  "password.error.capitalSymbol":
    "Your password must include a capital letter and a symbol, for example ! ? # $ %.",
  "password.error.all":
    "Your password must be at least 6 characters long and include a capital letter and a symbol, for example ! ? # $ %.",
  "password.hint": "Use 6 or more characters, including a capital letter and a symbol.",

  // ---- age
  // "You must be 16 and above" was ungrammatical after "be"; "or over" also
  // matches the wording used in the Terms.
  "age.min16": "You must be 16 or over to use this platform.",
  "age.min18": "You must be 18 or over to set up a business account.",
  // The registration refusal. The first sentence is the owner's wording and is
  // the same for both account types apart from the age.
  "age.under18": "You are under 18 and cannot register. Business accounts are for adults aged 18 or over.",
  "age.under16": "You are under 16 and cannot register. Customer accounts are for people aged 16 or over.",
  "age.dobIncomplete": "Choose the day, month and year of your date of birth.",
  "age.dobInvalid": "That date of birth is not valid. Please check the day, month and year.",
  // The three-select date of birth field (DateOfBirthSelect).
  "dob.legend": "Date of birth",
  "dob.day": "Day",
  "dob.month": "Month",
  "dob.year": "Year",
  "dob.why18":
    "We ask this only to check that you are 18 or over. We do not keep your date of birth, only a record that the check was passed.",
  "dob.why16":
    "We ask this to check that you are 16 or over. Your date of birth is saved on your profile, where you can see and change it.",
  // Whole sentences again rather than an assembled "X years, Y months": English
  // pluralises both halves independently and Turkish pluralises neither.
  "age.oneYear": "Age today: 1 year.",
  "age.manyYears": "Age today: {years} years.",
  "age.oneYearOneMonth": "Age today: 1 year and 1 month.",
  "age.oneYearManyMonths": "Age today: 1 year and {months} months.",
  "age.manyYearsOneMonth": "Age today: {years} years and 1 month.",
  "age.manyYearsManyMonths": "Age today: {years} years and {months} months.",

  // ---- friendly error copy, keyed by Supabase / Firebase error code
  "error.generic": "Something went wrong. Please try again.",
  "error.otpExpired": "This verification code has expired. Please request a new one.",
  "error.otpDisabled": "Code sign-in is not enabled for this account.",
  "error.emailRateLimit": "Too many emails requested. Please wait a minute and try again.",
  "error.smsRateLimit": "Too many text messages requested. Please wait a minute and try again.",
  "error.requestRateLimit": "Too many attempts. Please wait a moment and try again.",
  "error.emailExists": "This email address already has an account. Please sign in instead.",
  "error.phoneExists": "This mobile number is already linked to another account.",
  "error.userExists": "An account with these details already exists. Please sign in instead.",
  "error.invalidCredentials": "Incorrect email address or password. Please try again.",
  "error.emailNotConfirmed": "Please verify your email address before signing in.",
  "error.phoneNotConfirmed": "Please verify your mobile number before signing in.",
  "error.weakPassword": "Your password is too weak. Please choose a stronger one.",
  "error.weakPasswordLength": "Your password is too weak. Passwords need at least 6 characters.",
  "error.samePassword": "Please choose a password you have not used before.",
  "error.invalidEmail": "Please enter a valid email address.",
  "error.validationFailed": "Please check the details you entered and try again.",
  "error.smsSendFailed": "We could not send a message to that number. Please check it and try again.",
  "error.phoneProviderDisabled":
    "Mobile verification is temporarily unavailable. Please try again later.",
  "error.emailProviderDisabled":
    "Email verification is temporarily unavailable. Please try again later.",
  "error.signupDisabled": "New accounts can’t be created right now. Please try again later.",
  "error.userNotFound": "We could not find an account with these details.",
  "error.userNotFoundEmail": "We could not find an account with this email address.",
  "error.sessionExpired": "Your session has expired. Please sign in again.",
  "error.captchaFailed": "Verification failed. Please refresh the page and try again.",
  "error.tooManyRequests": "Too many attempts. Please wait a while and try again.",
  "error.network": "Network error. Please check your internet connection.",
  "error.userDisabled": "This account has been disabled. Please contact support.",
  "error.requiresRecentLogin": "For your security, please sign in again before continuing.",
  "error.popupClosed": "The sign-in window was closed before it finished.",
  "error.operationNotAllowed": "This sign-in method is not currently available.",
  "error.invalidPhone": "Please enter a valid phone number.",
  "error.missingPhone": "Please enter a phone number.",
  "error.smsQuota": "The text message limit has been reached for now. Please try again later.",
  "error.invalidCode": "The verification code is invalid. Please check it and try again.",
  "error.verificationExpired": "Your verification session expired. Please request a new code.",
  "error.invalidActionCode": "This link is invalid or has already been used.",
  "error.expiredActionCode": "This link has expired. Please request a new one.",
  "error.permissionDenied": "You do not have permission to do that.",
  "error.unavailable": "The service is temporarily unavailable. Please try again shortly.",
  "error.notFound": "We couldn’t find that. Please check and try again.",
  "error.alreadyExists": "That already exists.",
  "error.resourceExhausted": "Too many requests. Please wait a moment and try again.",
  "error.cancelled": "That request was cancelled. Please try again.",
  "error.deadlineExceeded": "The request took too long. Please try again.",

  // ---- client segment badges
  // The segment VALUES stay English ("High Spender") because they are compared
  // and used as style-map keys. Only these labels are translated.
  "segment.new": "New",
  "segment.loyal": "Loyal",
  "segment.lapsed": "Lapsed",
  "segment.highSpender": "High spender",
  "segment.birthdaySoon": "Birthday soon",
} as const;

const tr: TrOf<typeof en> = {
  // ---- password policy
  "password.error.length": "Şifreniz en az 6 karakter uzunluğunda olmalıdır.",
  "password.error.capital": "Şifreniz en az bir büyük harf içermelidir.",
  "password.error.symbol": "Şifreniz en az bir sembol içermelidir (örneğin ! ? # $ %).",
  "password.error.lengthCapital":
    "Şifreniz en az 6 karakter uzunluğunda olmalı ve en az bir büyük harf içermelidir.",
  "password.error.lengthSymbol":
    "Şifreniz en az 6 karakter uzunluğunda olmalı ve en az bir sembol içermelidir (örneğin ! ? # $ %).",
  "password.error.capitalSymbol":
    "Şifreniz en az bir büyük harf ve en az bir sembol içermelidir (örneğin ! ? # $ %).",
  "password.error.all":
    "Şifreniz en az 6 karakter uzunluğunda olmalı, en az bir büyük harf ve en az bir sembol içermelidir (örneğin ! ? # $ %).",
  "password.hint": "En az 6 karakter kullanın, en az bir büyük harf ve bir sembol ekleyin.",

  // ---- age
  "age.min16": "Bu platformu kullanmak için 16 yaşında ya da daha büyük olmalısınız.",
  "age.min18": "İşletme kaydı oluşturmak için 18 yaşında veya daha büyük olmanız gerekir.",
  "age.under18": "18 yaşından küçüksünüz ve kayıt olamazsınız. İşletme hesapları yalnızca 18 yaşını doldurmuş yetişkinler içindir.",
  "age.under16": "16 yaşından küçüksünüz ve kayıt olamazsınız. Müşteri hesapları yalnızca 16 yaşını doldurmuş kişiler içindir.",
  "age.dobIncomplete": "Doğum tarihinizin gününü, ayını ve yılını seçin.",
  "age.dobInvalid": "Bu doğum tarihi geçerli değil. Lütfen günü, ayı ve yılı kontrol edin.",
  "dob.legend": "Doğum tarihi",
  "dob.day": "Gün",
  "dob.month": "Ay",
  "dob.year": "Yıl",
  "dob.why18":
    "Bunu yalnızca 18 yaşını doldurduğunuzu kontrol etmek için soruyoruz. Doğum tarihinizi saklamıyoruz; yalnızca kontrolün yapıldığını kaydediyoruz.",
  "dob.why16":
    "Bunu 16 yaşını doldurduğunuzu kontrol etmek için soruyoruz. Doğum tarihiniz profilinize kaydedilir; orada görebilir ve değiştirebilirsiniz.",
  "age.oneYear": "Bugün itibarıyla yaşınız: 1 yıl.",
  "age.manyYears": "Bugün itibarıyla yaşınız: {years} yıl.",
  "age.oneYearOneMonth": "Bugün itibarıyla yaşınız: 1 yıl 1 ay.",
  "age.oneYearManyMonths": "Bugün itibarıyla yaşınız: 1 yıl {months} ay.",
  "age.manyYearsOneMonth": "Bugün itibarıyla yaşınız: {years} yıl 1 ay.",
  "age.manyYearsManyMonths": "Bugün itibarıyla yaşınız: {years} yıl {months} ay.",

  // ---- friendly error copy
  "error.generic": "Bir sorun oluştu. Lütfen tekrar deneyin.",
  "error.otpExpired": "Bu doğrulama kodunun süresi doldu. Lütfen yeni bir kod isteyin.",
  "error.otpDisabled": "Bu hesapta kodla giriş kapalı.",
  "error.emailRateLimit": "Çok fazla e-posta talebi alındı. Lütfen bir dakika bekleyip tekrar deneyin.",
  "error.smsRateLimit": "Çok fazla mesaj talebi alındı. Lütfen bir dakika bekleyip tekrar deneyin.",
  "error.requestRateLimit": "Çok fazla deneme yapıldı. Lütfen biraz bekleyip tekrar deneyin.",
  "error.emailExists": "Bu e-posta adresiyle zaten bir hesap var. Lütfen giriş yapın.",
  "error.phoneExists": "Bu cep telefonu numarası başka bir hesaba bağlı.",
  "error.userExists": "Bu bilgilerle bir hesap zaten var. Lütfen giriş yapın.",
  "error.invalidCredentials": "E-posta adresi veya şifre hatalı. Lütfen tekrar deneyin.",
  "error.emailNotConfirmed": "Giriş yapmadan önce lütfen e-posta adresinizi doğrulayın.",
  "error.phoneNotConfirmed": "Giriş yapmadan önce lütfen cep telefonu numaranızı doğrulayın.",
  "error.weakPassword": "Şifreniz çok zayıf. Lütfen daha güçlü bir şifre seçin.",
  "error.weakPasswordLength": "Şifreniz çok zayıf. Şifreler en az 6 karakter olmalıdır.",
  "error.samePassword": "Lütfen daha önce kullanmadığınız bir şifre seçin.",
  "error.invalidEmail": "Lütfen geçerli bir e-posta adresi girin.",
  "error.validationFailed": "Lütfen girdiğiniz bilgileri kontrol edip tekrar deneyin.",
  "error.smsSendFailed": "Bu numaraya mesaj gönderemedik. Lütfen numarayı kontrol edip tekrar deneyin.",
  "error.phoneProviderDisabled":
    "Telefon doğrulaması geçici olarak kullanılamıyor. Lütfen daha sonra tekrar deneyin.",
  "error.emailProviderDisabled":
    "E-posta doğrulaması geçici olarak kullanılamıyor. Lütfen daha sonra tekrar deneyin.",
  "error.signupDisabled": "Şu anda yeni hesap oluşturulamıyor. Lütfen daha sonra tekrar deneyin.",
  "error.userNotFound": "Bu bilgilere ait bir hesap bulamadık.",
  "error.userNotFoundEmail": "Bu e-posta adresine ait bir hesap bulamadık.",
  "error.sessionExpired": "Oturumunuzun süresi doldu. Lütfen tekrar giriş yapın.",
  "error.captchaFailed": "Doğrulama başarısız oldu. Lütfen sayfayı yenileyip tekrar deneyin.",
  "error.tooManyRequests": "Çok fazla deneme yapıldı. Lütfen bir süre bekleyip tekrar deneyin.",
  "error.network": "Ağ hatası. Lütfen internet bağlantınızı kontrol edin.",
  "error.userDisabled": "Bu hesap devre dışı bırakıldı. Lütfen destek ekibiyle iletişime geçin.",
  "error.requiresRecentLogin": "Güvenliğiniz için lütfen devam etmeden önce tekrar giriş yapın.",
  "error.popupClosed": "Giriş penceresi tamamlanmadan kapatıldı.",
  "error.operationNotAllowed": "Bu giriş yöntemi şu anda kullanılamıyor.",
  "error.invalidPhone": "Lütfen geçerli bir telefon numarası girin.",
  "error.missingPhone": "Lütfen bir telefon numarası girin.",
  "error.smsQuota": "Mesaj gönderim limitine şimdilik ulaşıldı. Lütfen daha sonra tekrar deneyin.",
  "error.invalidCode": "Doğrulama kodu geçersiz. Lütfen kontrol edip tekrar deneyin.",
  "error.verificationExpired": "Doğrulama oturumunuzun süresi doldu. Lütfen yeni bir kod isteyin.",
  "error.invalidActionCode": "Bu bağlantı geçersiz ya da daha önce kullanılmış.",
  "error.expiredActionCode": "Bu bağlantının süresi doldu. Lütfen yenisini isteyin.",
  "error.permissionDenied": "Bu işlem için yetkiniz yok.",
  "error.unavailable": "Hizmet geçici olarak kullanılamıyor. Lütfen kısa süre sonra tekrar deneyin.",
  "error.notFound": "Aradığınız şey bulunamadı. Lütfen kontrol edip tekrar deneyin.",
  "error.alreadyExists": "Bu zaten mevcut.",
  "error.resourceExhausted": "Çok fazla istek alındı. Lütfen biraz bekleyip tekrar deneyin.",
  "error.cancelled": "İstek iptal edildi. Lütfen tekrar deneyin.",
  "error.deadlineExceeded": "İstek çok uzun sürdü. Lütfen tekrar deneyin.",

  // ---- client segment badges
  "segment.new": "Yeni",
  "segment.loyal": "Sadık",
  "segment.lapsed": "Uzaklaşan",
  "segment.highSpender": "Yüksek harcamalı",
  "segment.birthdaySoon": "Doğum günü yakın",
};

export const validationMessages: Messages<typeof en> = { en, tr };
