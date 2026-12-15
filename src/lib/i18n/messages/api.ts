/**
 * Every string an API route hands back to a browser.
 *
 * Routes return `{ error: "<a full sentence>" }` and about 45 client call sites
 * render that value RAW, so these are user-facing copy, not log lines. Each
 * handler resolves the locale with localeFromRequest() and binds this
 * dictionary with makeT() before it builds a single response.
 *
 * REGISTER. Somebody reading one of these has just had something fail, often a
 * payment. Every sentence names WHAT happened and, where there is one, the next
 * step. No contractions, no exclamation marks, no apology theatre. The English
 * is passive with a subject ("The refund could not be processed.") rather than
 * the subjectless "Could not process the refund.", which reads as a log line -
 * and it now matches the shape the Turkish half has always used.
 *
 * Read the style rules in ../t.ts before adding a Turkish value. In particular:
 * no case suffix is ever attached to a placeholder, and stored values ("delete"
 * as the deletion confirmation word, booking statuses, plan ids) stay English
 * because they are compared as data.
 */

import type { Messages, TrOf } from "../t.ts";

const en = {
  // ---- shared across routes
  "common.unauthorised": "You do not have permission to do that.",
  "common.unknownAction": "That action is not recognised.",
  "common.nothingToUpdate": "There is nothing to update.",
  "common.requiredFields": "Please fill in the required fields.",
  "common.businessNotFound": "The business could not be found.",
  "common.noBusinessLink": "Your account is not linked to a business.",
  "common.noCheckoutUrl": "We couldn’t open the payment page. Please try again.",
  "common.unexpected": "Something went wrong. Please try again.",
  "common.infraFallback": "The service is temporarily unavailable. Please try again shortly.",

  // ---- /api/bookings
  "bookings.loadFailed": "Bookings could not be loaded.",
  "bookings.requestFailed": "Your booking could not be completed. Please try again.",
  "bookings.missing": "Something went wrong. Please reload the page and try again.",
  "bookings.invalidDetails": "The booking details are not valid.",
  "bookings.cannotCreate": "This booking cannot be created from your account.",
  "bookings.verifyEmail":
    "Please verify your email address before making your first booking.",
  "bookings.providerUnavailable": "This business is not currently taking bookings.",
  "bookings.contactMismatch": "The booking contact details do not match your account.",
  "bookings.chooseValidService": "Please choose a service offered by this business.",
  "bookings.serviceNotBookable": "This service is not currently open for booking.",
  "bookings.staffNotAssigned": "The professional you selected does not offer this service.",
  "bookings.staffNotAssignedShort": "The professional you selected does not offer this service.",
  "bookings.staffNotBookable": "This team member cannot take bookings yet. They need to accept their invitation first.",
  "bookings.tooSoon": { one: "This service must be booked at least 1 hour in advance.", other: "This service must be booked at least {count} hours in advance." },
  "bookings.timeInPast": "The appointment time must be in the future.",
  // Was "reached its {limit} bookings" - a missing "limit of".
  "bookings.planLimitReached":
    "This business has reached its limit of {limit} bookings for this month. Please contact them directly to arrange your appointment.",
  "bookings.staffAway": "That professional is away on this date. Please choose another day.",
  "bookings.outsideHours":
    "That time is outside this professional’s working hours. Please choose an available slot.",
  "bookings.promotionInvalid": "This discount code is not valid.",
  "bookings.promotionUnavailable": "This discount code is no longer available.",
  "bookings.promotionCustomerLimit": "You have already used this code the most times allowed.",
  "bookings.promotionService": "This code does not work for this service.",
  "bookings.promotionStaff": "This code does not work with this team member.",
  "bookings.promotionMinimum": "This booking is below the minimum spend for this code.",
  "bookings.promotionCheckFailed": "We couldn't check this code. You can still book, and the code is checked when you confirm.",
  "bookings.ownBusiness": "You cannot book your own business as a customer. Add the booking from your calendar instead.",
  "bookings.finishSetupFirst": "Please finish setting up your account first. Then you can book.",
  "bookings.invalidReschedule": "The reschedule details are not valid.",
  "bookings.notFound": "The booking could not be found.",
  "bookings.changed": "This booking has changed. Refresh and try again.",
  // Round 5 (G4): paid with the business's own Stripe keys, which are gone.
  "bookings.cancelledRefundByBusiness": "Your booking is cancelled. The business will refund you; contact them if you don't hear back.",
  "bookings.cancelledRefundYours": "The booking is cancelled. It was paid with Stripe keys that are no longer connected, so we could not refund it: please refund the customer from your Stripe Dashboard. We have emailed you the details.",
  // A booking that was cancelled meanwhile (r56 R7): said plainly.
  "bookings.cancelledNoMove": "This booking is cancelled, so it can't be moved.",
  "bookings.cancelledNoConfirm": "This booking is cancelled, so it can't be confirmed.",
  "bookings.cancelledNoChange": "This booking is cancelled, so it can't be changed.",
  "bookings.alreadyCancelled": "This booking is already cancelled.",
  "bookings.notAuthorisedReschedule": "You are not authorised to reschedule this booking.",
  // Built by string concatenation before this, which rendered "1 day' notice".
  "bookings.noticeReschedule": {
    one: "This business asks for at least 1 day’s notice to change an appointment. Please contact them directly.",
    other:
      "This business asks for at least {count} days’ notice to change an appointment. Please contact them directly.",
  },
  "bookings.noticeCancel": {
    one: "This business asks for at least 1 day’s notice to cancel. Please contact them directly to change this appointment.",
    other:
      "This business asks for at least {count} days’ notice to cancel. Please contact them directly to change this appointment.",
  },
  // 1 and 2 days are said in hours, like the policy line (r56 R4).
  "bookings.noticeRescheduleHours": {
    one: "This business asks for at least {count} hour’s notice to change an appointment. Please contact them directly.",
    other: "This business asks for at least {count} hours’ notice to change an appointment. Please contact them directly.",
  },
  "bookings.noticeCancelHours": {
    one: "This business asks for at least {count} hour’s notice to cancel. Please contact them directly to change this appointment.",
    other: "This business asks for at least {count} hours’ notice to cancel. Please contact them directly to change this appointment.",
  },
  "bookings.invalidStatus": "That booking status is not valid.",
  "bookings.outcomeTooEarly": "This appointment has not started yet. You can mark it completed or a no-show from its start time.",
  "bookings.customerCancelOnly": "Customers may only cancel their own bookings.",
  "bookings.chooseActiveService": "Please choose a service that is published in your catalogue.",
  "bookings.unknownAction": "That booking action is not recognised.",

  // ---- /api/payments/booking-intent
  "payment.verifyEmail": "Please verify your email address before booking.",
  "payment.noOnlinePayments":
    "This business cannot take online payments yet. Please book your appointment and pay in person.",
  "payment.noDepositRequired": "This service does not require a deposit — please book and pay in person.",
  "payment.currencyUnsupported": "Online payment is not available for this service’s currency. Please pay in person.",
  "payment.depositRequired": "This service needs a deposit paid online. Please continue to the payment step to secure your slot.",
  "payment.cardRequired": "This business takes payment by card when you book. Please continue to the payment step to secure your slot.",
  "payment.holdInProgress": "Your payment is still being processed, so this booking cannot be cancelled yet. Please check again in a few minutes.",
  "payment.startFailed": "Payment for this booking could not be started. Please try again.",

  // ---- /api/payments/refund
  "refund.missingPaymentId": "Something went wrong. Please reload the page and try again.",
  "refund.invalidAmount": "Enter a refund amount above zero.",
  "refund.paymentNotFound": "The payment could not be found.",
  "refund.notAuthorised": "You are not authorised to refund this payment.",
  "refund.notSettled":
    "Only a settled payment can be refunded. A Klarna payment that is still processing cannot be refunded yet.",
  "refund.noCharge": "This payment can’t be refunded here because it was not taken online.",
  "refund.alreadyRefunded": "This payment has already been refunded in full.",
  "refund.maxAmount": "You can refund at most {amount} on this payment.",
  "refund.failed": "The refund could not be processed. Please try again.",

  // ---- /api/staff/time-off
  "timeOff.chooseDates": "Please choose a start date and an end date.",
  "timeOff.endBeforeStart": "The end date cannot be before the start date.",
  "timeOff.tooFarAhead": "That start date is too far in the future.",
  "timeOff.notOnTeam": "That team member is not on your account.",
  "timeOff.overlap": "Those dates overlap time off that is already booked.",
  "timeOff.bookingsInside": "There are appointments already booked in those dates. Check them and confirm to add the time off.",
  // Was the sentence fragment "Which time off?".
  "timeOff.chooseEntry": "Please choose which time off to remove.",
  "timeOff.notFound": "That time off could not be found.",
  "timeOff.loadFailed": "Time off could not be loaded.",
  "staff.hoursLoadFailed": "The opening hours could not be loaded.",
  "timeOff.saveFailed": "The time off could not be saved.",
  "timeOff.cancelFailed": "The time off could not be cancelled.",

  // ---- /api/account/onboarding
  "onboarding.invalidStep": "That sign-up step is not valid.",
  "onboarding.verifyEmail":
    "Please verify your email address first. Then we can save your sign-up details.",
  // Was "You must be 16 and above".
  "onboarding.minAge16": "You must be 16 or over to use this platform.",
  "onboarding.ageRequired": "Age verification is required.",
  "onboarding.policyRequired": "Confirm your insurance and add a cancellation policy before finishing.",
  "onboarding.confirmBirthday": "Please confirm that this is your real date of birth.",
  "onboarding.businessDetailsRequired":
    "Please add a business name, how you provide services and at least one service category.",
  "onboarding.ownerMinAge18": "Business owners must be at least 18 years old.",
  "onboarding.saveFailed": "Your details could not be saved.",
  "onboarding.fixFields": "Some details need checking. Look for the messages next to the fields.",
  "profile.invalidPhone": "That phone number does not look right. Check it, or start with your country code, for example +44 7911 123456.",
  "profile.invalidWebsite": "That does not look like a website address. Example: www.yoursalon.co.uk",
  "profile.invalidEmail": "That does not look like an email address. Example: name@example.com",
  "onboarding.countryLocked": "Your business country is already set. Need to change it? Contact us.",
  "onboarding.outdated": "This page has been updated. Please reload it and try again.",
  "goLive.notReady": "A few things are still needed before your page can go live.",
  "goLive.failed": "Your page could not go live. Please try again.",
  "goLive.blocked": "Your page cannot go live at the moment. Please contact us.",
  "setup.saveFailed": "That could not be saved. Please try again.",
  "setup.loadFailed": "Your checklist could not be loaded.",

  // ---- /api/account/*
  "account.detailsRequired": "Please complete your details, accept the Terms and confirm you have read the Privacy Policy.",
  "account.typeConflict": "This account is already set up as a different account type.",
  "account.verifyEmailFirst":
    "Account details can only be saved once your email address is verified.",
  "account.setupFailed": "Your account could not be set up.",
  "account.businessProfileSaveFailed": "Your business profile could not be saved.",
  "account.googlePlaceInvalid": "Something went wrong. Please reload the page and try again.",
  "account.settingsSaveFailed": "Your settings could not be saved.",
  // "delete" is compared byte-for-byte, so the word itself is never translated.
  "account.confirmDelete": "Please type “delete” to confirm that you want to delete your account.",
  "account.deleteFailed": "Your account could not be deleted.",
  // r57: a business's Stripe subscriptions could not be cancelled, so nothing was deleted.
  "account.billingStopFailed": "We couldn’t stop all of your subscriptions, so your account has not been deleted. Please try again or contact us.",
  "account.ownKeysRefundFailed": "We couldn’t refund all of your customers’ card payments through your Stripe account, so your account has not been deleted. Customers we did refund have had their booking or order cancelled and have been told. Check that your Stripe keys are still connected in Payments and try again, or contact us.",
  "account.customerRefundFailed": "We couldn’t refund all of your customers’ card payments, so your account has not been deleted. Customers we did refund have had their booking or order cancelled and have been told. Please try again, or contact us.",
  "account.refundsOwed": "Your account has not been deleted: {count} customer(s) paid you online and are owed a refund that we cannot make, because your own Stripe keys are no longer connected. Refund them from your Stripe Dashboard (cancel their bookings, then use “Mark as refunded” in Payments), or enter your Stripe keys again in Payments so we can refund them. Then delete your account.",
  "account.refundsOwedRecorded": "Your account has not been deleted: {count} customer(s) are still owed a refund that you need to make yourself. It was recorded when their booking was cancelled while your Stripe keys were not connected, so entering your Stripe keys again does not refund it. Refund them from your Stripe Dashboard, then use “Mark as refunded” in Payments. Then delete your account.",
  "account.refundsOwedMixed": "Your account has not been deleted: {count} customer(s) are owed a refund that we cannot make. For bookings and orders paid with your own Stripe keys, which are no longer connected, enter your keys again in Payments so we can refund them, or refund them from your Stripe Dashboard (cancel their bookings, then use “Mark as refunded”). Refunds already recorded for you to make are not refunded by entering your keys: refund them from your Stripe Dashboard, then use “Mark as refunded” in Payments. Then delete your account.",
  "account.deleteTooManyAttempts": "You have tried to delete your account many times in the last hour. Please wait a while (up to an hour) and try again.",
  "account.settleFailed": "Something went wrong while cancelling your customers’ bookings and orders, so your account has not been deleted. Customers we already refunded have had their booking or order cancelled and have been told. Please try again, or contact us.",
  "account.ownKeysWipeFailed": "All your customers have been refunded and told, but we couldn’t disconnect your Stripe keys, so your account has not been deleted. Please try again, or contact us.",
  "account.paymentsInProgress": "Your account has not been deleted: {count} booking payment(s) are still being processed by the customer’s bank, so they cannot be refunded yet. Please wait until they have gone through (usually a few minutes, at most a few days) and try again.",
  "account.paymentsInProgressCustomer": "Your account has not been deleted: the payment for {count} of your upcoming booking(s) is still being processed by your bank, so it cannot be cancelled or refunded yet. Please wait until it has gone through (usually a few minutes) and try again.",
  "account.customerDeleteRefundFailed": "We couldn’t refund the online payment for one of your upcoming bookings, so your account has not been deleted. Any booking we did refund has been cancelled and the business told. Please try again in a few minutes, or contact us.",
  "account.customerDeleteSettleFailed": "We couldn’t cancel all of your upcoming bookings, so your account has not been deleted. Please try again in a few minutes, or contact us.",
  "common.tooManyRequests": "Too many requests. Please wait a moment and try again.",
  "account.unsupportedLanguage": "That language is not supported.",
  "account.localeSaveFailed": "Your language preference could not be saved.",
  "customerCard.notFound": "This customer profile is not available.",
  "customerCard.businessOnly": "Only a business account can view customer profiles.",
  "customerCard.loadFailed": "The customer profile could not be loaded. Please try again.",
  "salonCard.customerOnly": "Only customer accounts have a profile for salons.",
  "salonCard.notesTooLong": "Your notes can be up to {max} characters.",
  "salonCard.notesInvalid": "Your notes could not be read. Please type them again.",
  "salonCard.saveFailed": "Your notes could not be saved. Please try again.",
  "marketing.updateFailed": "Your marketing preferences could not be saved. Please try again.",
  "account.billingLoadFailed": "Your billing summary could not be loaded.",
  "account.seatsUpdateFailed": "Your team members could not be updated.",
  "account.invalidMobile": "Please enter a valid mobile number.",
  // One phone number per business account. Says nothing about the other account.
  "account.phoneTaken": "This phone number is already linked to another account.",
  "account.socialInvalid": "One of your social links is not a valid profile for its platform. Enter a handle such as @yoursalon or the full link to your profile.",
  "account.otherCategoryRequired": "Tell us what your business does, in 2 to 60 characters.",
  "account.noValidFields": "There are no valid fields to update.",
  "account.profileSaveFailed": "Your profile could not be saved.",
  "account.setBusinessName": "Please set your business name first.",
  "account.linkTaken": "That link has just been taken. Please choose another.",
  "account.linkUpdateFailed": "Your link could not be updated.",
  "account.syncVerificationFailed": "Your verification status could not be synced.",

  // ---- /api/auth/*, /api/auth-email
  "auth.emailOrPhoneRequired": "Please provide an email address or a phone number.",
  "auth.emailRegistered": "This email address already has an account. Please sign in instead.",
  "auth.invalidPhoneFormat": "That phone number format is not valid.",
  "auth.phoneRegistered": "This mobile number is already registered to another account.",
  // Was "deprecated ... managed exclusively by Clerk" - Clerk was removed long ago.
  "auth.phoneRetired":
    "Phone verification is no longer supported. Please sign in with your email address.",
  "auth.noEmailToVerify": "Your account has no email address to verify.",
  "auth.invalidEmail": "Please enter a valid email address.",
  "auth.noCurrentEmail": "There is no email address on file for your account.",
  "auth.emailSendFailed": "The email could not be sent.",

  // The /auth/confirm interstitial. A confirmation link must never redeem its
  // token on a bare GET - mail scanners follow links automatically and would
  // spend it before the recipient arrives - so the link lands on a page with a
  // button and only that button verifies.
  "confirm.title": "Confirm your email address",
  "confirm.body": "Select the button below to finish confirming your account.",
  "confirm.cta": "Confirm my email",
  "confirm.malformed": "This confirmation link is not valid. Please request a new code.",
  "confirm.expired": "This confirmation link has expired or has already been used. Please request a new code.",

  // ---- /api/availability
  "availability.invalidRequest": "That availability request is not valid.",
  "availability.serviceUnavailable": "This service is not currently available.",
  "availability.dateRange": "Please choose a date within the next 31 days.",
  "availability.staffNotAssigned": "This professional is not assigned to this service.",
  "availability.temporarilyUnavailable":
    "Availability could not be loaded. Please try again shortly.",

  // ---- /api/billing/*
  "billing.connectPayoutAccount": "Please connect a payout account before requesting a payout.",
  "billing.payoutAccountNotReady": "Your payout account is not ready yet.",
  "billing.payoutsInOwnStripe": "Your payouts are managed in your own Stripe Dashboard.",
  "paymentMethods.loadFailed": "We couldn’t load your payment settings. Please try again.",
  "paymentMethods.saveFailed": "We couldn’t save how your customers pay. Please try again.",
  "paymentMethods.invalid": "Choose how your customers will pay.",
  "paymentMethods.cardUnavailable": "Card payments are not available in your country, because Stripe accounts are not offered to businesses there. Your customers pay at your salon.",
  "billing.instantPayoutMinimum":
    "You need at least {minimum} available for a same-day payout. You currently have {available}.",
  "billing.instantPayoutFailed": "The same-day payout could not be requested.",
  "billing.portalFailed": "The billing portal could not be opened. Please try again.",
  "billing.invalidCreditPack": "Please choose a valid credit pack.",
  "billing.creditPurchaseFailed": "The credit purchase could not be started.",

  // ---- /api/boost/*
  "boost.missingSessionId": "Something went wrong. Please reload the page and try again.",
  "boost.notPromotionPurchase": "We couldn’t match this payment to a promotion. If you were charged, please contact support.",
  "boost.paymentOtherAccount": "This payment belongs to another account.",
  "boost.paymentNotCompleted": "This payment has not been completed. Please try again.",
  "boost.confirmFailed": "This featured offer could not be confirmed. Please try again.",
  "boost.missingOfferId": "Something went wrong. Please reload the page and try again.",
  "boost.offerGone": "This offer no longer exists.",
  "boost.ownOffersOnly": "You can boost only your own offers.",
  // Publishing is free (it comes with the plan), so this asks for the click,
  // not for money - the old copy told businesses to pay an abolished fee.
  "boost.publishFirst": "Please publish this offer before featuring it.",
  "boost.offerExpired": "This offer has already expired.",
  "boost.startFailed": "The featured offer checkout could not be started. Please try again.",
  "boost.placementLoadFailed": "Your promotion status could not be loaded.",
  "boost.choosePlacement": "Please choose the homepage or a category.",
  "boost.chooseCategory": "Please choose the category to appear at the top of.",
  "boost.publishListingFirst": "Please publish your listing before buying a featured spot.",
  "boost.categoryNotOffered": "You can promote only a category you offer services in.",
  "boost.placementPurchaseFailed": "The purchase could not be started. Please try again.",
  "boost.chooseDuration": "Choose weekly or monthly.",
  "boost.slotsSoldOut": "Every slot is taken right now. They free up as current placements end.",
  "boost.categoryAlreadyLive": "You already hold a slot in another category. You can extend it, or buy this one after it ends.",
  "boost.chooseSearchPlan": "Please choose a weekly or a monthly plan.",
  "boost.searchAlreadyActive": "Priority search is already active on this account.",
  "boost.searchCheckoutFailed": "Checkout could not be started. Please try again.",
  "boost.noActiveSubscription": "There is no active priority search subscription on this account.",
  "boost.cancelFailed": "This could not be cancelled. Please try again.",

  // ---- /api/business/offers, /api/offers
  "offers.loadFailed": "Offers could not be loaded.",
  "offers.saveFailed": "The offer could not be saved.",
  "offers.updateFailed": "The offer could not be updated.",
  "offers.deleteFailed": "The offer could not be deleted.",
  "offers.publicUnavailable": "Offers are temporarily unavailable. Please try again shortly.",
  // Plan gates. Offers are included in the paid plans, so these refuse the
  // action rather than asking for a payment - there is nothing to buy.
  // Plan names are the {smallPlan}/{bigPlan} tokens (PLAN_NAMES in plans.ts),
  // filled in by the translation runtime in the reader's language.
  "offers.notOnThisPlan":
    "Special offers are not part of your current plan. Upgrade to {smallPlan} to run up to {smallOffers} offers a month, or to {bigPlan} for unlimited offers.",
  // Not a one/other pair: the number here is the plan's ALLOWANCE ({limit}),
  // never a running count, and pick() only pluralises on {count}.
  "offers.monthlyQuotaReached":
    "You have used all {limit} of your offers for this month. Your allowance resets on the 1st of next month, or upgrade to {bigPlan} for unlimited offers.",
  "offers.alreadyAtMax": "This offer already runs for the full {days} days. You can renew it closer to its end.",
  // Turkey (flat membership): the same refusals with no plan named - a Turkey
  // business cannot buy Silver or Gold, so it is never told to upgrade.

  // ---- /api/businesses
  "businesses.temporarilyUnavailable":
    "Businesses are temporarily unavailable. Please try again shortly.",

  // ---- /api/campaigns
  "campaigns.subjectRequired": "Please give the campaign a subject line.",
  "campaigns.messageTooShort":
    "Please write the message you want to send (at least a couple of sentences).",
  "campaigns.alreadyInProgress":
    "You already have a campaign in progress. Please wait for it to be sent or reviewed before starting another.",
  "campaigns.smsNoAudience":
    "No customers can get this text yet. SMS campaigns only go to your own customers who agreed to SMS marketing and have a phone number saved.",
  "campaigns.smsNotEnoughCredits":
    "Not enough SMS credits: this campaign needs {needed} and you have {balance}. Top up in Billing first.",
  "campaigns.loadFailed": "Campaigns could not be loaded.",
  "campaigns.createFailed": "The campaign could not be created.",

  // ---- /api/checkout/*
  "checkout.dealGone": "This offer is no longer available.",
  "checkout.dealExpired": "This offer has expired.",
  "checkout.dealSoldOut": "This offer is sold out.",
  "checkout.dealSoldOutRefunded": "This offer sold out while you were paying. Your payment has been refunded in full.",
  "checkout.payAtVenue":
    "This business takes payment in person. Book or visit to use this offer.",
  "checkout.shopNotAcceptingPayments":
    "This shop cannot take online payments right now. Please contact the business directly.",
  "checkout.startFailed": "Checkout could not be started. Please try again.",
  "checkout.sessionNotYours": "This checkout session does not belong to your account.",
  "checkout.paymentIncomplete": "This payment has not completed yet.",
  "checkout.confirmFailed": "The payment could not be confirmed.",
  "checkout.confirmUnavailable": "We can't confirm this payment here any more, because the business changed how it takes payments. If you were charged, please contact the business - they can see your payment and refund or complete your order.",
  "checkout.quoteFailed": "The checkout total could not be calculated.",
  "checkout.idempotencyKeyRequired": "Something went wrong with this checkout. Please reload the page and try again.",
  "checkout.sessionStartFailed": "Checkout could not be started.",

  // ---- /api/gift-cards
  "giftCards.notFound": "The gift card could not be found.",
  "giftCards.loadFailed": "Gift cards could not be loaded.",
  "giftCards.updateFailed": "The gift card could not be updated.",
  "checkout.orderReleasedRefunded": "This order was cancelled while you were paying. Your payment has been refunded in full.",
  "giftCards.amountInvalid": "Enter an amount between {min} and {max}.",
  "giftCards.clientNotFound": "That client is not in your client list.",
  "giftCards.issueFailed": "The gift card could not be created. Please try again.",
  "giftCards.paidBalanceConfirm": "A customer paid for this card and {amount} is left on it. Refund or settle that amount first, then confirm.",
  "giftCards.cannotReactivate": "This card is used up or has expired, so it cannot be turned back on.",
  "giftCards.redeem.notAllowed": "Only the business owner or its team can do this.",
  "giftCards.redeem.notFound": "No gift card with that code for your business.",
  "giftCards.redeem.expired": "This gift card has expired.",
  "giftCards.redeem.inactive": "This gift card is suspended or used up.",
  "giftCards.redeem.refresh": "Refresh this page before redeeming the card.",
  "giftCards.redeem.insufficient": "There’s only {balance} available to spend right now.",
  "giftCards.redeem.amountInvalid": "Enter the amount to take off the card.",
  "giftCards.redeem.failed": "That code could not be used. Please try again.",

  // ---- /api/invite-staff, /api/staff-invites, /api/account/accept-staff-invite
  "invite.notFound": "The invitation could not be found.",
  "invite.onlyPendingResend": "Only pending invitations can be resent.",
  "invite.detailsRequired":
    "Please enter the team member’s name, a valid email address and their role.",
  "invite.seatLimitReached":
    "Your plan includes {limit} team members and you have {used}. Upgrade to add more.",
  "invite.sendFailed": "The invitation could not be sent.",
  "invite.invalid": "This invitation is not valid.",
  "invite.loadFailed": "This invitation could not be loaded.",
  "invite.expired": "This invitation has expired.",
  "invite.expiredOrUsed": "This invitation has expired or has already been used.",
  "invite.otherEmail": "This invitation belongs to another email address.",
  "invite.accountTypeConflict": "This account is already set up as another account type.",
  "invite.businessInvalid": "The inviting business is not valid.",
  "invite.acceptFailed": "The invitation could not be accepted.",

  // ---- /api/loyalty, /api/recommendations, /api/partner-offers
  "loyalty.loadFailed": "Your loyalty details could not be loaded.",
  "recommendations.loadFailed": "Recommendations could not be loaded.",
  "partnerOffers.loadFailed": "Partner offers could not be loaded.",
  "partnerOffers.clickFailed": "Something went wrong. Please try again.",

  // ---- /api/orders
  "orders.notAuthorisedView": "You are not authorised to view orders.",
  "orders.loadFailed": "Orders could not be loaded.",
  "orders.ownerOnly": "Only the business owner can update orders.",
  "orders.invalidStatus": "That order status is not valid.",
  "orders.notFound": "The order could not be found.",
  "orders.cardReview": "Automatic refund unavailable. Check each gift card for payments, pending orders or a previous refund. Contact support before refunding this order.",
  "giftCards.locked": "This card has a pending order, a refund or a recent change. Refresh the balance before trying again.",
  "orders.alreadyCancelled": "This order has already been cancelled.",
  "orders.justPaid": "The customer has just paid for this order. Refresh the page, then cancel it again to refund them.",
  "orders.stockReturned": "The reserved stock has been returned to your inventory.",
  "orders.stockReturnedPaid":
    "The stock has been returned and the customer has been refunded in full.",
  "orders.updateFailed": "The order could not be updated.",

  // ---- /api/products
  "products.businessRequired": "Something went wrong. Please reload the page and try again.",
  "products.paidPlanRequired": "The online shop is available on the paid plans.",
  "products.invalid": "Check the price, sale price and stock. Stock must be a whole number covering all reserved units.",
  "products.conflict": "This product changed. Refresh the page before editing it again.",
  "products.duplicate": "This product code is already in use. Choose another code.",
  "products.fieldsRequired": "A name, a SKU and a price above zero are required.",
  "products.notFound": "The product could not be found.",
  "products.loadFailed": "Products could not be loaded.",
  "products.createFailed": "The product could not be created.",
  "products.updateFailed": "The product could not be updated.",
  "products.deactivateFailed": "The product could not be deactivated.",

  // ---- /api/promotions
  "promotions.invalidCodeOrValue": "Please enter a valid discount code and amount.",
  "promotions.pastExpiry": "The end date has already passed. Choose a later date, or leave it empty for no end date.",
  "promotions.codeExists": "This discount code already exists.",
  "promotions.idRequired": "Something went wrong. Please reload the page and try again.",
  "promotions.notFound": "The discount code could not be found.",
  "promotions.loadFailed": "Discount codes could not be loaded.",
  "promotions.createFailed": "The discount code could not be created.",
  "promotions.updateFailed": "The discount code could not be updated.",
  "promotions.deactivateFailed": "The discount code could not be deactivated.",

  // ---- /api/reviews
  "reviews.invalidRequest": "That request is not valid.",
  "reviews.invalidDetails": "The review details are not valid.",
  "reviews.ratingWhole": "Choose a rating of 1, 2, 3, 4 or 5 stars.",
  "reviews.afterAppointment":
    "You can review this business once you have completed an appointment.",
  "reviews.submitFailed": "Your review could not be submitted. Please try again.",
  // ---- /api/business/reviews (r57: the owner's replies)
  "reviews.replyOwnerOnly": "Only the business owner can reply to reviews.",
  "reviews.replyNotFound": "This review is not available.",
  "reviews.replyEmpty": "Please write your reply first.",
  "reviews.replyTooLong": "Your reply can be up to 1000 characters.",
  "reviews.replyUnsafe": "Replies cannot contain web code such as <script> tags. Please remove it and try again.",
  "reviews.replyUnavailable": "Replies to reviews are not available yet. Please try again later.",
  "reviews.replySaveFailed": "Your reply could not be saved. Please try again.",
  "reviews.replyDeleteFailed": "Your reply could not be deleted. Please try again.",

  // ---- /api/send-reminder
  "reminder.customerEmailRequired": "A customer email address is required.",
  "reminder.notYourCustomer": "You can only send reminders to your own customers.",
  "reminder.sendFailed": "The reminder could not be sent.",
  "reminder.emailFailed": "The reminder email could not be sent. Please try again later.",
  "reminder.emailUnavailable": "Reminders cannot be emailed right now. Please try again later or contact the customer directly.",
  "reminder.contactNotAllowed": "Reminders to clients you added yourself can be sent only once your business is published and verified, and there is a daily limit.",

  // ---- /api/services
  "services.fieldsRequired": "A category, a name and a delivery mode are required.",
  "services.idRequired": "Something went wrong. Please reload the page and try again.",
  "services.notFound": "The service could not be found.",
  "services.ownOnly":
    "You can edit only your own services here. Please ask the business owner to change shared ones.",
  "services.loadFailed": "Services could not be loaded.",
  "services.createFailed": "The service could not be created.",
  "services.updateFailed": "The service could not be updated.",

  // ---- /api/shipping-settings
  "shipping.enableOne": "Please enable collection or shipping.",
  "shipping.loadFailed": "Your shipping settings could not be loaded.",
  "shipping.saveFailed": "Your shipping settings could not be saved.",

  // ---- /api/staff/*
  "staff.missingStaffId": "Something went wrong. Please reload the page and try again.",
  "staff.missingIds": "Something went wrong. Please reload the page and try again.",
  "staff.loadFailed": "Your team could not be loaded.",
  "staff.saveFailed": "This team member could not be saved.",
  "services.invalidPrice": "Enter a price of 0 or more, with at most two decimal places.",
  "services.zeroPrice": "Enter a price above 0, or tick “This service is free”.",
  "services.invalidDuration": "Enter a length between {min} and {max} minutes.",
  "hours.invalid": "On at least one day the closing time is not after the opening time. Overnight hours are not supported: close by 23:59 and open again the next day.",
  "staff.removeFailed": "This team member could not be removed.",

  // ---- /api/stripe/*
  "stripe.statusLoadFailed": "Your Stripe account status could not be loaded.",
  "stripe.statusCheckFailed": "Your Stripe account status could not be checked.",
  "stripe.noAccountConnected": "No Stripe account is connected.",
  "stripe.onboardingFailed": "Stripe setup could not be started. Please try again.",
  "stripe.connectUnavailable": "Bank payouts cannot be set up at the moment. Nothing has been changed on your account. Please try again later, or contact us if this keeps happening.",
  "stripe.setupIntentFailed": "The card setup could not be started.",
  "stripe.paymentMethodIdRequired": "Something went wrong. Please reload the page and try again.",
  "stripe.cardNotOnAccount": "That card is not on your account.",
  "stripe.detachFailed": "The payment method could not be removed.",
  "stripe.listFailed": "Your saved cards could not be loaded.",
  "stripe.ownerOnly": "Only the business owner can see payouts.",
  "stripe.finishOnboardingFirst": "Finish setting up payouts with Stripe first, then you can view them there.",
  "stripe.dashboardLinkFailed": "Your Stripe payouts page could not be opened.",
  "stripe.paymentsListFailed": "Your online payments could not be loaded.",
  "payouts.markRefundedInvalid": "This payment could not be found.",
  "payouts.markRefundedFailed": "We couldn’t save that. Please try again.",

  // ---- /api/waitlist
  "waitlist.invalidDetails": "The waitlist details are not valid.",
  "waitlist.providerUnavailable": "This business is not currently available.",
  "waitlist.missingEntry": "Something went wrong. Please reload the page and try again.",
  "waitlist.entryNotFound": "That waitlist entry could not be found.",
  "waitlist.updateFailed": "The waitlist could not be updated.",

  // ---- transactional-email trigger routes
  // Each of these was missing its full stop.
  "emailRoute.missingFields": "Something went wrong. Please reload the page and try again.",
  "emailRoute.accountMismatch": "That email address does not match the signed-in account.",
  "emailRoute.sendFailed": "The email could not be sent.",

  // ---- /api/email/unsubscribe (a rendered HTML page, not JSON)
  "unsubscribe.linkTitle": "Link not recognised",
  "unsubscribe.linkIncomplete":
    "This unsubscribe link is incomplete. Please use the link at the bottom of the email.",
  "unsubscribe.linkAltered":
    "This unsubscribe link is invalid or has been altered. Please use the link at the bottom of the email.",
  "unsubscribe.doneTitle": "You have been unsubscribed",
  "unsubscribe.doneBodyShort":
    "You will no longer receive offer emails from Turkan Abla businesses.",
  "unsubscribe.doneBody":
    "You will no longer receive offer emails from Turkan Abla businesses. Booking confirmations and receipts still arrive as normal.",
  "unsubscribe.errorTitle": "Something went wrong",
  "unsubscribe.errorBody":
    "We could not process this request right now. Please try the link again shortly.",
  "unsubscribe.back": "Back to Turkan Abla",
  "unsubscribe.confirmTitle": "Unsubscribe from marketing emails?",
  "unsubscribe.confirmBody":
    "Press the button below to stop receiving offer emails from Turkan Abla businesses. Booking confirmations and receipts still arrive as normal.",
  "unsubscribe.confirmButton": "Unsubscribe",
  "bookings.serviceLocked": "The customer booked this service themselves, so it cannot be changed. Cancel the booking and create a new one instead.",
  "bookings.tooManyFutureBookings": "You already have {max} upcoming bookings with this business. Please attend or cancel one before booking another.",
  "refund.requestIdRequired": "The refund request is missing its reference. Please reload the page and try again.",
  "billing.planInvalid": "Choose the {smallPlan} or {bigPlan} plan, paid monthly or annually.",
  "billing.cancelMembershipFirst": "Your business still has a live Turkey membership from before the new plans, so you are already on {bigPlan}. To change plan, cancel the membership under “Manage payment method and invoices” first, or contact support@turkanabla.com and we will move it for you.",
  "billing.planAdminAssigned": "Your plan was set up by our team. Please contact support to change it.",
  "billing.planCheckoutFailed": "The plan could not be started. Please try again shortly.",
  "billing.paymentsUnavailable": "Card checkout is not available at the moment, so nothing has been charged. Please try again later, or contact us if this keeps happening.",
  "account.imageInvalid": "Please upload the image as a PNG, JPEG or WebP file. Links to images on other websites are not accepted.",
  "account.imageTooLarge": "That image is too large. Please upload it again from this page, so it can be resized first.",
  "account.export.failed": "We could not export your data. Please try again later.",
  "upload.type": "Upload a JPEG image.",
  "upload.empty": "The image file is empty. Choose another file.",
  "upload.size": "Images must be smaller than {mb} MB.",
  "upload.failed": "Could not upload that image.",
  "partnerLeads.invalid": "Please fill in every field correctly.",
  "account.invalidPostcode": "That does not look like a postcode. Check it and try again, or leave it blank.",
  "reviews.loadFailed": "Reviews could not be loaded. Please try again shortly.",
  "account.countryNotSupported": "We did not recognise that country. Please choose your country from the list.",
  "stripe.countryNoPayouts": "Stripe does not yet offer accounts to businesses in your country, so customers pay you at your business. Questions? Email support@turkanabla.com.",
} as const;

