/**
 * The PEOPLE, PROFILE and BILLING surfaces of the business dashboard.
 *
 *   people   .. StaffManager, ClientsManager, TimeOffManager
 *   profile  .. BusinessProfileEditor, LocationFields, LocationPicker,
 *               GoogleBusinessLookup, ShippingSettingsPanel
 *   billing  .. BillingPanel, StripeConnectPanel, TrMembershipPanel,
 *               SaveCardForm, the SMS pack labels in billingCatalogue.ts
 *
 * LABELS ONLY for anything stored or compared as data. The staff status strings
 * ("Active", "Pending Invite"), the client segments ("High Spender"), the client
 * source ("Walk-in"), the time-off kinds ("annual_leave"), the social platform
 * names and the English weekday names all stay byte-identical in the database;
 * only the label rendered next to them changes language. The segment labels are
 * NOT redefined here - they live in messages/validation.ts, which owns the
 * strings belonging to src/lib helpers, and ClientsManager merges that namespace
 * in. Likewise the five booking-status labels and the weekday names come from
 * messages/booking.ts.
 *
 * ONE NOUN FOR ONE PERSON. English says "team member" throughout; the person is
 * never a "staff member" in one sentence and a "team member" in the next. The
 * Turkish half says çalışan throughout, which is the glossary word - "ekip" is
 * kept only where the English really means the group ("your team", "team seats").
 *
 * Read the style rules in ../t.ts before adding a Turkish value.
 */

import type { Messages, TrOf } from "../t.ts";

const en = {
  // =========================================================================
  // Shared across these panels
  // =========================================================================
  "auth.signInAgain": "Please sign in again.",

  // =========================================================================
  // StaffManager  (src/components/StaffManager.tsx)
  // =========================================================================
  "staff.title": "Manage your team",
  "staff.subtitle": "Invite team members to help you manage bookings and services.",
  // Team members are included in the plan - there is no per-seat charge - so
  // this line reports the allowance, not a price.
  "staff.countLine": {
    one: "1 team member",
    other: "{count} team members",
  },
  // Sits after staff.countLine ("3 team members · …"), so it says "people"
  // rather than repeating "team members" - and it must name what {limit}
  // counts, which the first version of this line did not.
  "staff.allowanceUnlimited": "your plan includes unlimited team members",
  "staff.placesUsed": "{used} of {limit} places used, including you",
  "staff.add": "Add team member",

  "staff.empty.title": "No team members yet",
  "staff.empty.body":
    "Invite the people who take appointments, and you can assign them to services as you add them. If you work on your own, skip this and go straight to your services.",
  "staff.empty.cta": "Add your first team member",

  "staff.col.name": "Name",
  "staff.col.email": "Email",
  "staff.col.role": "Role",
  "staff.col.status": "Status",
  "staff.col.actions": "Actions",

  // Label map for the stored `status` strings. "Active" and "Pending Invite"
  // are compared with equality in four places - never translate the value.
  "staff.status.active": "Active",
  "staff.status.pendingInvite": "Invited — not yet registered",

  "staff.joinedOn": "Joined {date}",
  "staff.accountActivated": "Account activated",
  "staff.lastLogin": "last signed in {date}",
  "staff.inviteSentOn": "Invitation sent {date}",
  "staff.invitedOn": "Invited {date}",
  "staff.inviteEmailFailedOn": "Invited {date}. The email could not be sent: use Resend invitation, or share the invite link with them yourself.",
  "staff.waitingToAccept": "Awaiting their acceptance",

  "staff.sending": "Sending…",
  "staff.resendInvite": "Resend invitation",
  "staff.editProfile": "Edit profile",
  "staff.cancelInvite": "Cancel invitation",

  "staff.modal.title": "Add team member",
  "staff.step1": "1. Basics",
  "staff.step2": "2. Profile details (optional)",

  "staff.invite.emailFailedTitle": "The invitation was created, but the email could not be sent.",
  "staff.invite.emailFailedBody":
    "Copy the invitation link below and send it to {email} yourself, by WhatsApp or text for example. The link works in exactly the same way.",
  "staff.invite.sentTitle": "Invitation sent",
  "staff.invite.sentBody":
    "An email has been sent to {email}. Once the invitation is accepted, any profile details you entered are applied automatically, and your team member can complete or change their own profile from their team member dashboard.",

  "staff.invite.linkLabel": "Invitation link",
  "staff.invite.done": "Done",

  "staff.field.fullName": "Full name",
  "staff.field.fullNamePlaceholder": "e.g. Liam Vance",
  "staff.field.email": "Email address",
  "staff.field.emailPlaceholder": "e.g. liam@example.com",
  "staff.field.role": "Role or title",
  "staff.field.rolePlaceholder": "e.g. Senior Stylist",
  // Prefilled into the job-title box, which is `required`. A job title is free
  // text owned by the salon - it is never compared, so unlike the seat STATUS
  // this default is copy and does get translated.
  "staff.nextProfileDetails": "Next: profile details",

  "staff.optionalIntro":
    "Everything here is optional. If you skip it, {name} can fill in their own profile after accepting the invitation.",
  "staff.optionalIntroFallback": "your team member",

  "staff.photo.label": "Profile photo",
  "staff.photo.previewAlt": "Profile preview",
  "staff.photo.change": "Change photo",
  "staff.photo.upload": "Upload photo",
  "staff.photo.tooLarge": "Please choose a JPG or PNG photo under 5 MB. A square headshot works best.",

  "staff.about": "About {name}",
  "staff.aboutFallback": "them",
  "staff.bioPlaceholder": "e.g. Specialises in balayage and colour correction, 8 years’ experience…",

  "staff.servicesLabel": "Services they provide",
  "staff.noServices":
    "Your catalogue has no services yet. Add them on the Services tab first, or assign this team member later.",

  "staff.hoursLabel": "Working days and times",
  "staff.sameAsBusiness": "Same as business hours",
  "staff.sameAsBusinessHint": "Follows your opening hours, including any later changes. Untick to set their own hours.",
  "staff.hoursInvalid": "Check the working hours: the finishing time must be after the starting time.",
  "staff.ownerBookable.label": "I take appointments myself",
  "staff.ownerBookable.on": "Customers can book you as well as your team.",
  "staff.ownerBookable.off": "Customers can only book your team members.",
  "staff.ownerBookable.failed": "This setting could not be saved. Please try again.",
  "staff.hoursTo": "to",
  "staff.dayOff": "Day off",

  "staff.sendInvitation": "Send invitation",
  "staff.skipAndSend": "Skip details and send",
  "staff.backToBasics": "‹ Back to basics",

  "staff.error.createInvite": "We couldn’t create the invitation. Please try again.",
  "staff.error.resendInvite": "We couldn’t resend the invitation. Please try again.",
  "staff.error.saveProfile": "We couldn’t save the profile. Please try again.",
  "staff.error.removeMember": "We couldn’t remove the team member. Please try again.",
  "staff.notice.inviteResent": "Invitation sent again.",
  "staff.notice.shareLinkInstead": "The email could not be sent. Share this link instead: {link}",

  // =========================================================================
  // ClientsManager  (src/components/ClientsManager.tsx)
  // =========================================================================
  "clients.title": "Client directory",
  "clients.add": "Add client",
  "clients.searchPlaceholder": "Search clients by name, email or phone…",

  "clients.col.client": "Client",
  "clients.col.contact": "Contact",
  "clients.col.source": "Source",
  "clients.col.totalSpent": "Total spent",
  "clients.col.actions": "Actions",

  // Label map for the stored `source` value, which is compared as data.
  "clients.source.online": "Online",
  "clients.source.walkIn": "Added by you",
  "clients.source.manual": "Booked by you",
  "clients.source.import": "Imported",
  "clients.sourceUser": "How they came: {source}",

  "clients.addedOn": "Added {date}",
  "clients.viewProfile": "View profile",
  "clients.noneMatching": "No clients found matching “{term}”.",
  "clients.noneYet": "No clients yet. They appear here after their first booking, or add one yourself.",
  "clients.noneInView": "No clients in this view.",

  "clients.bookNow": "Book for this client",
  "clients.noEmail": "No email",
  "clients.noPhone": "No phone",
  "clients.bornOn": "Born {date}",
  "clients.noBirthday": "No birthday recorded",
  "clients.joinedOn": "Joined {date}",

  "clients.stat.lifetimeSpend": "Lifetime spend",
  "clients.stat.visits": "Visits",
  "clients.stat.cancellations": "Cancellations",
  "clients.stat.noShows": "No-shows",

  "clients.tab.appointments": "Appointments",
  "clients.tab.products": "Purchases",
  "clients.tab.reviews": "Reviews",
  "clients.tab.details": "Details",
  "clients.tab.notes": "Notes",

  "clients.noAppointments": "No appointments found.",
  "clients.appointmentWhen": "{date} at {time}",

  "clients.noPurchases": "No purchases found.",
  "clients.purchasesNeedEmail":
    "Purchases are matched by the client’s account email. Add one to link their store orders.",

  // Label map for the stored `payment_status` value.
  "paymentStatus.pending": "Pending",
  "paymentStatus.paid": "Paid",
  "paymentStatus.failed": "Failed",
  "paymentStatus.expired": "Expired",
  "paymentStatus.not_required": "Not required",

  "clients.noReviews": "No reviews left yet.",
  "clients.reviewsNeedAccount":
    "Reviews appear here once this client books from their online account.",

  "clients.details.tags": "Tags",
  "clients.details.noTags": "No tags added.",
  "clients.details.referredBy": "Referred by",
  "clients.details.marketingConsent": "Marketing consent",
  "clients.details.optedIn": "Opted in",
  "clients.details.notOptedIn": "Not opted in",
  "clients.details.optedInSince": "since {date}",
  "clients.details.allergies": "Allergies and duty of care",
  "clients.details.noneRecorded": "None recorded.",
  "clients.details.lastPatchTest": "Last patch test",
  "clients.details.emptyValue": "—",

  "clients.field.fullName": "Full name",
  "clients.field.email": "Email",
  "clients.field.phone": "Phone",
  "clients.field.emailNote":
    "Booking, purchase and review history is matched by email address. Changing it re-links the history tabs.",
  "clients.field.birthday": "Birthday",
  "clients.field.tags": "Tags (separated by commas)",
  "clients.field.tagsPlaceholder": "e.g. VIP, colour client",
  "clients.field.referredBy": "Referred by",
  "clients.field.referredByPlaceholder": "e.g. Jane Doe",
  "clients.field.marketingOptIn": "Opted in to marketing communications",
  "clients.field.allergies": "Allergies and duty-of-care notes",
  "clients.field.allergiesPlaceholder": "e.g. allergic to PPD (hair dye)",
  "clients.field.patchTestDate": "Last patch test date",

  "clients.error.nameRequired": "Please enter the client’s name.",
  "clients.error.saveFailed": "That change could not be saved. Check your connection and try again.",

  "clients.notes.title": "Private notes",
  "clients.notes.placeholder": "Add private notes here…",
  "clients.notes.empty": "No notes added for this client.",
  "clients.notes.privacy": "These notes are strictly private and are never visible to the client.",

  "clients.addModal.title": "Add a client",
  "clients.addModal.namePlaceholder": "e.g. Jane Doe",
  "clients.addModal.emailPlaceholder": "jane@example.com",
  "clients.addModal.phone": "Phone number",
  "clients.addModal.phonePlaceholder": "+44 7000 000000",
  "clients.addModal.phonePlaceholderTr": "+90 532 123 45 67",
  "clients.addModal.birthday": "Birthday (optional)",
  "clients.addModal.referredBy": "Referred by (optional)",
  "clients.addModal.submit": "Create client profile",

  // =========================================================================
  // TimeOffManager  (src/components/TimeOffManager.tsx)
  // =========================================================================
  "timeOff.title": "Time off",
  "timeOff.subtitle":
    "Block out holidays and days away. Customers can’t book these dates, and they show as unavailable on your calendar.",

  // Label map for the stored `kind` value - the ids stay English.
  "timeOff.kind.annualLeave": "Annual leave",
  "timeOff.kind.sick": "Sick leave",
  "timeOff.kind.training": "Training",
  "timeOff.kind.other": "Other",
  "timeOff.kind.fallback": "Time off",

  "timeOff.error.chooseFirstDay": "Please choose the first day you are away.",
  "timeOff.error.endBeforeStart": "The last day cannot be before the first day.",
  "timeOff.error.loadFailed": "We couldn’t load your time off. Please try again.",
  "timeOff.error.saveFailed": "We couldn’t save the time off. Please try again.",
  "timeOff.error.cancelFailed": "We couldn’t cancel the time off. Please try again.",

  "timeOff.notice.blocked": "{start} to {end} is now blocked. Customers can’t book these days.",
  "timeOff.notice.cancelled": "Time off cancelled. Those days are bookable again.",

  "timeOff.clashCount": {
    one: "1 appointment already booked in this period",
    other: "{count} appointments already booked in this period",
  },
  "timeOff.clashBody":
    "These were booked before the time off and have not been cancelled. Please contact the customers to rearrange.",
  "timeOff.clashLine": "{date} at {time} — {service} with {customer}",
  "timeOff.clashBodyBefore": "The time off has not been saved yet. These appointments will stay booked: if you go ahead, please contact the customers to rearrange.",
  "timeOff.confirmOverlap": "Add the time off anyway",
  "timeOff.changeDates": "Change the dates",

  "timeOff.field.who": "Who",
  "timeOff.field.me": "Me",
  "timeOff.field.firstDay": "First day",
  "timeOff.field.lastDay": "Last day",
  "timeOff.field.type": "Type",
  "timeOff.field.note": "Note (optional)",
  "timeOff.field.notePlaceholder": "Only your team sees this",

  "timeOff.blocking": { one: "Blocking 1 day", other: "Blocking {count} days" },
  "timeOff.days": { one: "1 day", other: "{count} days" },
  "timeOff.range": "{start} → {end}",
  "timeOff.book": "Book time off",

  "timeOff.empty.title": "No time off booked",
  "timeOff.empty.body": "Every day is bookable as normal.",
  "timeOff.comingUp": "Coming up",
  "timeOff.cancelAria": "Cancel this time off",
  "timeOff.past": "Past ({count})",

  "timeOff.confirm.title": "Cancel this time off?",
  "timeOff.confirm.message": "{range} will become bookable again.",
  "timeOff.confirm.confirmLabel": "Cancel time off",
  "timeOff.confirm.cancelLabel": "Keep it",

  // =========================================================================
  // BusinessProfileEditor  (src/components/BusinessProfileEditor.tsx)
  // =========================================================================
  "bizProfile.title": "Business profile",
  "bizProfile.subtitle": "Manage your public business profile and your private account details.",
  "bizProfile.saveAll": "Save all changes",
  "bizProfile.saved": "Your profile has been updated.",
  "bizProfile.error.signInAgain": "Sign in again to save your profile.",
  "bizProfile.error.saveFailed": "We couldn’t save your business profile. Please try again.",
  "bizProfile.error.logoNotImage": "That file is not a picture we can use. Choose a PNG, JPEG or WebP image.",

  "bizProfile.logo.title": "Business logo",
  "bizProfile.logo.subtitle":
    "Use a clear square logo, ideally 512 × 512 pixels. Leave space around the edges and avoid small text. Customers will see it on your profile and purchase receipts.",
  "bizProfile.logo.alt": "Business logo",
  "bizProfile.logo.upload": "Upload",
  "bizProfile.logo.hint": "Select the placeholder to upload your own logo.",
  "bizProfile.logo.size": "Recommended size: 512 × 512 px.",

  "bizProfile.cover.title": "Cover image",
  "bizProfile.cover.subtitle":
    "Choose the image shown at the top of your public business profile.",
  "bizProfile.cover.optionAlt": "Cover image option {number}",
  "bizProfile.cover.selected": "Selected",

  "bizProfile.public.title": "Public information",
  "bizProfile.field.businessName": "Business name",
  "bizProfile.field.primaryCategory": "Primary category",
  // The VALUE "Other" is compared in the markup - only this label is translated.
  "bizProfile.field.otherCategory": "Other (custom)",
  "bizProfile.field.newCategoryPlaceholder": "New category name",
  "bizProfile.field.otherCategoryLabel": "What does your business do?",
  "bizProfile.field.otherCategoryPlaceholder": "For example: henna artist",
  "bizProfile.field.otherCategoryHelp": "Shown on your page and in customer search. Use 2 to 60 characters.",
  "bizProfile.error.otherCategory": "Tell us what your business does, in 2 to 60 characters.",
  "bizProfile.field.secondaryCategories": "Secondary categories (up to 3)",
  "bizProfile.field.selectedCount": "{count}/3 selected",
  "bizProfile.field.customCategoryPlaceholder": "+ Custom category",
  "bizProfile.field.publicPhone": "Public phone",
  "bizProfile.field.website": "Website",
  "bizProfile.field.fullAddress": "Full address",
  "bizProfile.field.description": "Business description",

  "bizProfile.hours.title": "Opening hours",
  "bizProfile.hours.closed": "Closed",
  "bizProfile.hours.to": "to",
  "bizProfile.hours.opensAria": "Opening time on {day}",
  "bizProfile.hours.closesAria": "Closing time on {day}",
  "bizProfile.hours.invalidDay": "The closing time must be after the opening time. For late nights, close by 23:59.",
  "bizProfile.error.phoneInvalid": "That phone number doesn’t look right. Check it, or start with your country code, for example +44 7911 123456.",
  "bizProfile.error.websiteInvalid": "That doesn’t look like a website address. Example: www.yoursalon.co.uk",
  "bizProfile.error.businessName": "Enter your business name.",
  "bizProfile.offPeak.startAria": "Quiet time starts",
  "bizProfile.offPeak.endAria": "Quiet time ends",

  "bizProfile.offPeak.title": "Quiet-time discounts",
  "bizProfile.offPeak.subtitle":
    "Automatically discount bookings during your quiet hours to fill your diary. The discount is applied when the customer books, so there are no individual slots to manage.",
  "bizProfile.offPeak.labelPlaceholder": "e.g. Weekday mornings",
  "bizProfile.offPeak.percentOff": "% off",
  "bizProfile.offPeak.add": "Add quiet-time discount",
  "bizProfile.offPeak.removeAria": "Remove this quiet-time discount",

  "bizProfile.referral.title": "Refer a salon",
  "bizProfile.referral.intro": "Share your link with other beauty businesses.",
  "bizProfile.referral.joined": {
    one: "1 business has joined through your link so far.",
    other: "{count} businesses have joined through your link so far.",
  },
  "bizProfile.referral.none": "Businesses you refer are tracked here.",

  "bizProfile.socials.title": "Social media",
  "bizProfile.socials.subtitle": "Add your social media profiles so customers can follow you.",
  // The platform names are stored values; only "Custom…" needs a label.
  "bizProfile.socials.custom": "Custom…",
  "bizProfile.socials.platformNamePlaceholder": "Platform name",
  "bizProfile.socials.handlePlaceholder": "@handle",
  "bizProfile.socials.urlPlaceholder": "URL or handle",
  "bizProfile.socials.add": "Add social link",
  "bizProfile.socials.removeAria": "Remove this social link",
  "bizProfile.socials.invalid": "This is not a valid {platform} profile. Enter a handle such as @yoursalon or the full link to your profile.",
  "bizProfile.socials.invalidCustom": "Enter a full web address, for example https://example.com/yoursalon.",
  "bizProfile.socials.linkedinUrl": "LinkedIn needs the full link, for example https://www.linkedin.com/company/yoursalon.",

  "bizProfile.owner.title": "Account holder details",
  "bizProfile.owner.subtitle":
    "These details are collected when you sign up and are kept private. They are never shown to customers.",
  "bizProfile.owner.firstName": "First name",
  "bizProfile.owner.lastName": "Last name",
  "bizProfile.owner.email": "Account email",
  "bizProfile.owner.mobile": "Mobile number",

  "bizProfile.policies.title": "Booking policies",
  "bizProfile.policies.rescheduleWindow": "Notice to cancel or move (days)",
  "bizProfile.policies.rescheduleHelp":
    "Customers can cancel or move a booking until this many days before it. 0 means any time. Changing it here replaces your choice in set-up.",
  "bizProfile.policies.depositTerms": "Default deposit terms and conditions",
  "bizProfile.policies.depositHelp":
    "This is filled in for you whenever you add deposit requirements to an individual service.",
  "bizProfile.policies.depositPlaceholder":
    "By booking this service, you agree to pay a deposit at the time of booking. Deposits are non-refundable if you cancel within 48 hours of your appointment. The remaining balance is due at the time of your appointment…",

  // =========================================================================
  // BillingPanel  (src/components/BillingPanel.tsx)
  // =========================================================================
  "billing.title": "Billing and usage",
  "billing.subtitle": "Your plan covers your team, your offers and, once SMS reminders launch (coming soon), a set number of them each month. You pay extra only for SMS credits, marketing messages and optional promotions you choose to buy. No commission on any booking.",
  "billing.loading": "Loading your usage…",
  // Turkey: the flat membership block at the top of the billing panel.

  "billing.seats.title": "Team members",
  "billing.seats.allowance": "{used} of {limit} included in your {plan} plan",
  "billing.seats.unlimited": "Unlimited team members on your {plan} plan",
  "billing.seats.noCharge": "Team members cost nothing extra.",

  "billing.sms.title": "SMS reminders (coming soon)",
  "billing.sms.included": "{remaining} of your {included} included texts remain this month on the {plan} plan",
  "billing.sms.notIncluded": "The {plan} plan does not include SMS reminders (coming soon). Upgrade to get them when they launch.",
  "billing.sms.noneNoPlan": "Email reminders are always free.",
  "billing.sms.none":
    "No top-up credits. When this month’s included texts run out, reminders pause until you top up.",
  "billing.sms.some":
    "Plus {credits} top-up credits. Included texts are spent first and do not roll over; purchased credits never expire. Email reminders are always free.",
  "billing.sms.topUp": "Top up SMS credits",
  "billing.sms.perText": "{pence}p per text",
  "billing.sms.buy": "Buy credits",

  "billing.managePortal": "Manage payment method and invoices",

  "billing.commission.title": "No commission. Ever.",
  "billing.commission.body": "We take nothing from your customers’ payments, on any plan, wherever the booking comes from. Card payments go straight to your own Stripe account; cash is paid to you at your salon. Stripe’s own card fees are between you and Stripe.",

  "billing.error.summary": "We couldn’t load your billing summary. Please try again.",
  "billing.error.checkout": "We couldn’t start checkout. Please try again.",
  "billing.error.portal": "We couldn’t open the billing portal. Please try again.",

  // SMS pack labels. The English `label` on each pack stays as it is - it is
  // sent to Stripe as the product name - so these are display copy only.
  "smsPack.500": "500 texts",
  "smsPack.2000": "2,000 texts",
  "smsPack.5000": "5,000 texts",

  // =========================================================================
  // StripeConnectPanel  (src/components/StripeConnectPanel.tsx)
  // =========================================================================
  // The three shapes commissionSummary() in src/lib/commission.ts produces. The
  // RATES still come from plans.ts at render time, so the sentence can never
  // drift from what the payment code actually charges - only its wording lives
  // here, because a function in src/lib cannot know the reader's language.

  // =========================================================================
  // TrMembershipPanel  (src/components/TrMembershipPanel.tsx)
  // =========================================================================

  // =========================================================================
  // ShippingSettingsPanel  (src/components/ShippingSettingsPanel.tsx)
  // =========================================================================
  "shipping.title": "Shipping and collection",
  "shipping.collection": "Customer collection",
  "shipping.shipping": "Shipping",
  "shipping.currency": "Currency",
  "shipping.flatRate": "Flat shipping rate",
  "shipping.freeThreshold": "Free shipping threshold (optional)",
  "shipping.countries": "Supported countries",
  "shipping.country.gb": "United Kingdom",
  "shipping.country.tr": "Turkey",
  "shipping.save": "Save shipping settings",
  "shipping.saved": "Shipping settings saved.",
  "shipping.error.saveFailed": "We couldn’t save your settings. Please try again.",

  // =========================================================================
  // SaveCardForm  (src/components/SaveCardForm.tsx)
  // =========================================================================
  "cards.notSignedIn": "Please sign in to manage your saved cards.",
  "cards.notConfigured":
    "Card payments aren’t available right now. Please try again later.",
  "cards.loading": "Loading saved cards…",
  "cards.none": "No saved cards yet.",
  "cards.expires": "Expires {month}/{year}",
  "cards.removeAria": "Remove this card",
  "cards.add": "Add a card",
  "cards.saving": "Saving card…",
  "cards.save": "Save card",
  "cards.mandate":
    "By saving this card you authorise Turkan Abla and the salons you book with to charge it for booking deposits and no-show or late-cancellation fees, as set out in the cancellation policy shown when you book — including charges made when you are not present. You can remove the card at any time.",
  "cards.error.setupFailed": "We couldn’t start card setup. Please try again.",
  "cards.error.notReady": "The card form is still loading. Please wait a moment and try again.",
  "cards.error.saveFailed": "We couldn’t save the card. Please try again.",
  "cards.error.loadFailed": "We couldn’t load your saved cards. Please try again.",
  "cards.error.removeFailed": "We couldn’t remove the card. Please try again.",

  // =========================================================================
  // LocationFields  (src/components/LocationFields.tsx)
  // =========================================================================
  "location.country": "Country",
  "location.townOrCity": "Town or city",
  "location.localArea": "Local area",
  "location.localAreaPlaceholder": "e.g. Camden or Kadıköy",
  "location.localAreaHelp":
    "The neighbourhood or district your customers know you by. It helps people find you in local searches.",
  "location.postcode": "Postcode",

  // =========================================================================
  // LocationPicker  (src/components/LocationPicker.tsx)
  // =========================================================================
  "location.countryGb": "United Kingdom",
  // "Türkiye", not "Turkey": this is the country-picker LABEL, and it has to
  // match src/lib/countries.ts byte for byte - the same two options are shown
  // by LocationFields, ShippingSettingsPanel and the onboarding wizard.
  "location.countryTr": "Turkey",
  "location.city": "City",
  "location.cityPlaceholder": "Start typing your city…",
  // Two whole sentences rather than one with a {country} token: Turkish needs a
  // case suffix on the country name, which a placeholder cannot carry.
  "location.anywhere": "If your town is not listed, type it in. We accept anywhere in the world.",
  "location.area": "Area or district",
  "location.optional": "(optional)",
  "location.areaPlaceholderChoose": "Choose or type your area…",
  "location.areaPlaceholderType": "Type your area…",
  "location.noDistrictList": "We do not have a district list for {city} yet. Type yours, or leave it blank.",
  "location.postcodesTravel": "Postcodes you travel to",
  "location.suggestedDistricts": "Suggested postcode districts",
  "location.suggestedFor": "Suggested for {place}…",
  "location.postcodePlaceholderGb": "e.g. N1, SW1A",
  "location.postcodePlaceholderTr": "e.g. 34349",
  "location.postcodePlaceholderOther": "e.g. {example}",
  "location.removePostcode": "Remove {code}",

  // =========================================================================
  // GoogleBusinessLookup  (src/components/GoogleBusinessLookup.tsx)
  // =========================================================================
  "googleLookup.label": "Find your business on Google",
  "googleLookup.placeholder": "Search for your business name…",
  "googleLookup.using": "Using the Google details for “{name}”. Check and edit anything below.",
  "googleLookup.hint": "Select your listing to fill in your details automatically, or skip this and type them below.",
  "googleLookup.importedHours": "Opening hours were imported from your Google listing. You can change them at any time.",
  "googleLookup.linked": "Linked to your Google Business listing",
  "googleLookup.unlink": "Remove link",
  "googleLookup.ratingPreview": {
    one: "{rating} on Google (1 review)",
    other: "{rating} on Google ({count} reviews)",
  },
  "billing.plan.title": "Your plan",
  "billing.plan.current": "You are on the {plan} plan.",
  "billing.plan.currentInterval": "You are on the {plan} plan, billed {interval}.",
  "billing.plan.monthly": "Monthly",
  "billing.plan.annual": "Annually",
  "billing.plan.intervalMonthly": "monthly",
  "billing.plan.intervalAnnual": "annually",
  "billing.plan.perMonth": "{price} a month",
  "billing.plan.perYear": "{price} a year",
  "billing.plan.choose": "Choose {plan}",
  "billing.plan.switch": "Switch to {plan}",
  "billing.plan.currentBadge": "Current plan",
  "billing.plan.gbpNote": "Plans are billed in GBP. Changing plan is prorated by Stripe; cancel any time from the billing portal.",
  "billing.plan.eurNote": "Your plan fee is billed in GBP. Your own prices, and what your customers pay you, stay in your currency.",
  "billing.plan.changed": "Your plan has been changed. The difference is prorated on your next invoice.",
  "billing.plan.adminAssigned": "Your plan was set up by our team. Contact support to change it.",
  "billing.plan.cancelsOn": "Your plan ends on {date} and you will move to the free {freePlan} plan.",
  "billing.plan.success": "Thank you. Your plan is being activated and will show here within a minute.",
  "billing.plan.trialNote": "Your first {smallPlan} or {bigPlan} plan is free for {months} months. Cancel before then and you pay nothing.",
  "billing.plan.trialing": "You are on your free {plan} trial. Your first payment is on {date}.",
  "billing.legacyMembership": "Your old Turkey membership is still active, so you are on the {bigPlan} plan for as long as it runs. We will be in touch about moving it to the new plans; you do not need to do anything.",
  "location.postcodeInvalidGb": "That doesn’t look like a UK postcode. Use a postcode area such as N1 or a full postcode such as E8 3DL.",
  "location.postcodeInvalidTr": "That doesn’t look like a Turkish postcode. Turkish postcodes have five digits, such as 34349.",
  "location.postcodeInvalidOther": "That doesn’t look like a postcode. Example: {example}",
} as const;