const tr: TrOf<typeof en> = {
  // ---- tüm rotalarda ortak
  "common.unauthorised": "Bu işlem için yetkiniz yok.",
  "common.unknownAction": "Bu işlem tanınmıyor.",
  "common.nothingToUpdate": "Güncellenecek bir bilgi yok.",
  "common.requiredFields": "Lütfen zorunlu alanları doldurun.",
  "common.businessNotFound": "İşletme bulunamadı.",
  "common.noBusinessLink": "Hesabınız bir işletmeye bağlı değil.",
  "common.noCheckoutUrl": "Ödeme sayfası açılamadı. Lütfen tekrar deneyin.",
  "common.unexpected": "Bir sorun oluştu. Lütfen tekrar deneyin.",
  "common.infraFallback":
    "Hizmet geçici olarak kullanılamıyor. Lütfen kısa süre sonra tekrar deneyin.",

  // ---- /api/bookings
  "bookings.loadFailed": "Randevular yüklenemedi.",
  "bookings.requestFailed": "Randevunuz tamamlanamadı. Lütfen tekrar deneyin.",
  "bookings.missing": "Bir sorun oluştu. Lütfen sayfayı yenileyip tekrar deneyin.",
  "bookings.invalidDetails": "Randevu bilgileri geçerli değil.",
  "bookings.cannotCreate": "Bu randevu hesabınız üzerinden oluşturulamaz.",
  "bookings.verifyEmail": "İlk randevunuzu almadan önce lütfen e-posta adresinizi doğrulayın.",
  "bookings.providerUnavailable": "Bu işletme şu anda randevu kabul etmiyor.",
  "bookings.contactMismatch": "Randevudaki iletişim bilgileri hesabınızla eşleşmiyor.",
  "bookings.chooseValidService": "Lütfen bu işletmenin sunduğu bir hizmet seçin.",
  "bookings.serviceNotBookable": "Bu hizmet şu anda randevuya kapalı.",
  "bookings.staffNotAssigned": "Seçtiğiniz uzman bu hizmeti vermiyor.",
  "bookings.staffNotAssignedShort": "Seçtiğiniz uzman bu hizmeti vermiyor.",
  "bookings.staffNotBookable": "Bu çalışana henüz randevu verilemez. Önce davetini kabul etmesi gerekiyor.",
  "bookings.tooSoon": { one: "Bu hizmet için en az 1 saat önceden randevu alınmalıdır.", other: "Bu hizmet için en az {count} saat önceden randevu alınmalıdır." },
  "bookings.timeInPast": "Randevu saati gelecekte olmalıdır.",
  "bookings.planLimitReached":
    "Bu işletme bu ayki {limit} randevuluk sınırına ulaştı. Randevunuz için lütfen doğrudan işletmeyle iletişime geçin.",
  "bookings.staffAway": "Bu uzman belirtilen tarihte izinli. Lütfen başka bir gün seçin.",
  "bookings.outsideHours":
    "Bu saat, uzmanın çalışma saatlerinin dışında. Lütfen müsait bir saat seçin.",
  "bookings.promotionInvalid": "Bu indirim kodu geçerli değil.",
  "bookings.promotionUnavailable": "Bu indirim kodu artık kullanılamıyor.",
  "bookings.promotionCustomerLimit": "Bu kodu izin verilen en fazla sayıda kullandınız.",
  "bookings.promotionService": "Bu kod bu hizmette geçerli değil.",
  "bookings.promotionStaff": "Bu kod bu ekip üyesiyle geçerli değil.",
  "bookings.promotionMinimum": "Bu randevu, kodun en az harcama tutarının altında.",
  "bookings.promotionCheckFailed": "Bu kodu kontrol edemedik. Yine de randevu alabilirsiniz. Kod, onayladığınızda kontrol edilir.",
  "bookings.ownBusiness": "Kendi işletmenizde müşteri olarak randevu alamazsınız. Randevuyu takviminizden ekleyin.",
  "bookings.finishSetupFirst": "Lütfen önce hesabınızın kurulumunu tamamlayın. Ardından randevu alabilirsiniz.",
  "bookings.invalidReschedule": "Erteleme bilgileri geçerli değil.",
  "bookings.notFound": "Randevu bulunamadı.",
  "bookings.changed": "Bu randevu değişti. Sayfayı yenileyip tekrar deneyin.",
  "bookings.cancelledRefundByBusiness": "Randevunuz iptal edildi. İadenizi işletme yapacak; sizden haber alamazsanız işletmeyle iletişime geçin.",
  "bookings.cancelledRefundYours": "Randevu iptal edildi. Ödeme artık bağlı olmayan Stripe anahtarlarıyla alındığı için iadeyi biz yapamadık: lütfen müşteriye iadeyi Stripe Panelinizden yapın. Ayrıntıları size e-postayla gönderdik.",
  "bookings.cancelledNoMove": "Bu randevu iptal edildi, bu yüzden ertelenemez.",
  "bookings.cancelledNoConfirm": "Bu randevu iptal edildi, bu yüzden onaylanamaz.",
  "bookings.cancelledNoChange": "Bu randevu iptal edildi, bu yüzden değiştirilemez.",
  "bookings.alreadyCancelled": "Bu randevu zaten iptal edildi.",
  "bookings.notAuthorisedReschedule": "Bu randevuyu erteleme yetkiniz yok.",
  "bookings.noticeReschedule": {
    one: "Bu işletme, randevu değişikliği için en az 1 gün önceden haber verilmesini istiyor. Lütfen doğrudan işletmeyle iletişime geçin.",
    other:
      "Bu işletme, randevu değişikliği için en az {count} gün önceden haber verilmesini istiyor. Lütfen doğrudan işletmeyle iletişime geçin.",
  },
  "bookings.noticeCancel": {
    one: "Bu işletme, iptal için en az 1 gün önceden haber verilmesini istiyor. Randevunuzu değiştirmek için lütfen doğrudan işletmeyle iletişime geçin.",
    other:
      "Bu işletme, iptal için en az {count} gün önceden haber verilmesini istiyor. Randevunuzu değiştirmek için lütfen doğrudan işletmeyle iletişime geçin.",
  },
  "bookings.noticeRescheduleHours": {
    one: "Bu işletme, randevu değişikliği için en az {count} saat önceden haber verilmesini istiyor. Lütfen doğrudan işletmeyle iletişime geçin.",
    other: "Bu işletme, randevu değişikliği için en az {count} saat önceden haber verilmesini istiyor. Lütfen doğrudan işletmeyle iletişime geçin.",
  },
  "bookings.noticeCancelHours": {
    one: "Bu işletme, iptal için en az {count} saat önceden haber verilmesini istiyor. Randevunuzu değiştirmek için lütfen doğrudan işletmeyle iletişime geçin.",
    other: "Bu işletme, iptal için en az {count} saat önceden haber verilmesini istiyor. Randevunuzu değiştirmek için lütfen doğrudan işletmeyle iletişime geçin.",
  },
  "bookings.invalidStatus": "Randevu durumu geçerli değil.",
  "bookings.outcomeTooEarly": "Bu randevu henüz başlamadı. Randevuyu başlangıç saatinden itibaren tamamlandı ya da gelmedi olarak işaretleyebilirsiniz.",
  "bookings.customerCancelOnly": "Müşteriler yalnızca kendi randevularını iptal edebilir.",
  // Glossary: a published service is "yayında", not "aktif".
  "bookings.chooseActiveService": "Lütfen hizmet listenizde yayında olan bir hizmet seçin.",
  "bookings.unknownAction": "Bu randevu işlemi tanınmıyor.",

  // ---- /api/payments/booking-intent
  "payment.verifyEmail": "Randevu almadan önce lütfen e-posta adresinizi doğrulayın.",
  "payment.noOnlinePayments":
    "Bu işletme henüz çevrimiçi ödeme alamıyor. Randevunuzu alabilir, ödemeyi yerinde yapabilirsiniz.",
  "payment.noDepositRequired": "Bu hizmet için kapora gerekmiyor — randevu alıp ödemeyi yerinde yapabilirsiniz.",
  "payment.currencyUnsupported": "Bu hizmetin para birimiyle çevrimiçi ödeme yapılamıyor. Lütfen yerinde ödeyin.",
  "payment.depositRequired": "Bu hizmet için çevrimiçi kapora ödemesi gerekiyor. Saatinizi ayırmak için lütfen ödeme adımına geçin.",
  "payment.cardRequired": "Bu işletme ödemeyi randevu alırken kartla alıyor. Saatinizi ayırmak için lütfen ödeme adımına geçin.",
  "payment.holdInProgress": "Ödemeniz hâlâ işleniyor, bu nedenle randevu henüz iptal edilemiyor. Lütfen birkaç dakika sonra tekrar kontrol edin.",
  "payment.startFailed": "Bu randevu için ödeme başlatılamadı. Lütfen tekrar deneyin.",

  // ---- /api/payments/refund
  "refund.missingPaymentId": "Bir sorun oluştu. Lütfen sayfayı yenileyip tekrar deneyin.",
  "refund.invalidAmount": "Sıfırdan büyük bir iade tutarı girin.",
  "refund.paymentNotFound": "Ödeme bulunamadı.",
  "refund.notAuthorised": "Bu ödemeyi iade etme yetkiniz yok.",
  "refund.notSettled":
    "Yalnızca tamamlanmış ödemeler iade edilebilir. İşlemi süren Klarna ödemeleri henüz iade edilemez.",
  "refund.noCharge": "Bu ödeme çevrimiçi alınmadığı için buradan iade edilemez.",
  "refund.alreadyRefunded": "Bu ödemenin tamamı daha önce iade edilmiş.",
  "refund.maxAmount": "Bu ödeme için en fazla {amount} iade edebilirsiniz.",
  "refund.failed": "İade işlemi tamamlanamadı. Lütfen tekrar deneyin.",

  // ---- /api/staff/time-off
  "timeOff.chooseDates": "Lütfen bir başlangıç ve bir bitiş tarihi seçin.",
  "timeOff.endBeforeStart": "Bitiş tarihi, başlangıç tarihinden önce olamaz.",
  "timeOff.tooFarAhead": "Bu başlangıç tarihi çok ileride.",
  "timeOff.notOnTeam": "Bu çalışan hesabınıza bağlı değil.",
  "timeOff.overlap": "Bu tarihler, daha önce kaydedilmiş bir izinle çakışıyor.",
  "timeOff.bookingsInside": "Bu tarihlerde alınmış randevular var. İzni eklemek için randevuları kontrol edip onaylayın.",
  "timeOff.chooseEntry": "Lütfen hangi izni kaldırmak istediğinizi seçin.",
  "timeOff.notFound": "İzin kaydı bulunamadı.",
  "timeOff.loadFailed": "İzinler yüklenemedi.",
  "staff.hoursLoadFailed": "Çalışma saatleri yüklenemedi.",
  "timeOff.saveFailed": "İzin kaydedilemedi.",
  "timeOff.cancelFailed": "İzin iptal edilemedi.",

  // ---- /api/account/onboarding
  "onboarding.invalidStep": "Bu kayıt adımı geçerli değil.",
  "onboarding.verifyEmail":
    "Kayıt bilgileri yalnızca e-posta adresiniz doğrulandıktan sonra kaydedilebilir.",
  "onboarding.minAge16": "Bu platformu kullanmak için 16 yaşında ya da daha büyük olmalısınız.",
  "onboarding.ageRequired": "Yaş doğrulaması gereklidir.",
  "onboarding.policyRequired": "Bitirmeden önce sigortanızı onaylayın ve bir iptal politikası ekleyin.",
  "onboarding.confirmBirthday": "Lütfen bunun gerçek doğum tarihiniz olduğunu onaylayın.",
  "onboarding.businessDetailsRequired": "Lütfen işletme adını, hizmeti nasıl verdiğinizi ve en az bir hizmet kategorisini ekleyin.",
  "onboarding.ownerMinAge18": "İşletme sahiplerinin en az 18 yaşında olması gerekir.",
  "onboarding.saveFailed": "Bilgileriniz kaydedilemedi.",
  "onboarding.fixFields": "Bazı bilgilerin kontrol edilmesi gerekiyor. Alanların yanındaki mesajlara bakın.",
  "profile.invalidPhone": "Bu telefon numarası doğru görünmüyor. Numarayı kontrol edin ya da ülke koduyla başlayın, örneğin +90 532 123 45 67.",
  "profile.invalidWebsite": "Bu bir web sitesi adresi gibi görünmüyor. Örnek: www.salonunuz.com",
  "profile.invalidEmail": "Bu bir e-posta adresi gibi görünmüyor. Örnek: ad@ornek.com",
  "onboarding.countryLocked": "İşletmenizin ülkesi zaten kayıtlı. Değiştirmeniz mi gerekiyor? Bize ulaşın.",
  "onboarding.outdated": "Bu sayfa güncellendi. Lütfen sayfayı yenileyip tekrar deneyin.",
  "goLive.notReady": "Sayfanızın yayına girmesi için birkaç adım daha gerekiyor.",
  "goLive.failed": "Sayfanız yayına alınamadı. Lütfen tekrar deneyin.",
  "goLive.blocked": "Sayfanız şu anda yayına alınamıyor. Lütfen bize ulaşın.",
  "setup.saveFailed": "Kaydedilemedi. Lütfen tekrar deneyin.",
  "setup.loadFailed": "Kontrol listeniz yüklenemedi.",

  // ---- /api/account/*
  "account.detailsRequired": "Lütfen bilgilerinizi tamamlayın, Kullanım Koşulları’nı kabul edin ve Gizlilik Politikası’nı okuduğunuzu onaylayın.",
  "account.typeConflict": "Bu hesap zaten farklı bir hesap türüyle oluşturulmuş.",
  "account.verifyEmailFirst":
    "Hesap bilgileri yalnızca e-posta adresiniz doğrulandıktan sonra kaydedilebilir.",
  "account.setupFailed": "Hesap kurulumu tamamlanamadı.",
  "account.businessProfileSaveFailed": "İşletme profiliniz kaydedilemedi.",
  "account.googlePlaceInvalid": "Bir sorun oluştu. Lütfen sayfayı yenileyip tekrar deneyin.",
  "account.settingsSaveFailed": "Ayarlarınız kaydedilemedi.",
  "account.confirmDelete": "Hesabınızı silmek için lütfen onay olarak ‘sil’ yazın.",
  "account.deleteFailed": "Hesabınız silinemedi.",
  "account.billingStopFailed": "Aboneliklerinizin hepsini durduramadık, bu yüzden hesabınız silinmedi. Lütfen tekrar deneyin ya da bizimle iletişime geçin.",
  "account.ownKeysRefundFailed": "Müşterilerinizin kartla yaptığı ödemelerin hepsini Stripe hesabınız üzerinden iade edemedik, bu yüzden hesabınız silinmedi. İade ettiğimiz müşterilerin randevusu ya da siparişi iptal edildi ve kendilerine bildirildi. Ödemeler bölümünde Stripe anahtarlarınızın hâlâ bağlı olduğunu kontrol edip tekrar deneyin ya da bizimle iletişime geçin.",
  "account.customerRefundFailed": "Müşterilerinizin kartla yaptığı ödemelerin hepsini iade edemedik, bu yüzden hesabınız silinmedi. İade ettiğimiz müşterilerin randevusu ya da siparişi iptal edildi ve kendilerine bildirildi. Lütfen tekrar deneyin ya da bizimle iletişime geçin.",
  "account.refundsOwed": "Hesabınız silinmedi: çevrimiçi ödeme yapan {count} müşteriniz iade bekliyor ve kendi Stripe anahtarlarınız artık bağlı olmadığı için bu iadeleri biz yapamıyoruz. İadeleri Stripe Panelinizden yapın (randevularını iptal edip Ödemeler bölümünde “İade edildi olarak işaretle”yi kullanın) ya da iadeleri bizim yapabilmemiz için Stripe anahtarlarınızı Ödemeler bölümünde yeniden girin. Ardından hesabınızı silin.",
  "account.refundsOwedRecorded": "Hesabınız silinmedi: {count} müşteriniz hâlâ sizin yapmanız gereken bir iadeyi bekliyor. Bu iade, Stripe anahtarlarınız bağlı değilken randevuları iptal edildiğinde kaydedildi; bu yüzden Stripe anahtarlarınızı yeniden girmeniz bu iadeyi yapmaz. İadeleri Stripe Panelinizden yapın, ardından Ödemeler bölümünde “İade edildi olarak işaretle”yi kullanın. Sonra hesabınızı silin.",
  "account.refundsOwedMixed": "Hesabınız silinmedi: {count} müşteriniz bizim yapamadığımız bir iadeyi bekliyor. Artık bağlı olmayan kendi Stripe anahtarlarınızla ödenen randevu ve siparişler için anahtarlarınızı Ödemeler bölümünde yeniden girin ki iadeyi biz yapalım, ya da iadeyi Stripe Panelinizden yapın (randevularını iptal edip “İade edildi olarak işaretle”yi kullanın). Sizin yapmanız için önceden kaydedilen iadeler ise anahtarları yeniden girmekle yapılmaz: bunları Stripe Panelinizden yapıp Ödemeler bölümünde “İade edildi olarak işaretle”yi kullanın. Sonra hesabınızı silin.",
  "account.deleteTooManyAttempts": "Son bir saat içinde hesabınızı silmeyi çok kez denediniz. Lütfen bir süre (en fazla bir saat) bekleyip tekrar deneyin.",
  "account.settleFailed": "Müşterilerinizin randevularını ve siparişlerini iptal ederken bir sorun oluştu, bu yüzden hesabınız silinmedi. İade ettiğimiz müşterilerin randevusu ya da siparişi iptal edildi ve kendilerine bildirildi. Lütfen tekrar deneyin ya da bizimle iletişime geçin.",
  "account.ownKeysWipeFailed": "Tüm müşterilerinize iade yapıldı ve bildirildi, ancak Stripe anahtarlarınızın bağlantısını kaldıramadık, bu yüzden hesabınız silinmedi. Lütfen tekrar deneyin ya da bizimle iletişime geçin.",
  "account.paymentsInProgress": "Hesabınız silinmedi: {count} randevu ödemesi müşterinin bankasında hâlâ işleniyor, bu yüzden henüz iade edilemiyor. Lütfen ödemeler tamamlanana kadar bekleyin (genellikle birkaç dakika, en fazla birkaç gün) ve tekrar deneyin.",
  "account.paymentsInProgressCustomer": "Hesabınız silinmedi: yaklaşan {count} randevunuzun ödemesi bankanızda hâlâ işleniyor, bu yüzden henüz iptal ya da iade edilemiyor. Lütfen ödeme tamamlanana kadar bekleyin (genellikle birkaç dakika) ve tekrar deneyin.",
  "account.customerDeleteRefundFailed": "Yaklaşan randevularınızdan birinin çevrimiçi ödemesini iade edemedik, bu yüzden hesabınız silinmedi. İade ettiğimiz randevular iptal edildi ve işletmeye bildirildi. Lütfen birkaç dakika sonra tekrar deneyin ya da bizimle iletişime geçin.",
  "account.customerDeleteSettleFailed": "Yaklaşan randevularınızın hepsini iptal edemedik, bu yüzden hesabınız silinmedi. Lütfen birkaç dakika sonra tekrar deneyin ya da bizimle iletişime geçin.",
  "common.tooManyRequests": "Çok fazla istek gönderildi. Lütfen biraz bekleyip tekrar deneyin.",
  "account.unsupportedLanguage": "Bu dil desteklenmiyor.",
  "account.localeSaveFailed": "Dil tercihiniz kaydedilemedi.",
  "customerCard.notFound": "Bu müşteri profili görüntülenemiyor.",
  "customerCard.businessOnly": "Müşteri profillerini yalnızca işletme hesapları görebilir.",
  "customerCard.loadFailed": "Müşteri profili yüklenemedi. Lütfen tekrar deneyin.",
  "salonCard.customerOnly": "İşletmelere görünen profil yalnızca müşteri hesaplarında bulunur.",
  "salonCard.notesTooLong": "Notlarınız en fazla {max} karakter olabilir.",
  "salonCard.notesInvalid": "Notlarınız okunamadı. Lütfen yeniden yazın.",
  "salonCard.saveFailed": "Notlarınız kaydedilemedi. Lütfen tekrar deneyin.",
  "marketing.updateFailed": "Pazarlama tercihleriniz kaydedilemedi. Lütfen tekrar deneyin.",
  "account.billingLoadFailed": "Faturalandırma özetiniz yüklenemedi.",
  "account.seatsUpdateFailed": "Ekibiniz güncellenemedi.",
  "account.invalidMobile": "Lütfen geçerli bir cep telefonu numarası girin.",
  "account.phoneTaken": "Bu telefon numarası zaten başka bir hesaba bağlı.",
  "account.socialInvalid": "Sosyal medya bağlantılarınızdan biri bu platform için geçerli bir profil değil. @isletmeniz gibi bir kullanıcı adı ya da profilinizin tam bağlantısını girin.",
  "account.otherCategoryRequired": "İşletmenizin ne yaptığını 2–60 karakterle yazın.",
  "account.noValidFields": "Güncellenecek geçerli bir alan yok.",
  "account.profileSaveFailed": "Profiliniz kaydedilemedi.",
  "account.setBusinessName": "Lütfen önce işletme adınızı belirleyin.",
  "account.linkTaken": "Bu bağlantı az önce alındı. Lütfen başka bir bağlantı seçin.",
  "account.linkUpdateFailed": "Bağlantınız güncellenemedi.",
  "account.syncVerificationFailed": "Doğrulama bilgileriniz eşitlenemedi.",

  // ---- /api/auth/*, /api/auth-email
  "auth.emailOrPhoneRequired": "Lütfen bir e-posta adresi ya da telefon numarası girin.",
  "auth.emailRegistered": "Bu e-posta adresiyle zaten bir hesap var. Lütfen giriş yapın.",
  "auth.invalidPhoneFormat": "Telefon numarası biçimi geçerli değil.",
  "auth.phoneRegistered": "Bu cep telefonu numarası başka bir hesaba kayıtlı.",
  "auth.phoneRetired":
    "Telefonla doğrulama artık desteklenmiyor. Lütfen e-posta adresinizle giriş yapın.",
  "auth.noEmailToVerify": "Hesabınızda doğrulanacak bir e-posta adresi yok.",
  "auth.invalidEmail": "Lütfen geçerli bir e-posta adresi girin.",
  "auth.noCurrentEmail": "Hesabınızda kayıtlı bir e-posta adresi bulunmuyor.",
  "auth.emailSendFailed": "E-posta gönderilemedi.",

  // /auth/confirm ara sayfası
  "confirm.title": "E-posta adresinizi doğrulayın",
  "confirm.body": "Hesabınızın doğrulamasını tamamlamak için aşağıdaki düğmeyi seçin.",
  "confirm.cta": "E-postamı doğrula",
  "confirm.malformed": "Bu doğrulama bağlantısı geçerli değil. Lütfen yeni bir kod isteyin.",
  "confirm.expired": "Bu doğrulama bağlantısının süresi dolmuş ya da bağlantı daha önce kullanılmış. Lütfen yeni bir kod isteyin.",

  // ---- /api/availability
  "availability.invalidRequest": "Müsaitlik sorgusu geçerli değil.",
  "availability.serviceUnavailable": "Bu hizmet şu anda sunulmuyor.",
  "availability.dateRange": "Lütfen önümüzdeki 31 gün içinden bir tarih seçin.",
  "availability.staffNotAssigned": "Bu uzman bu hizmete atanmamış.",
  "availability.temporarilyUnavailable":
    "Müsait saatler yüklenemedi. Lütfen kısa süre sonra tekrar deneyin.",

  // ---- /api/billing/*
  "billing.connectPayoutAccount":
    "Aktarım talep etmeden önce lütfen bir aktarım hesabı bağlayın.",
  "billing.payoutAccountNotReady": "Aktarım hesabınız henüz hazır değil.",
  "billing.payoutsInOwnStripe": "Ödemelerinizin hesabınıza aktarımını kendi Stripe panelinizden yönetirsiniz.",
  "paymentMethods.loadFailed": "Ödeme ayarlarınız yüklenemedi. Lütfen tekrar deneyin.",
  "paymentMethods.saveFailed": "Müşterilerinizin nasıl ödeyeceği kaydedilemedi. Lütfen tekrar deneyin.",
  "paymentMethods.invalid": "Müşterilerinizin nasıl ödeyeceğini seçin.",
  "paymentMethods.cardUnavailable": "Ülkenizde kartla ödeme kullanılamıyor, çünkü Stripe orada işletmelere hesap açmıyor. Müşterileriniz ödemeyi salonunuzda yapar.",
  "billing.instantPayoutMinimum":
    "Aynı gün aktarım için bakiyenizde en az {minimum} bulunmalıdır. Şu anda kullanılabilir bakiyeniz {available}.",
  "billing.instantPayoutFailed": "Aynı gün aktarım talebi oluşturulamadı.",
  "billing.portalFailed": "Faturalandırma portalı açılamadı. Lütfen tekrar deneyin.",
  "billing.invalidCreditPack": "Lütfen geçerli bir kredi paketi seçin.",
  "billing.creditPurchaseFailed": "Kredi satın alma işlemi başlatılamadı.",

  // ---- /api/boost/*
  "boost.missingSessionId": "Bir sorun oluştu. Lütfen sayfayı yenileyip tekrar deneyin.",
  "boost.notPromotionPurchase": "Bu ödeme bir öne çıkarma satın alımıyla eşleştirilemedi. Ücret alındıysa lütfen destek ekibiyle iletişime geçin.",
  "boost.paymentOtherAccount": "Bu ödeme başka bir hesaba ait.",
  "boost.paymentNotCompleted": "Bu ödeme tamamlanmadı. Lütfen tekrar deneyin.",
  "boost.confirmFailed": "Öne çıkarılan fırsat onaylanamadı. Lütfen tekrar deneyin.",
  "boost.missingOfferId": "Bir sorun oluştu. Lütfen sayfayı yenileyip tekrar deneyin.",
  "boost.offerGone": "Bu fırsat artık mevcut değil.",
  "boost.ownOffersOnly": "Yalnızca kendi fırsatlarınızı öne çıkarabilirsiniz.",
  "boost.publishFirst": "Öne çıkarmadan önce lütfen bu fırsatı yayımlayın.",
  "boost.offerExpired": "Bu fırsatın süresi zaten dolmuş.",
  "boost.startFailed": "Öne çıkarma ödemesi başlatılamadı. Lütfen tekrar deneyin.",
  "boost.placementLoadFailed": "Tanıtım durumunuz yüklenemedi.",
  "boost.choosePlacement": "Lütfen ana sayfayı ya da bir kategoriyi seçin.",
  "boost.chooseCategory": "Lütfen hangi kategoride en üstte görünmek istediğinizi seçin.",
  "boost.publishListingFirst": "Öne çıkarma satın almadan önce lütfen sayfanızı yayımlayın.",
  "boost.categoryNotOffered": "Yalnızca hizmet verdiğiniz bir kategoriyi tanıtabilirsiniz.",
  "boost.placementPurchaseFailed": "Satın alma başlatılamadı. Lütfen tekrar deneyin.",
  "boost.chooseDuration": "Haftalık veya aylık öne çıkarma seçin.",
  "boost.slotsSoldOut": "Şu anda tüm yerler dolu. Mevcut öne çıkarmalar sona erdikçe yerler açılır.",
  "boost.categoryAlreadyLive": "Zaten başka bir kategoride yeriniz var. Onu uzatabilir veya sona erdikten sonra bunu satın alabilirsiniz.",
  "boost.chooseSearchPlan": "Lütfen haftalık ya da aylık seçeneklerden birini seçin.",
  "boost.searchAlreadyActive": "Öncelikli sıralama bu hesapta zaten etkin.",
  "boost.searchCheckoutFailed": "Ödeme başlatılamadı. Lütfen tekrar deneyin.",
  "boost.noActiveSubscription": "Bu hesapta etkin bir öncelikli sıralama aboneliği yok.",
  "boost.cancelFailed": "Öne çıkarma iptal edilemedi. Lütfen tekrar deneyin.",

  // ---- /api/business/offers, /api/offers
  "offers.loadFailed": "Fırsatlar yüklenemedi.",
  "offers.saveFailed": "Fırsat kaydedilemedi.",
  "offers.updateFailed": "Fırsat güncellenemedi.",
  "offers.deleteFailed": "Fırsat silinemedi.",
  "offers.publicUnavailable":
    "Fırsatlar şu anda görüntülenemiyor. Lütfen kısa süre sonra tekrar deneyin.",
  // Plan adları {smallPlan}/{bigPlan} belirteçleridir (plans.ts PLAN_NAMES).
  "offers.notOnThisPlan":
    "Özel fırsatlar mevcut planınıza dahil değil. Ayda {smallOffers} fırsata kadar yayımlamak için {smallPlan} planına, sınırsız fırsat için {bigPlan} planına geçin.",
  "offers.monthlyQuotaReached":
    "Bu ay için {limit} fırsat hakkınızın tamamını kullandınız. Hakkınız gelecek ayın 1’inde yenilenir; sınırsız fırsat için {bigPlan} planına geçebilirsiniz.",
  "offers.alreadyAtMax": "Bu fırsat zaten {days} günün tamamı boyunca yayında. Bitişine yakın yenileyebilirsiniz.",
  // Turkey (flat membership): the same refusals with no plan named - a Turkey
  // business cannot buy Silver or Gold, so it is never told to upgrade.

  // ---- /api/businesses
  "businesses.temporarilyUnavailable":
    "İşletmeler şu anda görüntülenemiyor. Lütfen kısa süre sonra tekrar deneyin.",

  // ---- /api/campaigns
  "campaigns.subjectRequired": "Lütfen kampanyaya bir konu başlığı ekleyin.",
  "campaigns.messageTooShort":
    "Lütfen göndermek istediğiniz mesajı yazın (en az birkaç cümle).",
  "campaigns.alreadyInProgress":
    "Devam eden bir kampanyanız var. Yenisine başlamadan önce bu kampanyanın gönderilmesini ya da incelenmesini bekleyin.",
  "campaigns.smsNoAudience":
    "Bu mesajı şu anda alabilecek müşteri yok. SMS kampanyaları yalnızca SMS pazarlamasına izin veren ve telefon numarası kayıtlı olan kendi müşterilerinize gider.",
  "campaigns.smsNotEnoughCredits":
    "SMS kredisi yetersiz: bu kampanya için {needed} kredi gerekiyor, bakiyeniz {balance}. Önce Faturalandırma bölümünden kredi yükleyin.",
  "campaigns.loadFailed": "Kampanyalar yüklenemedi.",
  "campaigns.createFailed": "Kampanya oluşturulamadı.",

  // ---- /api/checkout/*
  "checkout.dealGone": "Bu fırsat artık kullanılamıyor.",
  "checkout.dealExpired": "Bu fırsatın süresi doldu.",
  "checkout.dealSoldOut": "Bu fırsat tükendi.",
  "checkout.dealSoldOutRefunded": "Siz ödeme yaparken bu fırsat tükendi. Ödemeniz tamamen iade edildi.",
  "checkout.payAtVenue":
    "Bu işletme ödemeyi yerinde alıyor. Fırsattan yararlanmak için randevu alın ya da işletmeyi ziyaret edin.",
  "checkout.shopNotAcceptingPayments":
    "Bu mağaza şu anda çevrimiçi ödeme alamıyor. Lütfen doğrudan işletmeyle iletişime geçin.",
  "checkout.startFailed": "Ödeme başlatılamadı. Lütfen tekrar deneyin.",
  "checkout.sessionNotYours": "Bu ödeme oturumu hesabınıza ait değil.",
  "checkout.paymentIncomplete": "Bu ödeme henüz tamamlanmadı.",
  "checkout.confirmFailed": "Ödeme onaylanamadı.",
  "checkout.confirmUnavailable": "İşletme ödeme alma yöntemini değiştirdiği için bu ödemeyi artık burada onaylayamıyoruz. Ücret alındıysa lütfen işletmeyle iletişime geçin; ödemenizi görebilir, iade edebilir ya da siparişinizi tamamlayabilir.",
  "checkout.quoteFailed": "Sepet tutarı hesaplanamadı.",
  "checkout.idempotencyKeyRequired": "Bu ödemede bir sorun oluştu. Lütfen sayfayı yenileyip tekrar deneyin.",
  "checkout.sessionStartFailed": "Ödeme başlatılamadı.",

  // ---- /api/gift-cards
  "giftCards.notFound": "Hediye kartı bulunamadı.",
  "giftCards.loadFailed": "Hediye kartları yüklenemedi.",
  "giftCards.updateFailed": "Hediye kartı güncellenemedi.",
  "checkout.orderReleasedRefunded": "Siz ödeme yaparken bu sipariş iptal edildi. Ödemeniz tamamen iade edildi.",
  "giftCards.amountInvalid": "{min} ile {max} arasında bir tutar girin.",
  "giftCards.clientNotFound": "Bu müşteri, müşteri listenizde yok.",
  "giftCards.issueFailed": "Hediye kartı oluşturulamadı. Lütfen tekrar deneyin.",
  "giftCards.paidBalanceConfirm": "Bu kart için bir müşteri ödeme yaptı ve kartta {amount} kaldı. Önce bu tutarı iade edin ya da müşteriyle anlaşın, sonra onaylayın.",
  "giftCards.cannotReactivate": "Bu kartın bakiyesi bitmiş ya da süresi dolmuş. Kart yeniden açılamaz.",
  "giftCards.redeem.notAllowed": "Bu işlemi yalnızca işletme sahibi ya da ekibi yapabilir.",
  "giftCards.redeem.notFound": "Bu koda ait bir hediye kartı işletmenizde bulunamadı.",
  "giftCards.redeem.expired": "Bu hediye kartının süresi dolmuş.",
  "giftCards.redeem.inactive": "Bu hediye kartı askıya alınmış ya da bakiyesi bitmiş.",
  "giftCards.redeem.refresh": "Kartı kullanmadan önce bu sayfayı yenileyin.",
  "giftCards.redeem.insufficient": "Şu anda kullanılabilir bakiye {balance}.",
  "giftCards.redeem.amountInvalid": "Karttan düşülecek tutarı girin.",
  "giftCards.redeem.failed": "Bu kod kullanılamadı. Lütfen tekrar deneyin.",

  // ---- /api/invite-staff, /api/staff-invites, /api/account/accept-staff-invite
  "invite.notFound": "Davet bulunamadı.",
  "invite.onlyPendingResend": "Yalnızca beklemedeki davetler yeniden gönderilebilir.",
  "invite.detailsRequired":
    "Lütfen çalışanın adını, geçerli bir e-posta adresini ve görevini girin.",
  "invite.seatLimitReached":
    "Planınıza {limit} çalışan dahil ve şu anda {used} çalışanınız var. Daha fazlası için planınızı yükseltin.",
  "invite.sendFailed": "Davet gönderilemedi.",
  "invite.invalid": "Bu davet geçerli değil.",
  "invite.loadFailed": "Bu davet yüklenemedi.",
  "invite.expired": "Bu davetin süresi dolmuş.",
  "invite.expiredOrUsed": "Bu davetin süresi dolmuş ya da davet daha önce kullanılmış.",
  "invite.otherEmail": "Bu davet başka bir e-posta adresine ait.",
  "invite.accountTypeConflict": "Bu hesap zaten başka bir hesap türüyle oluşturulmuş.",
  "invite.businessInvalid": "Daveti gönderen işletme geçerli değil.",
  "invite.acceptFailed": "Davet kabul edilemedi.",

  // ---- /api/loyalty, /api/recommendations, /api/partner-offers
  "loyalty.loadFailed": "Sadakat bilgileriniz yüklenemedi.",
  "recommendations.loadFailed": "Öneriler yüklenemedi.",
  "partnerOffers.loadFailed": "İş ortağı fırsatları yüklenemedi.",
  "partnerOffers.clickFailed": "Bir sorun oluştu. Lütfen tekrar deneyin.",

  // ---- /api/orders
  "orders.notAuthorisedView": "Siparişleri görüntüleme yetkiniz yok.",
  "orders.loadFailed": "Siparişler yüklenemedi.",
  "orders.ownerOnly": "Siparişleri yalnızca işletme sahibi güncelleyebilir.",
  "orders.invalidStatus": "Sipariş durumu geçerli değil.",
  "orders.notFound": "Sipariş bulunamadı.",
  "orders.cardReview": "Otomatik iade yapılamıyor. Kartların kullanımını, bekleyen siparişleri ve önceki iadeleri kontrol edin. İade yapmadan önce destek ekibine ulaşın.",
  "giftCards.locked": "Bu kartta bekleyen bir sipariş, iade veya yeni bir değişiklik var. Tekrar denemeden önce bakiyeyi yenileyin.",
  "orders.alreadyCancelled": "Bu sipariş zaten iptal edilmiş.",
  "orders.justPaid": "Müşteri bu siparişin ödemesini az önce yaptı. Sayfayı yenileyin, ardından ödemeyi iade etmek için siparişi yeniden iptal edin.",
  "orders.stockReturned": "Ayrılan ürünler yeniden stoğa eklendi.",
  "orders.stockReturnedPaid":
    "Ürünler yeniden stoğa eklendi ve müşteriye ödemesinin tamamı iade edildi.",
  "orders.updateFailed": "Sipariş güncellenemedi.",

  // ---- /api/products
  "products.businessRequired": "Bir sorun oluştu. Lütfen sayfayı yenileyip tekrar deneyin.",
  "products.paidPlanRequired": "Çevrimiçi mağaza ücretli planlarda sunulur.",
  "products.invalid": "Fiyatı, indirimli fiyatı ve stok miktarını kontrol edin. Stok, ayrılan adetleri kapsayan bir tam sayı olmalıdır.",
  "products.conflict": "Ürün değişti. Düzenlemeden önce sayfayı yenileyin.",
  "products.duplicate": "Bu stok kodu zaten kullanılıyor. Başka bir kod seçin.",
  "products.fieldsRequired": "Ürün adı, stok kodu (SKU) ve sıfırdan büyük bir fiyat zorunludur.",
  "products.notFound": "Ürün bulunamadı.",
  "products.loadFailed": "Ürünler yüklenemedi.",
  "products.createFailed": "Ürün oluşturulamadı.",
  "products.updateFailed": "Ürün güncellenemedi.",
  "products.deactivateFailed": "Ürün yayından kaldırılamadı.",

  // ---- /api/promotions
  "promotions.invalidCodeOrValue": "Lütfen geçerli bir indirim kodu ve tutar girin.",
  "promotions.pastExpiry": "Bitiş tarihi geçmiş. Daha ileri bir tarih seçin ya da bitiş tarihi olmaması için boş bırakın.",
  "promotions.codeExists": "Bu indirim kodu zaten var.",
  "promotions.idRequired": "Bir sorun oluştu. Lütfen sayfayı yenileyip tekrar deneyin.",
  "promotions.notFound": "İndirim kodu bulunamadı.",
  "promotions.loadFailed": "İndirim kodları yüklenemedi.",
  "promotions.createFailed": "İndirim kodu oluşturulamadı.",
  "promotions.updateFailed": "İndirim kodu güncellenemedi.",
  "promotions.deactivateFailed": "İndirim kodu devre dışı bırakılamadı.",

  // ---- /api/reviews
  "reviews.invalidRequest": "Bu istek geçerli değil.",
  "reviews.invalidDetails": "Değerlendirme bilgileri geçerli değil.",
  "reviews.ratingWhole": "1, 2, 3, 4 ya da 5 yıldız arasından bir puan seçin.",
  "reviews.afterAppointment":
    "Bu işletmeyi, tamamlanmış bir randevunuz olduktan sonra değerlendirebilirsiniz.",
  "reviews.submitFailed": "Değerlendirmeniz gönderilemedi. Lütfen tekrar deneyin.",
  // ---- /api/business/reviews (r57: the owner's replies)
  "reviews.replyOwnerOnly": "Değerlendirmelere yalnızca işletme sahibi yanıt verebilir.",
  "reviews.replyNotFound": "Bu değerlendirme mevcut değil.",
  "reviews.replyEmpty": "Lütfen önce yanıtınızı yazın.",
  "reviews.replyTooLong": "Yanıtınız en fazla 1000 karakter olabilir.",
  "reviews.replyUnsafe": "Yanıtlar <script> etiketi gibi web kodu içeremez. Lütfen bunu kaldırıp tekrar deneyin.",
  "reviews.replyUnavailable": "Değerlendirmelere yanıt verme henüz kullanılamıyor. Lütfen daha sonra tekrar deneyin.",
  "reviews.replySaveFailed": "Yanıtınız kaydedilemedi. Lütfen tekrar deneyin.",
  "reviews.replyDeleteFailed": "Yanıtınız silinemedi. Lütfen tekrar deneyin.",

  // ---- /api/send-reminder
  "reminder.customerEmailRequired": "Müşterinin e-posta adresi gereklidir.",
  "reminder.notYourCustomer": "Yalnızca kendi müşterilerinize hatırlatma gönderebilirsiniz.",
  "reminder.sendFailed": "Hatırlatma gönderilemedi.",
  "reminder.emailFailed": "Hatırlatma e-postası gönderilemedi. Lütfen daha sonra tekrar deneyin.",
  "reminder.emailUnavailable": "Hatırlatmalar şu anda e-postayla gönderilemiyor. Lütfen daha sonra tekrar deneyin ya da müşteriyle doğrudan iletişime geçin.",
  "reminder.contactNotAllowed": "Kendi eklediğiniz müşterilere hatırlatma, ancak işletmeniz yayınlanıp doğrulandıktan sonra gönderilebilir ve günlük bir sınır vardır.",

  // ---- /api/services
  "services.fieldsRequired": "Kategori, hizmet adı ve hizmet verme şekli zorunludur.",
  "services.idRequired": "Bir sorun oluştu. Lütfen sayfayı yenileyip tekrar deneyin.",
  "services.notFound": "Hizmet bulunamadı.",
  "services.ownOnly":
    "Burada yalnızca kendi hizmetlerinizi düzenleyebilirsiniz. Ortak hizmetler için lütfen işletme sahibine başvurun.",
  "services.loadFailed": "Hizmetler yüklenemedi.",
  "services.createFailed": "Hizmet oluşturulamadı.",
  "services.updateFailed": "Hizmet güncellenemedi.",

  // ---- /api/shipping-settings
  "shipping.enableOne": "Lütfen işletmeden teslim ya da kargo seçeneğini etkinleştirin.",
  "shipping.loadFailed": "Teslimat ayarlarınız yüklenemedi.",
  "shipping.saveFailed": "Teslimat ayarlarınız kaydedilemedi.",

  // ---- /api/staff/*
  "staff.missingStaffId": "Bir sorun oluştu. Lütfen sayfayı yenileyip tekrar deneyin.",
  "staff.missingIds": "Bir sorun oluştu. Lütfen sayfayı yenileyip tekrar deneyin.",
  "staff.loadFailed": "Ekibiniz yüklenemedi.",
  "staff.saveFailed": "Bu çalışan kaydedilemedi.",
  "services.invalidPrice": "En fazla iki ondalık basamaklı, 0 veya daha yüksek bir fiyat girin.",
  "services.zeroPrice": "0’dan yüksek bir fiyat girin ya da “Bu hizmet ücretsiz” seçeneğini işaretleyin.",
  "services.invalidDuration": "{min} ile {max} dakika arasında bir süre girin.",
  "hours.invalid": "En az bir günde kapanış saati açılış saatinden sonra değil. Gece yarısını geçen çalışma saatleri desteklenmiyor: kapanış saatini en geç 23:59 olarak girin ve ertesi günün saatlerini ayrıca belirleyin.",
  "staff.removeFailed": "Bu çalışan kaldırılamadı.",

  // ---- /api/stripe/*
  "stripe.statusLoadFailed": "Stripe hesap durumunuz yüklenemedi.",
  "stripe.statusCheckFailed": "Stripe hesap durumunuz kontrol edilemedi.",
  "stripe.noAccountConnected": "Bağlı bir Stripe hesabı yok.",
  "stripe.onboardingFailed": "Stripe kurulumu başlatılamadı. Lütfen tekrar deneyin.",
  "stripe.connectUnavailable": "Banka aktarımları şu anda kurulamıyor. Hesabınızda hiçbir değişiklik yapılmadı. Lütfen daha sonra tekrar deneyin; sorun sürerse bizimle iletişime geçin.",
  "stripe.setupIntentFailed": "Kart kaydı başlatılamadı.",
  "stripe.paymentMethodIdRequired": "Bir sorun oluştu. Lütfen sayfayı yenileyip tekrar deneyin.",
  "stripe.cardNotOnAccount": "Bu kart hesabınıza kayıtlı değil.",
  "stripe.detachFailed": "Ödeme yöntemi kaldırılamadı.",
  "stripe.listFailed": "Kayıtlı kartlarınız yüklenemedi.",
  "stripe.ownerOnly": "Aktarımları yalnızca işletme sahibi görebilir.",
  "stripe.finishOnboardingFirst": "Önce Stripe’ta ödeme alma kurulumunu tamamlayın; ardından aktarımlarınızı orada görebilirsiniz.",
  "stripe.dashboardLinkFailed": "Stripe’taki aktarım sayfanız açılamadı.",
  "stripe.paymentsListFailed": "Çevrimiçi ödemeleriniz yüklenemedi.",
  "payouts.markRefundedInvalid": "Bu ödeme bulunamadı.",
  "payouts.markRefundedFailed": "Bunu kaydedemedik. Lütfen tekrar deneyin.",

  // ---- /api/waitlist
  "waitlist.invalidDetails": "Bekleme listesi bilgileri geçerli değil.",
  "waitlist.providerUnavailable": "Bu işletme şu anda hizmet vermiyor.",
  "waitlist.missingEntry": "Bir sorun oluştu. Lütfen sayfayı yenileyip tekrar deneyin.",
  "waitlist.entryNotFound": "Bekleme listesi kaydı bulunamadı.",
  "waitlist.updateFailed": "Bekleme listesi güncellenemedi.",

  // ---- işlem e-postası rotaları
  "emailRoute.missingFields": "Bir sorun oluştu. Lütfen sayfayı yenileyip tekrar deneyin.",
  "emailRoute.accountMismatch": "Bu e-posta adresi, giriş yapılan hesapla eşleşmiyor.",
  "emailRoute.sendFailed": "E-posta gönderilemedi.",

  // ---- /api/email/unsubscribe
  "unsubscribe.linkTitle": "Bağlantı tanınmadı",
  "unsubscribe.linkIncomplete":
    "Bu abonelikten çıkma bağlantısı eksik. Lütfen e-postanın altındaki bağlantıyı kullanın.",
  "unsubscribe.linkAltered":
    "Bu abonelikten çıkma bağlantısı geçersiz ya da değiştirilmiş. Lütfen e-postanın altındaki bağlantıyı kullanın.",
  "unsubscribe.doneTitle": "Abonelikten çıktınız",
  "unsubscribe.doneBodyShort": "Turkan Abla işletmelerinden artık fırsat e-postası almayacaksınız.",
  "unsubscribe.doneBody":
    "Turkan Abla işletmelerinden artık fırsat e-postası almayacaksınız. Randevu onaylarınız ve makbuzlarınız her zamanki gibi gelmeye devam eder.",
  "unsubscribe.errorTitle": "Bir sorun oluştu",
  "unsubscribe.errorBody":
    "Bu isteğiniz şu anda işlenemedi. Lütfen kısa süre sonra bağlantıyı yeniden deneyin.",
  "unsubscribe.back": "Turkan Abla’ya dön",
  "unsubscribe.confirmTitle": "Pazarlama e-postası almayı durdurmak istiyor musunuz?",
  "unsubscribe.confirmBody":
    "Turkan Abla işletmelerinden fırsat e-postası almayı durdurmak için aşağıdaki düğmeye basın. Randevu onaylarınız ve makbuzlarınız her zamanki gibi gelmeye devam eder.",
  "unsubscribe.confirmButton": "Abonelikten çık",
  "bookings.serviceLocked": "Bu randevuyu müşteri kendisi aldığı için hizmet değiştirilemez. Randevuyu iptal edip yeni bir randevu oluşturun.",
  "bookings.tooManyFutureBookings": "Bu işletmede zaten {max} yaklaşan randevunuz var. Yeni randevu almadan önce bunlardan birinin gerçekleşmesini bekleyin ya da birini iptal edin.",
  "refund.requestIdRequired": "İade talebinin referansı eksik. Lütfen sayfayı yenileyip tekrar deneyin.",
  "billing.planInvalid": "Aylık veya yıllık ödenen {smallPlan} ya da {bigPlan} planını seçin.",
  "billing.cancelMembershipFirst": "İşletmenizin yeni planlardan önceki Türkiye üyeliği hâlâ etkin; bu yüzden zaten {bigPlan} plandasınız. Planınızı değiştirmek için önce “Ödeme yöntemini ve faturaları yönet” bölümünden üyeliği iptal edin ya da support@turkanabla.com adresine yazın, geçişi biz yapalım.",
  "billing.planAdminAssigned": "Planınız ekibimiz tarafından ayarlandı. Değiştirmek için lütfen destek ekibiyle iletişime geçin.",
  "billing.planCheckoutFailed": "Plan başlatılamadı. Lütfen kısa süre sonra tekrar deneyin.",
  "billing.paymentsUnavailable": "Kartla ödeme şu anda kullanılamıyor, bu yüzden hiçbir ücret alınmadı. Lütfen daha sonra tekrar deneyin; sorun sürerse bizimle iletişime geçin.",
  "account.imageInvalid": "Lütfen görseli PNG, JPEG ya da WebP dosyası olarak yükleyin. Başka sitelerdeki görsellere bağlantı kabul edilmez.",
  "account.imageTooLarge": "Bu görsel çok büyük. Önce küçültülebilmesi için lütfen bu sayfadan yeniden yükleyin.",
  "account.export.failed": "Verileriniz şu anda dışa aktarılamadı. Lütfen daha sonra tekrar deneyin.",
  "upload.type": "Lütfen JPEG biçiminde bir görsel yükleyin.",
  "upload.empty": "Görsel dosyası boş. Lütfen başka bir dosya seçin.",
  "upload.size": "Görseller {mb} MB’tan küçük olmalıdır.",
  "upload.failed": "Görsel yüklenemedi.",
  "partnerLeads.invalid": "Lütfen tüm alanları doğru doldurun.",
  "account.invalidPostcode": "Bu geçerli bir posta kodu gibi görünmüyor. Lütfen kontrol edip tekrar deneyin ya da boş bırakın.",
  "reviews.loadFailed": "Değerlendirmeler yüklenemedi. Lütfen kısa süre sonra tekrar deneyin.",
  "account.countryNotSupported": "Bu ülkeyi tanıyamadık. Lütfen ülkenizi listeden seçin.",
  "stripe.countryNoPayouts": "Stripe, ülkenizdeki işletmelere henüz hesap açmıyor; bu yüzden müşterileriniz ödemeyi işletmenizde yapar. Sorularınız için support@turkanabla.com adresine yazın.",
};

export const apiMessages: Messages<typeof en> = { en, tr };