const tr: TrOf<typeof en> = {
  // =========================================================================
  // Ortak
  // =========================================================================
  "auth.signInAgain": "Lütfen tekrar giriş yapın.",

  // =========================================================================
  // Çalışan yönetimi
  // =========================================================================
  "staff.title": "Ekibinizi yönetin",
  "staff.subtitle": "Randevu ve hizmetlerinizin yönetiminde size yardımcı olacak çalışanları davet edin.",
  "staff.countLine": {
    one: "1 çalışan",
    other: "{count} çalışan",
  },
  "staff.allowanceUnlimited": "planınız sınırsız çalışan içerir",
  "staff.placesUsed": "Kullanılan yer: {used}/{limit} (siz dahil)",
  "staff.add": "Çalışan ekle",

  "staff.empty.title": "Henüz çalışanınız yok",
  "staff.empty.body":
    "Randevu kabul eden kişileri davet edin; ekledikçe onları hizmetlere atayabilirsiniz. Tek başınıza çalışıyorsanız bu adımı atlayıp doğrudan hizmetlerinize geçin.",
  "staff.empty.cta": "İlk çalışanınızı ekleyin",

  "staff.col.name": "Ad",
  "staff.col.email": "E-posta",
  "staff.col.role": "Görev",
  "staff.col.status": "Durum",
  "staff.col.actions": "İşlemler",

  "staff.status.active": "Aktif",
  "staff.status.pendingInvite": "Davet edildi — henüz kayıt olmadı",

  "staff.joinedOn": "Katılım: {date}",
  "staff.accountActivated": "Hesap etkinleştirildi",
  "staff.lastLogin": "son giriş: {date}",
  "staff.inviteSentOn": "Davet gönderildi: {date}",
  "staff.invitedOn": "Davet tarihi: {date}",
  "staff.inviteEmailFailedOn": "Davet tarihi: {date}. E-posta gönderilemedi: Daveti yeniden gönder’i kullanın ya da davet bağlantısını kendiniz paylaşın.",
  "staff.waitingToAccept": "Daveti kabul etmesi bekleniyor",

  "staff.sending": "Gönderiliyor…",
  "staff.resendInvite": "Daveti yeniden gönder",
  "staff.editProfile": "Profili düzenle",
  "staff.cancelInvite": "Daveti iptal et",

  "staff.modal.title": "Çalışan ekle",
  "staff.step1": "1. Temel bilgiler",
  "staff.step2": "2. Profil bilgileri (isteğe bağlı)",

  "staff.invite.emailFailedTitle": "Davet oluşturuldu ancak e-posta gönderilemedi.",
  "staff.invite.emailFailedBody":
    "Aşağıdaki davet bağlantısını kopyalayıp {email} adresindeki kişiye kendiniz iletebilirsiniz; örneğin WhatsApp veya mesajla. Bağlantı tamamen aynı şekilde çalışır.",
  "staff.invite.sentTitle": "Davet gönderildi",
  "staff.invite.sentBody":
    "{email} adresine bir e-posta gönderildi. Davet kabul edildiğinde girdiğiniz profil bilgileri otomatik olarak uygulanır; çalışanınız kendi profilini çalışan panelinden tamamlayabilir ya da değiştirebilir.",

  "staff.invite.linkLabel": "Davet bağlantısı",
  "staff.invite.done": "Tamam",

  "staff.field.fullName": "Ad soyad",
  "staff.field.fullNamePlaceholder": "örn. Zeynep Kaya",
  "staff.field.email": "E-posta adresi",
  "staff.field.emailPlaceholder": "örn. zeynep@ornek.com",
  "staff.field.role": "Görev veya unvan",
  "staff.field.rolePlaceholder": "örn. Kıdemli Kuaför",
  "staff.nextProfileDetails": "Sonraki: profil bilgileri",

  "staff.optionalIntro":
    "Buradaki her şey isteğe bağlı. Bu bölümü atlarsanız {name} daveti kabul ettikten sonra kendi profilini doldurabilir.",
  "staff.optionalIntroFallback": "çalışanınız",

  "staff.photo.label": "Profil fotoğrafı",
  "staff.photo.previewAlt": "Profil önizlemesi",
  "staff.photo.change": "Fotoğrafı değiştir",
  "staff.photo.upload": "Fotoğraf yükle",
  "staff.photo.tooLarge": "Lütfen 5 MB’tan küçük bir JPG ya da PNG fotoğraf seçin. Kare bir vesikalık en iyi sonucu verir.",

  "staff.about": "{name} hakkında",
  "staff.aboutFallback": "çalışanınız",
  "staff.bioPlaceholder": "örn. Balyaj ve renk düzeltmede uzman, 8 yıllık deneyim…",

  "staff.servicesLabel": "Verdiği hizmetler",
  "staff.noServices":
    "Kataloğunuzda henüz hizmet yok. Önce Hizmetler sekmesinden hizmetlerinizi ekleyin ya da çalışanınızı sonra atayın.",

  "staff.hoursLabel": "Çalışma günleri ve saatleri",
  "staff.sameAsBusiness": "İşletmenin çalışma saatleriyle aynı",
  "staff.sameAsBusinessHint": "Çalışma saatlerinizi, sonradan yapılan değişiklikler dahil, otomatik olarak izler. Bu kişiye ayrı saatler belirlemek için işareti kaldırın.",
  "staff.hoursInvalid": "Çalışma saatlerini kontrol edin: bitiş saati başlangıç saatinden sonra olmalı.",
  "staff.ownerBookable.label": "Ben de randevu kabul ediyorum",
  "staff.ownerBookable.on": "Müşteriler ekibinizin yanı sıra sizden de randevu alabilir.",
  "staff.ownerBookable.off": "Müşteriler yalnızca çalışanlarınızdan randevu alabilir.",
  "staff.ownerBookable.failed": "Bu ayar kaydedilemedi. Lütfen yeniden deneyin.",
  "staff.hoursTo": "–",
  "staff.dayOff": "İzin günü",

  "staff.sendInvitation": "Daveti gönder",
  "staff.skipAndSend": "Bilgileri atla ve gönder",
  "staff.backToBasics": "‹ Temel bilgilere dön",

  "staff.error.createInvite": "Davet oluşturulamadı. Lütfen tekrar deneyin.",
  "staff.error.resendInvite": "Davet yeniden gönderilemedi. Lütfen tekrar deneyin.",
  "staff.error.saveProfile": "Profil kaydedilemedi. Lütfen tekrar deneyin.",
  "staff.error.removeMember": "Çalışan kaldırılamadı. Lütfen tekrar deneyin.",
  "staff.notice.inviteResent": "Davet tekrar gönderildi.",
  "staff.notice.shareLinkInstead": "E-posta gönderilemedi. Bunun yerine bu bağlantıyı paylaşın: {link}",

  // =========================================================================
  // Müşteri rehberi
  // =========================================================================
  "clients.title": "Müşteri rehberi",
  "clients.add": "Müşteri ekle",
  "clients.searchPlaceholder": "Ada, e-postaya veya telefona göre müşteri arayın…",

  "clients.col.client": "Müşteri",
  "clients.col.contact": "İletişim",
  "clients.col.source": "Kaynak",
  "clients.col.totalSpent": "Toplam harcama",
  "clients.col.actions": "İşlemler",

  "clients.source.online": "Çevrimiçi",
  // "Salondan" broke the glossary (isletme, not salon) on a platform that also
  // serves tattoo studios and trainers. r51: "Randevusuz" read oddly as a
  // badge on a client the owner typed in; "Elle eklendi" says what happened.
  "clients.source.walkIn": "Elle eklendi",
  "clients.source.manual": "Sizin eklediğiniz",
  "clients.source.import": "İçe aktarıldı",
  // NOT "{source} müşterisi": the source label is an adjective in one case and
  // a noun in the other, so a genitive on top of it is ungrammatical either
  // way. A colon takes the whole label as-is, whatever it says.
  "clients.sourceUser": "Müşteri kaynağı: {source}",

  "clients.addedOn": "Eklenme: {date}",
  "clients.viewProfile": "Profili gör",
  "clients.noneMatching": "“{term}” aramasıyla eşleşen müşteri bulunamadı.",
  "clients.noneYet": "Henüz müşteriniz yok. Müşteriler ilk randevularından sonra burada görünür; isterseniz kendiniz de ekleyebilirsiniz.",
  "clients.noneInView": "Bu görünümde müşteri yok.",

  "clients.bookNow": "Randevu oluştur",
  "clients.noEmail": "E-posta yok",
  "clients.noPhone": "Telefon yok",
  "clients.bornOn": "Doğum tarihi: {date}",
  "clients.noBirthday": "Doğum tarihi kaydedilmemiş",
  "clients.joinedOn": "Katılım: {date}",

  "clients.stat.lifetimeSpend": "Toplam harcama",
  "clients.stat.visits": "Ziyaret",
  "clients.stat.cancellations": "İptal",
  "clients.stat.noShows": "Gelmediği randevu",

  "clients.tab.appointments": "Randevular",
  "clients.tab.products": "Satın alımlar",
  "clients.tab.reviews": "Değerlendirmeler",
  "clients.tab.details": "Ayrıntılar",
  "clients.tab.notes": "Notlar",

  "clients.noAppointments": "Randevu bulunamadı.",
  "clients.appointmentWhen": "{date} saat {time}",

  "clients.noPurchases": "Satın alma bulunamadı.",
  "clients.purchasesNeedEmail":
    "Satın alımlar müşterinin hesap e-postasıyla eşleştirilir. Mağaza siparişlerinin bağlanması için bir e-posta adresi ekleyin.",

  "paymentStatus.pending": "Beklemede",
  "paymentStatus.paid": "Ödendi",
  "paymentStatus.failed": "Başarısız",
  "paymentStatus.expired": "Süresi doldu",
  "paymentStatus.not_required": "Gerekmiyor",

  "clients.noReviews": "Henüz değerlendirme bırakılmamış.",
  "clients.reviewsNeedAccount":
    "Bu müşteri çevrimiçi hesabından randevu aldığında değerlendirmeleri burada görünür.",

  "clients.details.tags": "Etiketler",
  "clients.details.noTags": "Etiket eklenmemiş.",
  "clients.details.referredBy": "Öneren",
  "clients.details.marketingConsent": "Pazarlama izni",
  "clients.details.optedIn": "İzin verdi",
  "clients.details.notOptedIn": "İzin vermedi",
  "clients.details.optedInSince": "{date} tarihinden beri",
  "clients.details.allergies": "Alerjiler ve dikkat edilecek noktalar",
  "clients.details.noneRecorded": "Kayıt yok.",
  "clients.details.lastPatchTest": "Son alerji testi",
  "clients.details.emptyValue": "—",

  "clients.field.fullName": "Ad soyad",
  "clients.field.email": "E-posta",
  "clients.field.phone": "Telefon",
  "clients.field.emailNote":
    "Randevu, satın alma ve değerlendirme geçmişi e-posta adresine göre eşleştirilir. Adresi değiştirdiğinizde geçmiş sekmeleri yeniden eşleşir.",
  "clients.field.birthday": "Doğum tarihi",
  "clients.field.tags": "Etiketler (virgülle ayırın)",
  "clients.field.tagsPlaceholder": "örn. VIP, boya müşterisi",
  "clients.field.referredBy": "Öneren",
  "clients.field.referredByPlaceholder": "örn. Ayşe Yılmaz",
  "clients.field.marketingOptIn": "Pazarlama iletilerine izin verdi",
  "clients.field.allergies": "Alerji ve dikkat edilecek noktalar",
  "clients.field.allergiesPlaceholder": "örn. PPD alerjisi var (saç boyası)",
  "clients.field.patchTestDate": "Son alerji testi tarihi",

  "clients.error.nameRequired": "Lütfen müşterinin adını girin.",
  "clients.error.saveFailed": "Bu değişiklik kaydedilemedi. Bağlantınızı kontrol edip tekrar deneyin.",

  "clients.notes.title": "Özel notlar",
  "clients.notes.placeholder": "Özel notlarınızı buraya yazın…",
  "clients.notes.empty": "Bu müşteri için not eklenmemiş.",
  "clients.notes.privacy": "Bu notlar tamamen size özeldir ve müşteriye asla gösterilmez.",

  "clients.addModal.title": "Müşteri ekle",
  "clients.addModal.namePlaceholder": "örn. Ayşe Yılmaz",
  "clients.addModal.emailPlaceholder": "ayse@example.com",
  "clients.addModal.phone": "Telefon numarası",
  "clients.addModal.phonePlaceholder": "+44 7000 000000",
  "clients.addModal.phonePlaceholderTr": "+90 532 123 45 67",
  "clients.addModal.birthday": "Doğum tarihi (isteğe bağlı)",
  "clients.addModal.referredBy": "Öneren (isteğe bağlı)",
  "clients.addModal.submit": "Müşteri profili oluştur",

  // =========================================================================
  // İzinler
  // =========================================================================
  "timeOff.title": "İzinler",
  "timeOff.subtitle":
    "Tatil ve işte olmadığınız günleri kapatın. Müşteriler bu tarihlerde randevu alamaz; bu günler takviminizde müsait değil olarak görünür.",

  "timeOff.kind.annualLeave": "Yıllık izin",
  "timeOff.kind.sick": "Hastalık izni",
  "timeOff.kind.training": "Eğitim",
  "timeOff.kind.other": "Diğer",
  "timeOff.kind.fallback": "İzin",

  "timeOff.error.chooseFirstDay": "Lütfen izne çıkacağınız ilk günü seçin.",
  "timeOff.error.endBeforeStart": "Son gün, ilk günden önce olamaz.",
  "timeOff.error.loadFailed": "İzinleriniz yüklenemedi. Lütfen tekrar deneyin.",
  "timeOff.error.saveFailed": "İzin kaydedilemedi. Lütfen tekrar deneyin.",
  "timeOff.error.cancelFailed": "İzin iptal edilemedi. Lütfen tekrar deneyin.",

  "timeOff.notice.blocked":
    "{start} – {end} tarihleri artık kapalı. Müşteriler bu günlerde randevu alamaz.",
  "timeOff.notice.cancelled": "İzin iptal edildi. O günler yeniden randevuya açık.",

  "timeOff.clashCount": {
    one: "Bu tarih aralığında alınmış 1 randevu var",
    other: "Bu tarih aralığında alınmış {count} randevu var",
  },
  "timeOff.clashBody":
    "Bu randevular izin girilmeden önce alındı ve iptal edilmedi. Yeni bir tarih için lütfen müşterilerle iletişime geçin.",
  "timeOff.clashLine": "{date} saat {time} — {customer} ile {service}",
  "timeOff.clashBodyBefore": "İzin henüz kaydedilmedi. Bu randevular geçerli kalacak: devam ederseniz yeni bir tarih için lütfen müşterilerle iletişime geçin.",
  "timeOff.confirmOverlap": "Yine de izni ekle",
  "timeOff.changeDates": "Tarihleri değiştir",

  "timeOff.field.who": "Kim",
  "timeOff.field.me": "Ben",
  "timeOff.field.firstDay": "İlk gün",
  "timeOff.field.lastDay": "Son gün",
  "timeOff.field.type": "Tür",
  "timeOff.field.note": "Not (isteğe bağlı)",
  "timeOff.field.notePlaceholder": "Bunu yalnızca ekibiniz görür",

  "timeOff.blocking": { one: "1 gün kapatılıyor", other: "{count} gün kapatılıyor" },
  "timeOff.days": { one: "1 gün", other: "{count} gün" },
  "timeOff.range": "{start} → {end}",
  "timeOff.book": "İzin ekle",

  "timeOff.empty.title": "Kayıtlı izin yok",
  "timeOff.empty.body": "Bütün günleriniz normal şekilde randevuya açık.",
  "timeOff.comingUp": "Yaklaşan",
  "timeOff.cancelAria": "Bu izni iptal et",
  "timeOff.past": "Geçmiş ({count})",

  "timeOff.confirm.title": "Bu izin iptal edilsin mi?",
  "timeOff.confirm.message": "{range} yeniden randevuya açılacak.",
  "timeOff.confirm.confirmLabel": "İzni iptal et",
  "timeOff.confirm.cancelLabel": "Kalsın",

  // =========================================================================
  // İşletme profili
  // =========================================================================
  "bizProfile.title": "İşletme profili",
  "bizProfile.subtitle": "Herkese açık işletme profilinizi ve özel hesap bilgilerinizi yönetin.",
  "bizProfile.saveAll": "Tüm değişiklikleri kaydet",
  "bizProfile.saved": "Profiliniz güncellendi.",
  "bizProfile.error.signInAgain": "Profilinizi kaydetmek için tekrar giriş yapın.",
  "bizProfile.error.saveFailed": "İşletme profiliniz kaydedilemedi. Lütfen tekrar deneyin.",
  "bizProfile.error.logoNotImage": "Bu dosya kullanabileceğimiz bir resim değil. PNG, JPEG veya WebP resim seçin.",

  "bizProfile.logo.title": "İşletme logosu",
  "bizProfile.logo.subtitle":
    "Net, kare bir logo kullanın. Önerilen boyut 512 × 512 pikseldir. Kenarlarda boşluk bırakın ve küçük yazılardan kaçının. Müşteriler logonuzu profilinizde ve alışveriş makbuzlarında görür.",
  "bizProfile.logo.alt": "İşletme logosu",
  "bizProfile.logo.upload": "Yükle",
  "bizProfile.logo.hint": "Kendi logonuzu yüklemek için görselin üzerine tıklayın.",
  "bizProfile.logo.size": "Önerilen boyut: 512 × 512 piksel.",

  "bizProfile.cover.title": "Kapak görseli",
  "bizProfile.cover.subtitle":
    "Herkese açık işletme profilinizin üst bölümünde görünecek görseli seçin.",
  "bizProfile.cover.optionAlt": "Kapak görseli seçeneği {number}",
  "bizProfile.cover.selected": "Seçili",

  "bizProfile.public.title": "Herkese açık bilgiler",
  "bizProfile.field.businessName": "İşletme adı",
  "bizProfile.field.primaryCategory": "Ana kategori",
  "bizProfile.field.otherCategory": "Diğer (özel)",
  "bizProfile.field.newCategoryPlaceholder": "Yeni kategori adı",
  "bizProfile.field.otherCategoryLabel": "İşletmeniz ne yapıyor?",
  "bizProfile.field.otherCategoryPlaceholder": "Örneğin: kına sanatçısı",
  "bizProfile.field.otherCategoryHelp": "Sayfanızda ve müşteri aramalarında görünür. 2–60 karakter kullanın.",
  "bizProfile.error.otherCategory": "İşletmenizin ne yaptığını 2–60 karakterle yazın.",
  "bizProfile.field.secondaryCategories": "İkincil kategoriler (en fazla 3)",
  "bizProfile.field.selectedCount": "{count}/3 seçildi",
  "bizProfile.field.customCategoryPlaceholder": "+ Özel kategori",
  "bizProfile.field.publicPhone": "Herkese açık telefon",
  "bizProfile.field.website": "Web sitesi",
  "bizProfile.field.fullAddress": "Açık adres",
  "bizProfile.field.description": "İşletme açıklaması",

  "bizProfile.hours.title": "Çalışma saatleri",
  "bizProfile.hours.closed": "Kapalı",
  "bizProfile.hours.to": "–",
  "bizProfile.hours.opensAria": "{day} açılış saati",
  "bizProfile.hours.closesAria": "{day} kapanış saati",
  "bizProfile.hours.invalidDay": "Kapanış saati açılış saatinden sonra olmalı. Geç saatler için en geç 23:59 girin.",
  "bizProfile.error.phoneInvalid": "Bu telefon numarası doğru görünmüyor. Numarayı kontrol edin ya da ülke koduyla başlayın, örneğin +90 532 123 45 67.",
  "bizProfile.error.websiteInvalid": "Bu bir web sitesi adresi gibi görünmüyor. Örnek: www.salonunuz.com",
  "bizProfile.error.businessName": "İşletmenizin adını girin.",
  "bizProfile.offPeak.startAria": "Sakin saat başlangıcı",
  "bizProfile.offPeak.endAria": "Sakin saat bitişi",

  "bizProfile.offPeak.title": "Sakin saat indirimleri",
  "bizProfile.offPeak.subtitle":
    "Takviminizi doldurmak için sakin saatlerdeki randevulara otomatik indirim uygulayın. İndirim randevu alınırken uygulanır; tek tek saatleri yönetmeniz gerekmez.",
  "bizProfile.offPeak.labelPlaceholder": "örn. Hafta içi sabahları",
  "bizProfile.offPeak.percentOff": "% indirim",
  "bizProfile.offPeak.add": "Sakin saat indirimi ekle",
  "bizProfile.offPeak.removeAria": "Bu sakin saat indirimini kaldır",

  "bizProfile.referral.title": "Bir işletme önerin",
  "bizProfile.referral.intro": "Bağlantınızı diğer güzellik işletmeleriyle paylaşın.",
  "bizProfile.referral.joined": {
    one: "Bağlantınız üzerinden şu ana kadar 1 işletme katıldı.",
    other: "Bağlantınız üzerinden şu ana kadar {count} işletme katıldı.",
  },
  "bizProfile.referral.none": "Önerdiğiniz işletmeler burada takip edilir.",

  "bizProfile.socials.title": "Sosyal medya",
  "bizProfile.socials.subtitle":
    "Müşterilerinizin sizi takip edebilmesi için sosyal medya hesaplarınızı ekleyin.",
  "bizProfile.socials.custom": "Diğer…",
  "bizProfile.socials.platformNamePlaceholder": "Platform adı",
  "bizProfile.socials.handlePlaceholder": "@kullaniciadi",
  "bizProfile.socials.urlPlaceholder": "Bağlantı veya kullanıcı adı",
  "bizProfile.socials.add": "Sosyal medya bağlantısı ekle",
  "bizProfile.socials.removeAria": "Bu sosyal medya bağlantısını kaldır",
  "bizProfile.socials.invalid": "Bu geçerli bir {platform} profili değil. @isletmeniz gibi bir kullanıcı adı ya da profilinizin tam bağlantısını girin.",
  "bizProfile.socials.invalidCustom": "Tam bir web adresi girin, örneğin https://example.com/isletmeniz.",
  "bizProfile.socials.linkedinUrl": "LinkedIn için tam bağlantı gerekir, örneğin https://www.linkedin.com/company/isletmeniz.",

  "bizProfile.owner.title": "Hesap sahibi bilgileri",
  "bizProfile.owner.subtitle": "Bu bilgiler kayıt sırasında alınır ve gizli tutulur. Müşterilere hiçbir zaman gösterilmez.",
  "bizProfile.owner.firstName": "Ad",
  "bizProfile.owner.lastName": "Soyad",
  "bizProfile.owner.email": "Hesap e-postası",
  "bizProfile.owner.mobile": "Cep telefonu numarası",

  "bizProfile.policies.title": "Randevu kuralları",
  "bizProfile.policies.rescheduleWindow": "İptal veya erteleme için bildirim süresi (gün)",
  "bizProfile.policies.rescheduleHelp":
    "Müşteriler randevuyu bu kadar gün öncesine kadar iptal edebilir veya erteleyebilir. 0, her zaman demektir. Burada değiştirirseniz kurulumdaki seçiminizin yerine geçer.",
  "bizProfile.policies.depositTerms": "Varsayılan kapora koşulları",
  "bizProfile.policies.depositHelp":
    "Tek tek hizmetlere kapora şartı eklediğinizde bu metin sizin için hazır gelir.",
  "bizProfile.policies.depositPlaceholder":
    "Bu hizmet için randevu alarak, randevuyu alırken kapora ödemeyi kabul edersiniz. Randevunuza 48 saatten az kala iptal etmeniz hâlinde kapora iade edilmez. Kalan tutar randevu günü ödenir…",

  // =========================================================================
  // Faturalandırma ve kullanım
  // =========================================================================
  "billing.title": "Faturalandırma ve kullanım",
  "billing.subtitle": "Planınız ekibinizi ve fırsatlarınızı kapsar; SMS hatırlatmaları kullanıma sunulduğunda (yakında) her ay belirli sayıda SMS hatırlatmasını da kapsayacak. Yalnızca satın almayı seçtiğiniz SMS kredileri, pazarlama mesajları ve isteğe bağlı öne çıkarmalar için ek ödeme yaparsınız. Hiçbir randevudan komisyon alınmaz.",
  "billing.loading": "Kullanımınız yükleniyor…",
  // Turkey: the flat membership block at the top of the billing panel.

  "billing.seats.title": "Çalışanlar",
  "billing.seats.allowance": "{plan} planınıza dahil {limit} kişiden {used} tanesi kullanımda",
  "billing.seats.unlimited": "{plan} planınızda sınırsız çalışan",
  "billing.seats.noCharge": "Çalışanlar için ek ücret yoktur.",

  "billing.sms.title": "SMS hatırlatmaları (yakında)",
  "billing.sms.included": "{plan} planınıza dahil {included} mesajdan bu ay {remaining} tanesi kaldı",
  "billing.sms.notIncluded":
    "{plan} planı SMS hatırlatmaları (yakında) içermez. Kullanıma sunulduğunda bunlardan yararlanmak için planınızı yükseltin.",
  "billing.sms.noneNoPlan": "E-posta hatırlatmaları her zaman ücretsizdir.",
  "billing.sms.none":
    "Ek SMS krediniz yok. Bu ayın dahil mesajları bittiğinde, siz kredi alana kadar hatırlatmalar duraklar.",
  "billing.sms.some":
    "Ayrıca {credits} ek SMS krediniz var. Önce dahil mesajlar harcanır ve bunlar sonraki aya devretmez; satın alınan kredilerin ise süresi dolmaz. E-posta hatırlatmaları her zaman ücretsizdir.",
  "billing.sms.topUp": "SMS kredisi yükleyin",
  "billing.sms.perText": "Mesaj başına {pence}p",
  "billing.sms.buy": "Kredi satın al",

  "billing.managePortal": "Ödeme yöntemini ve faturaları yönet",

  "billing.commission.title": "Komisyon yok. Hiçbir zaman.",
  "billing.commission.body": "Hangi planda olursanız olun, randevu nereden gelirse gelsin müşterilerinizin ödemelerinden hiçbir pay almıyoruz. Kartla yapılan ödemeler doğrudan kendi Stripe hesabınıza geçer; nakit ödemeyi müşteri salonunuzda size yapar. Stripe’ın kendi kart işlem ücretleri sizinle Stripe arasındadır.",

  "billing.error.summary": "Faturalandırma özetiniz yüklenemedi. Lütfen tekrar deneyin.",
  "billing.error.checkout": "Ödeme başlatılamadı. Lütfen tekrar deneyin.",
  "billing.error.portal": "Faturalandırma portalı açılamadı. Lütfen tekrar deneyin.",

  "smsPack.500": "500 mesaj",
  "smsPack.2000": "2.000 mesaj",
  "smsPack.5000": "5.000 mesaj",

  // =========================================================================
  // Ödemeler (Stripe)
  // =========================================================================

  // =========================================================================
  // Türkiye üyeliği
  // =========================================================================

  // =========================================================================
  // Kargo ve teslim
  // =========================================================================
  "shipping.title": "Kargo ve işletmeden teslim",
  "shipping.collection": "İşletmeden teslim",
  "shipping.shipping": "Kargo",
  "shipping.currency": "Para birimi",
  "shipping.flatRate": "Sabit kargo ücreti",
  "shipping.freeThreshold": "Ücretsiz kargo alt sınırı (isteğe bağlı)",
  "shipping.countries": "Desteklenen ülkeler",
  "shipping.country.gb": "Birleşik Krallık",
  "shipping.country.tr": "Türkiye",
  "shipping.save": "Kargo ayarlarını kaydet",
  "shipping.saved": "Kargo ayarları kaydedildi.",
  "shipping.error.saveFailed": "Ayarlarınız kaydedilemedi. Lütfen tekrar deneyin.",

  // =========================================================================
  // Kayıtlı kartlar
  // =========================================================================
  "cards.notSignedIn": "Kayıtlı kartlarınızı yönetmek için lütfen giriş yapın.",
  "cards.notConfigured":
    "Kartla ödeme şu anda kullanılamıyor. Lütfen daha sonra tekrar deneyin.",
  "cards.loading": "Kayıtlı kartlar yükleniyor…",
  "cards.none": "Henüz kayıtlı kart yok.",
  "cards.expires": "Son kullanma: {month}/{year}",
  "cards.removeAria": "Bu kartı kaldır",
  "cards.add": "Kart ekle",
  "cards.saving": "Kart kaydediliyor…",
  "cards.save": "Kartı kaydet",
  "cards.mandate":
    "Bu kartı kaydederek, Turkan Abla ve randevu aldığınız salonların, randevu sırasında gösterilen iptal politikasında belirtildiği şekilde kapora ile randevuya gelmeme veya geç iptal ücretlerini — siz işlem başında olmasanız dahi — bu karttan tahsil etmesine izin vermiş olursunuz. Kartı istediğiniz zaman kaldırabilirsiniz.",
  "cards.error.setupFailed": "Kart kaydı başlatılamadı. Lütfen tekrar deneyin.",
  "cards.error.notReady": "Kart formu hâlâ yükleniyor. Lütfen biraz bekleyip tekrar deneyin.",
  "cards.error.saveFailed": "Kart kaydedilemedi. Lütfen tekrar deneyin.",
  "cards.error.loadFailed": "Kayıtlı kartlarınız yüklenemedi. Lütfen tekrar deneyin.",
  "cards.error.removeFailed": "Kart kaldırılamadı. Lütfen tekrar deneyin.",

  // =========================================================================
  // Konum alanları
  // =========================================================================
  "location.country": "Ülke",
  "location.townOrCity": "Şehir",
  "location.localArea": "Semt",
  "location.localAreaPlaceholder": "örn. Camden ya da Kadıköy",
  "location.localAreaHelp":
    "Müşterilerinizin sizi bildiği mahalle ya da semt. Yerel aramalarda insanların sizi bulmasını kolaylaştırır.",
  "location.postcode": "Posta kodu",

  "location.countryGb": "Birleşik Krallık",
  "location.countryTr": "Türkiye",
  "location.city": "Şehir",
  "location.cityPlaceholder": "Şehrinizi yazmaya başlayın…",
  "location.anywhere": "Şehriniz listede yoksa doğrudan yazın. Dünyanın her yerini kabul ediyoruz.",
  "location.area": "Semt veya bölge",
  "location.optional": "(isteğe bağlı)",
  "location.areaPlaceholderChoose": "Semtinizi seçin ya da yazın…",
  "location.areaPlaceholderType": "Semtinizi yazın…",
  "location.noDistrictList":
    "{city} için henüz bir semt listemiz yok. Kendi semtinizi yazın ya da boş bırakın.",
  "location.postcodesTravel": "Gittiğiniz posta kodları",
  "location.suggestedDistricts": "Önerilen posta kodu bölgeleri",
  "location.suggestedFor": "{place} için öneriler…",
  "location.postcodePlaceholderGb": "örn. N1, SW1A",
  "location.postcodePlaceholderTr": "örn. 34349",
  "location.postcodePlaceholderOther": "örn. {example}",
  "location.removePostcode": "{code} kodunu kaldır",

  // =========================================================================
  // Google işletme araması
  // =========================================================================
  "googleLookup.label": "İşletmenizi Google’da bulun",
  "googleLookup.placeholder": "İşletmenizin adını arayın…",
  "googleLookup.using": "“{name}” için Google bilgileri kullanılıyor. Aşağıdaki alanları kontrol edip düzenleyebilirsiniz.",
  "googleLookup.hint": "Bilgilerinizin otomatik dolması için Google’daki işletmenizi seçin ya da bu adımı atlayıp aşağıya kendiniz yazın.",
  "googleLookup.importedHours":
    "Çalışma saatleri Google kaydınızdan alındı; dilediğiniz zaman düzenleyebilirsiniz.",
  "googleLookup.linked": "Google İşletme kaydınıza bağlı",
  "googleLookup.unlink": "Bağlantıyı kaldır",
  "googleLookup.ratingPreview": {
    one: "Google’da {rating} (1 değerlendirme)",
    other: "Google’da {rating} ({count} değerlendirme)",
  },
  "billing.plan.title": "Planınız",
  "billing.plan.current": "{plan} planındasınız.",
  "billing.plan.currentInterval": "{plan} planındasınız, {interval} faturalandırılıyor.",
  "billing.plan.monthly": "Aylık",
  "billing.plan.annual": "Yıllık",
  "billing.plan.intervalMonthly": "aylık",
  "billing.plan.intervalAnnual": "yıllık",
  "billing.plan.perMonth": "Aylık {price}",
  "billing.plan.perYear": "Yıllık {price}",
  "billing.plan.choose": "{plan} planını seç",
  "billing.plan.switch": "{plan} planına geç",
  "billing.plan.currentBadge": "Mevcut plan",
  "billing.plan.gbpNote": "Planlar GBP olarak faturalandırılır. Plan değişikliği Stripe tarafından orantılı hesaplanır; faturalandırma portalından istediğiniz zaman iptal edebilirsiniz.",
  "billing.plan.eurNote": "Plan ücretiniz sterlin (GBP) olarak faturalandırılır. Kendi fiyatlarınız ve müşterilerinizin size yaptığı ödemeler kendi para biriminizde kalır.",
  "billing.plan.changed": "Planınız değiştirildi. Fark bir sonraki faturanıza orantılı olarak yansıtılır.",
  "billing.plan.adminAssigned": "Planınız ekibimiz tarafından ayarlandı. Değiştirmek için destek ekibiyle iletişime geçin.",
  "billing.plan.cancelsOn": "Planınız {date} tarihinde sona erecek ve ücretsiz {freePlan} planına geçeceksiniz.",
  "billing.plan.success": "Teşekkürler. Planınız etkinleştiriliyor ve bir dakika içinde burada görünecek.",
  "billing.plan.trialNote": "İlk {smallPlan} veya {bigPlan} planınız {months} ay ücretsizdir. Bu süre bitmeden iptal ederseniz hiçbir ücret ödemezsiniz.",
  "billing.plan.trialing": "Ücretsiz {plan} denemenizdesiniz. İlk ödemeniz {date} tarihinde alınır.",
  "billing.legacyMembership": "Eski Türkiye üyeliğiniz hâlâ etkin olduğundan, üyelik sürdüğü sürece {bigPlan} plandasınız. Yeni planlara geçiş için sizinle iletişime geçeceğiz; sizin bir şey yapmanıza gerek yok.",
  "location.postcodeInvalidGb": "Bu, Birleşik Krallık posta koduna benzemiyor. N1 gibi bir posta kodu bölgesi ya da E8 3DL gibi tam bir posta kodu yazın.",
  "location.postcodeInvalidTr": "Bu, Türkiye posta koduna benzemiyor. Türkiye’deki posta kodları 34349 gibi beş rakamdan oluşur.",
  "location.postcodeInvalidOther": "Bu geçerli bir posta kodu gibi görünmüyor. Örnek: {example}",
};

export const peopleMessages: Messages<typeof en> = { en, tr };

/**
 * The five client-segment label keys as a literal union.
 *
 * `SEGMENT_LABEL_KEYS` in src/lib/clientSegments.ts is typed
 * `Record<ClientSegment, string>`, and a plain `string` is not assignable to
 * `keyof D & string` at a `t(...)` call site. The keys themselves belong to the
 * `validation` namespace; this union only re-states their shape so the lookup
 * type-checks without duplicating a single Turkish word.
 */
export type SegmentLabelKey =
  | "segment.new"
  | "segment.loyal"
  | "segment.lapsed"
  | "segment.highSpender"
  | "segment.birthdaySoon";

/** Payment-status label keys, as a literal union. The VALUES stay English. */
export type PaymentStatusLabelKey = Extract<keyof typeof en, `paymentStatus.${string}`>;
