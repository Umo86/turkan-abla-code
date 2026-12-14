/**
 * The public marketing site and the legal pages.
 *
 * Covers everything a signed-out visitor can read: the customer pages
 * (/features, /services, /salons, /professionals, /gift-cards, /offers), the
 * business pages (/business, /business/features, /pricing), the company pages
 * (/about, /blog, /contact, /how-it-works, /sitemap, /help) and the two legal
 * documents (/privacy, /terms).
 *
 * Every price, commission rate, booking cap, staff cap and offer allowance is a
 * PLACEHOLDER. The call site fills it from src/lib/plans.ts, so a plan change is
 * one edit in the plan map and never a hunt through translated prose - which is
 * exactly how "no monthly fee, 12% commission" survived in nine places while the
 * code charged something else entirely.
 *
 * The industry and feature landing pages carry their own English/Turkish
 * records next to the content, in src/lib/marketing/*.ts.
 *
 * REGISTER: polished and warm - the voice of a good hotel or a private clinic.
 * Courteous, precise, calm. No exclamation marks, no emoji, no "pamper" or
 * "treat yourself", and no rhetorical openers ("Ready to get started?") - state
 * the action instead. Where enthusiasm is deleted, useful information takes its
 * place rather than a shorter empty sentence. The legal sections read more
 * formally than the rest, but not one obligation, right or disclosure differs
 * from the text they replaced.
 *
 * Read the style rules in ../t.ts before adding a Turkish value.
 */

import type { Messages, TrOf } from "../t.ts";

const en = {
  // -------------------------------------------------------------------------
  // Shared marketing chrome (MarketingShell, StaticPage, PlanCard)
  // -------------------------------------------------------------------------
  "shell.startFree": "Start free",
  "shell.seePricing": "See pricing",
  "shell.comparePlans": "Compare plans",
  "shell.faqTitle": "Frequently asked questions",
  "shell.testimonialsTitle": "What beauty professionals say",
  "shell.whatsIncluded": "What’s included",
  "shell.relatedFeatures": "Related features",
  "shell.featureCtaSub": "Free to start. No card required.",

  "staticPage.lastUpdated": "Last updated: {date}",
  "staticPage.contents": "Contents",
  "staticPage.questionsPrefix": "If you have a question,",
  "staticPage.questionsLink": "get in touch",
  "staticPage.questionsSuffix": "and our team will be happy to help.",
  "staticPage.turkishNotice":
    "This Turkish translation is provided for information only. The legally binding version of this document is the English text.",

  "planCard.mostPopular": "Most popular",
  "planCard.yourPlan": "Your plan",

  // -------------------------------------------------------------------------
  // CompetitorComparison - rendered on the home page, /features and
  // /business/features
  // -------------------------------------------------------------------------
  "competitor.heading": "How we compare",
  "competitor.intro": "Start free, move to a flat monthly price as you grow, and never pay commission on any booking. Below, you can compare Turkan Abla with two well-known alternatives.",
  "competitor.bestValue": "Best value",
  "competitor.showAll": "Show the full comparison",
  "competitor.cell.yes": "Included",
  "competitor.cell.no": "Not included",
  "competitor.disclaimer":
    "Comparison based on publicly available UK information as of November 2026; competitor features and pricing change and vary by region, so please check their current terms. Treatwell prices are shown excluding VAT, as Treatwell publishes them. Fresha and Treatwell are trademarks of their respective owners and are not affiliated with Turkan Abla.",


  "competitor.row.price.label": "Monthly price",
  "competitor.row.price.ta":
    "Free on {freePlan}, or {smallMonthly} a month on {smallPlan} and {bigMonthly} on {bigPlan} — your team is included",
  "competitor.row.price.fresha":
    "£14.95 a month (Independent, 1 bookable person) or £9.95 a month per bookable team member",
  "competitor.row.price.treatwell":
    "Connect Freelancer £9.99, Connect Advanced £24.99 or Expert £59 a month (ex VAT)",

  "competitor.row.freePlan.label": "Free plan",
  "competitor.row.freePlan.ta":
    "Yes — {freePlan}: {freeBookings} bookings a month, up to {freeStaff} team members, no card and no time limit",
  "competitor.row.freePlan.fresha": "No — the free plan has been withdrawn",
  "competitor.row.freePlan.treatwell": "No — a subscription is now required",

  "competitor.row.newClient.label": "Fee on a new marketplace client",
  "competitor.row.newClient.ta": "No commission, on any plan",
  "competitor.row.newClient.fresha": "20% one-time fee on each new marketplace client (minimum £4)",
  "competitor.row.newClient.treatwell": "35% + VAT commission on the client’s first marketplace booking",

  "competitor.row.repeat.label": "Returning marketplace clients",
  "competitor.row.repeat.ta": "No commission",
  "competitor.row.repeat.fresha": "No further new-client fee",
  "competitor.row.repeat.treatwell": "0% commission on repeat bookings",

  "competitor.row.card.label": "Card processing",
  "competitor.row.card.ta": "Paid to your own Stripe account at Stripe’s standard rates; we add nothing",
  "competitor.row.card.fresha": "From 1.2% + 20p",
  "competitor.row.card.treatwell": "Not compared here — check Treatwell’s terms",

  "competitor.row.ownLink.label": "Bookings from your own link or widget",
  "competitor.row.ownLink.ta": "No commission",
  "competitor.row.ownLink.fresha": "Payment processing fees still apply",
  "competitor.row.ownLink.treatwell": "Reduced or no commission via own-channel widget",

  "competitor.row.cash.label": "Cash and in-salon appointments",
  "competitor.row.cash.ta": "Never any commission",
  "competitor.row.cash.fresha": "No marketplace fee; POS features may carry costs",
  "competitor.row.cash.treatwell": "Commission can still apply to marketplace-acquired clients",

  "competitor.row.core.label": "Online booking, calendar and team schedules",
  "competitor.row.emailReminders.label": "Email reminders included free",

  "competitor.row.sms.label": "SMS reminders (coming soon)",
  "competitor.row.sms.ta": "Coming soon on {smallPlan} and {bigPlan}",
  "competitor.row.sms.fresha": "Paid per message",
  "competitor.row.sms.treatwell": "Included in subscription",

  "competitor.row.giftCards.label": "Gift cards, offers and loyalty points",

  "competitor.row.community.label": "Turkish and English speaking community",
  "competitor.row.community.ta": "Built around Turkish-speaking beauty professionals, wherever they work",

  "competitor.row.verified.label": "Verified reviews only",
  "competitor.row.verified.ta": "Reviews only from completed bookings",


  // -------------------------------------------------------------------------
  // Industry landing page renderer (/business/*-software)
  // -------------------------------------------------------------------------
  "industry.eyebrow": "Software for {industry}",
  "industry.builtFor": "Built for the way {industry} work",
  "industry.screenshot": "Turkan Abla dashboard for {industry}",
  "industry.howItWorks": "How it works",
  "industry.everything": "Everything you need, included",
  "industry.ctaSub": "Start free with {count} bookings a month. No commission on any booking.",

  // -------------------------------------------------------------------------
  // /about
  // -------------------------------------------------------------------------
  "about.metaTitle": "About | Turkan Abla",
  "about.metaDescription":
    "Learn about Turkan Abla: find Turkish-speaking beauty professionals anywhere, and book them in a few taps.",
  "about.eyebrow": "Our story",
  "about.title": "About Turkan Abla",
  "about.intro":
    "We are building a place to find Turkish-speaking beauty professionals anywhere and book them easily, and giving those professionals the tools to grow their business.",
  "about.mission.title": "Our mission",
  "about.mission.p1":
    "Turkan Abla is built for Turkish- and English-speaking beauty professionals, wherever they work. Turkish-speaking professionals anywhere can get booked. Customers can easily find and book someone who understands them.",
  "about.mission.p2":
    "We believe in fair fees: customers pay exactly the price they see, with no booking fee, and businesses always know what they will pay before they pay it. It is a community-first marketplace, built with and for the professionals and customers who use it every day.",
  "about.what.title": "What we do",
  "about.what.body": "Turkan Abla is a marketplace for customers and businesses. Customers can easily find, compare and book beauty and wellness services near them. Salons and independent professionals get tools for bookings, their team and marketing, and an online shop. Businesses pay for the software, and there is a free plan. We never take commission on their bookings.",
  "about.why.title": "Why we exist",
  "about.why.body":
    "Booking a beauty appointment should feel as considered as the treatment itself. Many excellent local professionals are hard to find and harder to book. We bring them online, and we help customers book with confidence through clear pricing and reviews from real customers.",
  "about.standards.title": "Our standards",
  "about.standards.body":
    "We check every professional before their profile goes live. We care about quality more than numbers, so you can book with trust.",
  "about.cta.title": "Two ways to begin",
  "about.cta.body":
    "Whether you’re booking your next appointment or running the business behind it, Turkan Abla is built for both.",
  "about.cta.find": "Find an appointment",
  "about.cta.list": "List your business free",

  // -------------------------------------------------------------------------
  // /blog
  // -------------------------------------------------------------------------
  "blog.metaTitle": "Blog | Turkan Abla",
  "blog.metaDescription": "Beauty, wellness and business tips from the Turkan Abla team.",
  "blog.eyebrow": "Journal",
  "blog.title": "The Turkan Abla Blog",
  "blog.intro": "Trends, treatment guides and tips for customers, plus growth advice for beauty businesses.",
  "blog.comingSoon.title": "Coming soon",
  "blog.comingSoon.body": "We’re putting together stories, guides and expert advice. In the meantime:",
  "blog.comingSoon.venues": "Discover salons near you",
  "blog.comingSoon.offers": "Browse the latest special offers",

  // -------------------------------------------------------------------------
  // /contact
  // -------------------------------------------------------------------------
  "contact.metaTitle": "Contact | Turkan Abla",
  "contact.metaDescription":
    "Get in touch with the Turkan Abla team for support, partnerships or press enquiries.",
  "contact.eyebrow": "We’re here to help",
  "contact.title": "Contact us",
  "contact.intro":
    "Whether you’re a customer with a question about a booking or a business hoping to work with us, we would be glad to hear from you.",
  "contact.general.title": "General and support",
  "contact.business.title": "Business and partnerships",
  "contact.response.title": "Response times",
  "contact.response.body": "We aim to respond to all enquiries within one business day, Monday to Friday.",

  // -------------------------------------------------------------------------
  // /help
  // -------------------------------------------------------------------------
  "help.metaTitle": "Help and support | Turkan Abla",
  "help.metaDescription":
    "Answers to common questions about booking, payments, and using Turkan Abla as a customer or business.",
  "help.eyebrow": "Help centre",
  "help.title": "Help and support",
  "help.intro":
    "Answers to the most common questions are below. If you need anything else, just send us a message.",

  "help.faq.book.q": "How do I book an appointment?",
  "help.faq.book.a":
    "Find a professional through Discover or Search, open their profile, choose a service and an available time, and confirm. You’ll receive a confirmation by email.",
  "help.faq.account.q": "Do I need an account to book?",
  "help.faq.account.a":
    "Yes. A free customer account lets you manage your bookings, save your details and leave a review after your visit.",
  "help.faq.cancel.q": "Can I cancel or reschedule?",
  "help.faq.cancel.a":
    "Open My Bookings in your customer dashboard to see your upcoming appointments. From there you can cancel or reschedule. Each business sets its own notice period, and you see it when you book.",
  "help.faq.payments.q": "How do payments work?",
  "help.faq.payments.a":
    "There are no booking fees. You pay the price shown, online or in person at the business.",
  "help.faq.klarna.q": "Can I pay with Klarna?",
  "help.faq.klarna.a": "Not at the moment. When a business asks you to pay a deposit or the full price as you book, you pay by card, straight to the business’s own Stripe account. Offers, gift cards and shop orders use Stripe’s own checkout page, which decides which payment methods it shows.",
  "help.faq.giftCards.q": "How do gift cards work?",
  "help.faq.giftCards.a":
    "Buy a gift card on a business’s page. It is valid for 365 days. Show the code at the business, or enter it when you pay in its online shop. You can spend it in parts until the balance runs out. Gift cards cannot be used to pay for a booking on the site yet.",
  "help.faq.review.q": "Can I leave a review?",
  "help.faq.review.a":
    "Yes, but only after a completed booking — this keeps reviews genuine and helpful for other customers.",
  "help.faq.offers.q": "How do special offers work?",
  "help.faq.offers.a":
    "Businesses publish limited-time deals on our Offers page. Open a deal to see the details, savings and expiry, then book directly with the salon.",
  "help.faq.join.q": "How do businesses join Turkan Abla?",
  "help.faq.join.a": "Any beauty or wellness business can sign up free from the business sign-in page. The free {freePlan} plan covers {freeBookings} bookings a month and up to {freeStaff} team members, with no card and no time limit. {smallPlan} is {smallMonthly} a month for unlimited bookings, an online shop and SMS reminders (coming soon); {bigPlan} is {bigMonthly} a month for unlimited team members and offers. Your first paid plan is free for {trialMonths} months. There is no commission on any plan.",
  "help.faq.staff.q": "Can a business add team member accounts?",
  "help.faq.staff.a":
    "Yes. {freePlan} and {smallPlan} include up to {freeStaff} team members with their own logins, and {bigPlan} is unlimited, so each team member can manage their own diary.",
  "help.faq.support.q": "How do I contact support?",
  "help.faq.support.a":
    "Email support@turkanabla.com or use our contact page, and we’ll reply within one business day.",

  "help.jobs.title": "Customer job requests",
  "help.jobs.customers.title": "Posting a job",
  "help.jobs.customers.p1":
    "Not sure who to book? Post a job from your account: pick the service, say what you want, when (a date and time of day, or “I’m flexible”) and where, and add a budget or up to three inspiration photos if you like. Posting is free.",
  "help.jobs.customers.p2":
    "Businesses near you on the {smallPlan} and {bigPlan} plans that offer that service can send a quote: a price, a proposed date and time and a short message. They see your request, but not your name or contact details. We email you when a new quote arrives.",
  "help.jobs.customers.p3":
    "Accept the quote you like and it becomes a normal booking, with the usual confirmation and reminders. If the business takes a deposit online, you pay it when you accept. You can decline quotes or close the job at any time. A job closes on its own after {days} days, or once the day you wanted has passed.",
  "help.jobs.customers.link": "Post a job",
  "help.jobs.business.title": "Sending quotes on jobs",
  "help.jobs.business.p1":
    "Customer job requests are part of the {smallPlan} and {bigPlan} plans. Open the Customer jobs tab in your dashboard to see open jobs in your city for the services you offer. {smallPlan} includes {smallBids} quotes a month; {bigPlan} has unlimited quotes. The {freePlan} plan does not include job requests.",
  "help.jobs.business.p2":
    "Send one quote per job: your price, a date and time, and a short message. You can edit or withdraw it while the job is open; every job you quote on counts once towards your monthly limit, even if you withdraw. Only the business owner can send quotes.",
  "help.jobs.business.p3": "When a customer accepts, it becomes a booking in your calendar with their details. There is no commission on it. Other businesses’ prices are never shown to you, only how many quotes a job has.",
  "help.crm.title": "Email and SMS marketing",
  "help.crm.p1":
    "Every business on Turkan Abla has a client manager (CRM) in the dashboard. It keeps client profiles with visits, spend, notes and tags. You can import a CSV file, group clients, send email and SMS campaigns, and set automatic messages for birthdays, clients you have not seen for a while and review requests.",
  "help.crm.p2":
    "Messages are paid for with prepaid credits: email packs from {emailPack} for {emailCount} emails, SMS from {smsPerText}p a text (a long text can use more than one credit). {smallPlan} includes {small} free emails a month and {bigPlan} {big}, used before your credits. When your credits run out, sending stops. You are never charged extra.",
  "help.crm.consent.title": "Consent, in plain words",
  "help.crm.consent.p1":
    "You may only send marketing to clients who agreed to hear from you, separately for email and for SMS. Record that agreement on the client’s card, or tick the confirmation when you import a list that includes consent columns. Clients without consent are imported, but they never receive campaigns.",
  "help.crm.consent.p2":
    "Every email has an unsubscribe link and every text has an opt-out link. Opt-outs work immediately and only for your business, and nobody can re-subscribe a client who opted out. Texts are never sent between 21:00 and 08:00.",
  "help.crm.consent.p3":
    "Marketing texts go to UK and EU mobile numbers only. Turkish (+90) numbers are left out, because commercial messages to Turkey must be registered on İYS (İleti Yönetim Sistemi) under the sending business’s own account. Quiet hours are the client’s local time.",
  "help.crm.consent.p4":
    "Emails are sent as “Your business via Turkan Abla” from our marketing address, with replies going to your own email.",
  "help.payments.title": "Payments",
  "help.payments.body": "Payments are processed securely. Card details are handled by Stripe and are never stored on our servers. Depending on the business, you pay by card when you book, or in person at your appointment. When you pay by card, the payment goes straight to the business’s own Stripe account. There is never a booking fee, so you pay exactly the price shown. Any deposit or cancellation terms are shown before you confirm.",
  "help.gettingPaid.title": "Getting paid (for businesses)",
  "help.gettingPaid.intro":
    "Businesses can take online payments when customers book, wherever Stripe offers accounts to businesses. Payments go through Stripe, which pays the money into your bank account. Set it up from the Payouts tab in your business dashboard.",
  "help.gettingPaid.stepsTitle": "How to connect",
  "help.gettingPaid.step1": "Open the Payouts tab and choose Connect your bank with Stripe.",
  "help.gettingPaid.step2": "Fill in Stripe’s short form. Stripe then checks your details and may ask for one more thing.",
  "help.gettingPaid.step3": "When Stripe is done, customers can pay online and the Payouts tab shows each payment.",
  "help.gettingPaid.asks":
    "Stripe asks for photo ID for the owner, the bank account you want to be paid into and basic business details. You enter these on Stripe: Turkan Abla never sees or stores your bank details or ID.",
  "help.gettingPaid.when":
    "Stripe pays you out on your own payout schedule, which depends on your country and account. You can see the schedule and every payout with View payouts in Stripe on the Payouts tab.",
  "help.gettingPaid.commission": "Turkan Abla takes no commission. When a customer pays by card, the whole payment goes to your own Stripe account; Stripe takes its own card fee, which is between you and Stripe. Bookings paid in person don’t go through Stripe at all.",
  "help.gettingPaid.refunds": "If you refund a customer, the money comes back out of your Stripe balance. We never take a share, so there is nothing of ours to return.",
  "help.gettingPaid.turkey": "Card payments need a Stripe account. Where Stripe does not yet offer accounts to businesses, customers pay at your business instead. The plans are the same everywhere, with no commission.",
  "help.support.title": "Still need help?",
  "help.support.p1": "Reach our support team any time at",
  "help.support.p2": "or via our",
  "help.support.link": "contact page",
  "help.support.p3": ".",

  // -------------------------------------------------------------------------
  // /how-it-works
  // -------------------------------------------------------------------------
  "howItWorks.metaTitle": "How it works | Turkan Abla",
  "howItWorks.metaDescription":
    "See how to find and book beauty appointments on Turkan Abla, and how businesses get started.",
  "howItWorks.eyebrow": "Simple by design",
  "howItWorks.title": "How it works",
  "howItWorks.intro":
    "Booking beauty and wellness appointments should be simple. Here is how Turkan Abla works for customers and for businesses.",
  "howItWorks.clients.title": "For customers",
  "howItWorks.step1.title": "1. Discover",
  "howItWorks.step1.text": "Search by service, area and postcode to find professionals near you.",
  "howItWorks.step2.title": "2. Book",
  "howItWorks.step2.text": "Choose your service, who you’d like to see and a time that suits you.",
  "howItWorks.step3.title": "3. Enjoy",
  "howItWorks.step3.text":
    "Arrive and enjoy your treatment. After your visit, leave a review to help others book with confidence.",
  "howItWorks.readyPrefix": "To begin,",
  "howItWorks.readyLink": "find salons near you",
  "howItWorks.business.title": "For businesses",
  "howItWorks.business.body": "Create your profile in minutes. Add your services, team and working hours, then start taking bookings and selling products online. Start free with {count} bookings a month and upgrade when you grow. You keep the full value of every booking.",
  "howItWorks.business.linkPricing": "See pricing and features",
  "howItWorks.business.or": "or",
  "howItWorks.business.linkPartner": "partner with us",

  // -------------------------------------------------------------------------
  // /sitemap
  // -------------------------------------------------------------------------
  "sitemap.metaTitle": "Sitemap | Turkan Abla",
  "sitemap.metaDescription": "All the main pages on Turkan Abla in one place.",
  "sitemap.eyebrow": "Navigation",
  "sitemap.title": "Sitemap",
  "sitemap.intro": "Every main page on Turkan Abla, all in one place.",
  "sitemap.group.explore": "Explore",
  "sitemap.group.business": "For business",
  "sitemap.group.account": "Account",
  "sitemap.group.company": "Company",
  "sitemap.group.legal": "Support and legal",
  "sitemap.link.home": "Home",
  "sitemap.link.discover": "Discover salons",
  "sitemap.link.services": "Browse services",
  "sitemap.link.offers": "Special offers",
  "sitemap.link.salons": "Salons",
  "sitemap.link.professionals": "Professionals",
  "sitemap.link.giftCards": "Gift cards",
  "sitemap.link.businessSoftware": "Business software",
  "sitemap.link.features": "Features",
  "sitemap.link.pricing": "Pricing",
  "sitemap.link.businessLogin": "Business sign in",
  "sitemap.link.customerPortal": "Customer account",
  "sitemap.link.businessPortal": "Business dashboard",
  "sitemap.link.about": "About",
  "sitemap.link.howItWorks": "How it works",
  "sitemap.link.blog": "Blog",
  "sitemap.link.contact": "Contact",
  "sitemap.link.help": "Help and support",
  "sitemap.link.privacy": "Privacy policy",
  "sitemap.link.terms": "Terms of service",

  // -------------------------------------------------------------------------
  // /privacy - formal register; no obligation, right or disclosure altered
  // -------------------------------------------------------------------------
  "privacy.metaTitle": "Privacy Policy | Turkan Abla",
  "privacy.metaDescription": "How Turkan Abla collects, uses and protects your personal data.",
  "privacy.eyebrow": "Legal",
  "privacy.title": "Privacy Policy",
  "privacy.intro":
    "This policy explains what personal data we collect, why we collect it, and the choices available to you. It applies to clients, businesses and staff who use Turkan Abla.",
  "privacy.who.title": "Who we are",
  "privacy.who.p1":
    "The turkanabla.com platform is run by Umit Bozdag, a sole trader based in England, trading as Turkan Abla, of 19 Handa Walk, London N1 2RF, United Kingdom (“Turkan Abla”, “we”, “us”). We act as the data controller for the account, booking and usage data described below. For privacy questions, please contact",
  "privacy.who.p2": ".",
  "privacy.collect.title": "Information we collect",
  "privacy.collect.accountLabel": "Account details",
  "privacy.collect.accountBody":
    "name, nickname, email address, optional phone number and optional date of birth or birthday (used for age checks and birthday offers). For businesses we also hold business details, including the legal name, company registration number and address.",
  "privacy.collect.ageLabel": "Age check at registration",
  "privacy.collect.ageBody":
    "we ask for your date of birth when you create an account, to check that customers are 16 or over and business owners are 18 or over. For a business owner we keep only a record that the check was passed and when, not the date of birth. A customer’s date of birth is kept on their profile. If a registration is refused because of age, we keep nothing about it.",
  "privacy.collect.bookingLabel": "Booking and transaction data",
  "privacy.collect.bookingBody": "services booked, appointment times and related history.",
  "privacy.collect.paymentLabel": "Payment data",
  "privacy.collect.paymentBody":
    "handled by our payment provider (Stripe). We do not store your full card number.",
  "privacy.collect.usageLabel": "Usage data",
  "privacy.collect.usageBody": "device, browser and interaction data used to operate and improve the service.",
  // Cookies get one short section here; the exhaustive per-cookie disclosure
  // (name, purpose, duration, first/third party) lives at /cookies.
  "privacy.cookies.title": "Cookies",
  "privacy.cookies.p1":
    "We use strictly necessary cookies to operate the site, and analytics cookies only with your prior consent. Every cookie and item of device storage we use is named, with its purpose and duration, in our",
  "privacy.cookies.link": "cookie policy",
  "privacy.cookies.p2":
    ", where you can also change or withdraw your choice at any time.",
  "privacy.use.title": "How we use your information",
  "privacy.use.body":
    "We use your data to provide and secure the service, process bookings and payments, send transactional messages (such as verification and booking confirmations), prevent fraud, and comply with legal obligations. We rely on your consent, the performance of our contract with you, and our legitimate interests as lawful bases under UK GDPR.",
  // Direct-marketing disclosure (UK GDPR arts. 13/21, PECR reg. 22). Names the
  // controller, the data, the purpose, the lawful basis, both withdrawal
  // routes, and the fact that consent records are kept.
  "privacy.marketing.title": "Marketing communications",
  "privacy.marketing.body":
    "With your consent, Turkan Abla uses your name, email address and mobile number to send you offers and news about services on the platform, by email and by text message. Each channel has its own consent and neither is ever a condition of using the service. You can withdraw your consent at any time in your account settings or through the unsubscribe link in any marketing email, and withdrawal takes effect immediately. We keep a record of when consent was given or withdrawn, which channels it covered, and the wording you agreed to. Our lawful basis for this processing is your consent under UK GDPR.",
  "privacy.sharing.title": "Sharing",
  "privacy.sharing.body":
    "When you book, relevant details (your name, contact details and the appointment) are shared with the business you book with so they can fulfil it. We use trusted processors who handle data on our behalf under contract: Neon (our database and sign-in service, hosted in London, UK), Vercel (website hosting and image storage), Stripe (payments — we never store your full card number), Resend (transactional and marketing email), Infobip (text messages), Brevo (marketing contact lists, only where you have consented), and Google (maps and address lookups). With your cookie consent only, Google Analytics and Meta advertising tools also process usage data as described in our cookie policy. We do not sell your personal data.",
  "privacy.roles.title": "When businesses are the controller",
  "privacy.roles.body":
    "Each business on Turkan Abla keeps its own records about its customers — its client list, appointment notes and booking history. For those records the business is the data controller, and Turkan Abla processes the data on its behalf as a processor. Requests about a salon’s own records should go to that salon in the first instance; we will assist them in meeting their obligations.",
  "privacy.transfers.title": "International transfers",
  "privacy.transfers.body":
    "Your data is primarily stored in the United Kingdom. Some of our processors (for example Vercel, Stripe, Resend, Google and Meta) may process data in the United States or elsewhere outside the UK. Where that happens, the transfer is protected by safeguards recognised under UK GDPR, such as the UK Extension to the EU–US Data Privacy Framework or the ICO’s International Data Transfer Agreement / Addendum.",
  "privacy.retention.title": "Data retention and your rights",
  "privacy.retention.body":
    "We keep personal data only as long as necessary: account and profile data for as long as your account exists; booking and order records for up to 6 years after the transaction (UK tax and accounting law); marketing consent records for as long as the consent is relied on plus a record of its withdrawal; payment-event and security logs for up to 90 days. When you delete your account, your profile is erased and remaining transaction records are kept only in the minimised form the law requires. You may access, correct, export or delete your data at any time: your dashboard settings include both a “Download my data” export and full account deletion. To exercise any other right, contact us at the address above. You may also complain to the UK Information Commissioner’s Office (ICO) at ico.org.uk.",
  "privacy.changes.title": "Changes",
  "privacy.changes.body":
    "We may update this policy from time to time. Material changes will be reflected by the “last updated” date above.",

  // -------------------------------------------------------------------------
  // /cookies - the PECR disclosure. Names EVERY cookie and storage item the
  // platform uses; the audit lives next to the code that sets each one.
  // Cookie NAMES and store names (_ga, ta_locale, localStorage keys, cache
  // names) are technical identifiers rendered as literals in page.tsx - they
  // are data, never translated.
  // -------------------------------------------------------------------------
  "cookiePolicy.metaTitle": "Cookie Policy | Turkan Abla",
  "cookiePolicy.metaDescription":
    "The cookies and device storage turkanabla.com uses, what each one does, how long it lasts, and the choices available to you.",
  "cookiePolicy.eyebrow": "Legal",
  "cookiePolicy.title": "Cookie Policy",
  "cookiePolicy.intro":
    "This policy names every cookie and every item of device storage that turkanabla.com uses, what each one does, how long it lasts, and whether it is set by us or by a third party.",
  "cookiePolicy.what.title": "What cookies are",
  "cookiePolicy.what.body":
    "Cookies are small text files that your browser stores on your device. Related technologies, such as local storage and cache storage, keep information on your device in the same way, so we disclose them here too. Under the UK Privacy and Electronic Communications Regulations (PECR), storage that is not strictly necessary may only be used with your prior consent.",
  "cookiePolicy.choices.title": "Your choices",
  "cookiePolicy.choices.body":
    "On your first visit, a banner asks whether we may use analytics cookies. Refusing them is exactly as easy as accepting them, and every part of the service — signing in, booking, paying — works without them. You can change or withdraw your choice at any time through the “Manage cookies” link in the footer of every page, and a withdrawal takes effect immediately. You can also delete cookies through your browser settings whenever you wish.",
  "cookiePolicy.essential.title": "Strictly necessary cookies",
  "cookiePolicy.essential.body":
    "These make the site work: they keep you signed in, protect your session, remember the language you asked for and, on pages where a payment card can be entered, help prevent card fraud. They do not require consent, and the site cannot function without them.",
  "cookiePolicy.analytics.title": "Analytics cookies — only with your consent",
  "cookiePolicy.analytics.body":
    "These are set only if you choose “Accept all” or switch analytics on in the cookie settings. They help us understand how the site is used and measure our advertising. If you have not consented, none of them is set, and neither Google Analytics nor the Meta Pixel is loaded at all.",
  "cookiePolicy.storage.title": "Other storage on your device",
  "cookiePolicy.storage.body":
    "These items live in your browser’s local storage and cache rather than in cookies. They hold interface preferences and offline copies of pages so the site loads faster; none of them tracks you, and none leaves your device.",
  "cookiePolicy.changes.title": "Changes",
  "cookiePolicy.changes.body":
    "We may update this policy as the service changes — for example, if a cookie is added or removed. Material changes will be reflected by the “last updated” date above.",

  // Table chrome
  "cookiePolicy.table.name": "Name",
  "cookiePolicy.table.purpose": "Purpose",
  "cookiePolicy.table.duration": "Duration",
  "cookiePolicy.table.party": "First or third party",

  // Durations and parties, shared across rows
  "cookiePolicy.dur.oneYear": "1 year",
  "cookiePolicy.dur.oneHundredEightyDays": "180 days",
  "cookiePolicy.dur.thirtyOneDays": "31 days",
  "cookiePolicy.dur.thirtyDays": "30 days",
  "cookiePolicy.dur.sevenDays": "7 days",
  "cookiePolicy.dur.twoYears": "2 years",
  "cookiePolicy.dur.ninetyDays": "90 days",
  "cookiePolicy.dur.thirtyMinutes": "30 minutes",
  "cookiePolicy.dur.session": "While you remain signed in",
  "cookiePolicy.dur.untilCleared": "Until you clear your browser data",
  "cookiePolicy.dur.untilUpdated": "Until updated or cleared",
  "cookiePolicy.party.first": "First party (Turkan Abla)",
  "cookiePolicy.party.thirdGoogle": "Third party (Google)",
  "cookiePolicy.party.thirdMeta": "Third party (Meta)",
  "cookiePolicy.party.thirdStripe": "Third party (Stripe)",
  "cookiePolicy.party.thirdNeon": "Third party (Neon)",

  // Row purposes
  "cookiePolicy.row.localePurpose": "Remembers your language choice (English or Turkish).",
  "cookiePolicy.row.consentPurpose":
    "Records the cookie choice you made in the banner, so we do not ask again and can honour it.",
  "cookiePolicy.row.authPurpose":
    "Keeps you signed in to your account and protects your session (Neon Auth, our sign-in service).",
  "cookiePolicy.row.jobDraftPurpose":
    "Links a job request you started before signing in to its saved draft, so nothing you typed is lost while you sign in or register.",
  "cookiePolicy.row.regDevicePurpose":
    "Recognises the browser you registered on, so that what you added before confirming your email is kept when you confirm it from that browser.",
  "cookiePolicy.row.previewPurpose":
    "Set only by the site owner’s pre-launch preview link, so the owner can see the full site before it is public.",
  "cookiePolicy.row.stripeMidPurpose":
    "Stripe, our payment provider — fraud prevention. Set only on pages where a payment card can be entered; it recognises your browser so that suspicious card activity can be detected.",
  "cookiePolicy.row.stripeSidPurpose":
    "Stripe, our payment provider — fraud prevention for the current payment session.",
  "cookiePolicy.row.gaPurpose":
    "Google Analytics — distinguishes visitors so we can measure how the site is used.",
  "cookiePolicy.row.gaContainerPurpose":
    "Google Analytics — keeps the state of your current browsing session.",
  "cookiePolicy.row.fbpPurpose":
    "Meta Pixel — distinguishes visitors so we can measure the performance of our advertising on Meta platforms.",
  "cookiePolicy.row.fbcPurpose":
    "Meta Pixel — records that you arrived from a Meta advertisement.",
  "cookiePolicy.row.pwaDismissedPurpose":
    "Remembers that you dismissed the app-install prompt, so it stays hidden for 14 days.",
  "cookiePolicy.row.pwaInstalledPurpose":
    "Remembers that you installed the app, so the prompt does not reappear.",
  "cookiePolicy.row.profileNudgePurpose":
    "Remembers that you dismissed the profile-completion reminder, so it stays hidden for 7 days.",
  "cookiePolicy.row.swCachePurpose":
    "Service-worker cache holding copies of pages and static assets, so the site loads faster and an offline page can be shown without a connection. It never holds account, booking or payment data.",

  // -------------------------------------------------------------------------
  // /terms - formal register; no obligation, right or disclosure altered
  // -------------------------------------------------------------------------
  "terms.metaTitle": "Terms of Service | Turkan Abla",
  "terms.metaDescription": "The terms governing your use of the Turkan Abla platform.",
  "terms.eyebrow": "Legal",
  "terms.title": "Terms of Service",
  "terms.intro":
    "These terms govern your use of Turkan Abla. By creating an account or using the platform, you agree to be bound by them.",
  "terms.using.title": "Using the platform",
  "terms.using.body":
    "Turkan Abla is a marketplace connecting clients with independent beauty and wellness businesses. You must be at least 16 years old to create an account. You are responsible for keeping your login details secure and for activity on your account.",
  "terms.bookings.title": "Bookings",
  "terms.bookings.body":
    "When you book, you enter into an arrangement directly with the business providing the service. Prices, availability, deposit and cancellation terms are set by each business and shown before you confirm. By confirming a booking you accept that business’s cancellation policy. Where a service requires a deposit and you have saved a payment card, you authorise the deposit — and, if you miss the appointment without cancelling before the stated notice period, a no-show fee equal to that deposit — to be charged to your saved card, including when you are not present. This only ever applies to bookings you made yourself after seeing the policy, and a card can be removed from your account at any time.",
  "terms.cancellations.title": "Cancellations and vouchers",
  "terms.cancellations.body":
    "You can cancel or reschedule a booking free of charge before the notice period the business publishes. For vouchers, gift cards and offers bought online you have a statutory 14-day cancellation right under the Consumer Contracts Regulations 2013, unless you have already redeemed them or the service was performed within that period with your agreement; refunds are made to the original payment method. Nothing in these terms affects your statutory rights, including those under the Consumer Rights Act 2015.",
  "terms.fees.title": "Businesses and fees",
  "terms.fees.responsibility":
    "Businesses are responsible for the accuracy of their listings, the services they provide, and compliance with applicable laws and licensing.",
  "terms.fees.plans": "Every business chooses one of three plans. {freePlan} costs nothing, has no time limit, and allows up to {freeBookings} online bookings each calendar month and up to {freeStaff} team members. {smallPlan} costs {smallMonthly} a month or {smallAnnual} a year, and allows unlimited bookings, up to {smallStaff} team members, an online shop, SMS reminders (coming soon) and {smallOffers} special offers each month running up to {smallOfferDays} days each. {bigPlan} costs {bigMonthly} a month or {bigAnnual} a year, and allows unlimited bookings, team members and offers, offers running up to {bigOfferDays} days and featured placement on the offers page. There is no separate charge per team member: team members are included in the plan. A business’s first {smallPlan} or {bigPlan} subscription starts with a free trial of {trialMonths} months; it is then billed at the plan price unless cancelled before the trial ends. Plan fees are the same in every country and are billed in pounds sterling (GBP).",
  "terms.fees.commission": "Turkan Abla charges businesses for its software and services through its plans and optional extras, which are billed in pounds sterling (GBP) in every country. Turkan Abla takes no commission on any booking, order or voucher. Customers pay exactly the price a business lists, and no booking fee is added at checkout.",
  "terms.fees.cardPayments": "Card payments by customers go directly to the business’s own Stripe account, which the business connects itself. Turkan Abla is not a party to those payments and takes no share of them. Stripe’s own processing fees are a matter between the business and Stripe. Businesses in countries where Stripe does not offer accounts (such as Turkey) take payment from customers in person at the venue.",
  "terms.fees.promotion":
    "Optional paid promotion: a business may pay to feature one of its special offers at the top of the offers page for a {boostDays}-day run, and paid placement is always labelled. Businesses may also pay per send to email the Turkan Abla mailing list. Every campaign is reviewed by the platform before sending, is delivered only to members who have not opted out, and payment of the fee does not guarantee approval — rejected campaigns are refunded. Vouchers purchased from a special offer are valid for 90 days from purchase unless stated otherwise.",
  "terms.payments.title": "Payments and refunds",
  "terms.payments.body":
    "Payments are processed by our payment provider. Where a service is paid online, refunds and cancellations are handled according to the business’s policy and applicable consumer law.",
  "terms.dataProcessing.title": "Business data processing",
  "terms.dataProcessing.body":
    "Businesses on Turkan Abla receive personal data about their customers (names, contact details, bookings, notes). For that data the business is the data controller and Turkan Abla acts as its processor. By using the platform each business agrees to: use customer data only to provide its services and for marketing the customer has consented to; keep it confidential and secure; honour customers’ data-protection rights; notify us without undue delay of any personal data breach; and not export customer data out of the platform for unrelated purposes. On termination, the business may export its own records, after which we delete or anonymise them in line with our retention schedule. We engage the sub-processors named in our privacy policy.",
  "terms.acceptable.title": "Acceptable use",
  "terms.acceptable.body":
    "You agree not to misuse the platform, including by submitting false information, infringing others’ rights, attempting to disrupt the service, or using it for unlawful purposes. We may suspend or remove accounts that breach these terms.",
  "terms.liability.title": "Liability",
  "terms.liability.body":
    "Turkan Abla provides the platform “as is” and is not a party to the service provided by a business. To the extent permitted by law, we are not liable for the acts or omissions of businesses or clients. Nothing in these terms limits liability that cannot be limited under law.",
  "terms.contact.title": "Contact",
  "terms.contact.prefix": "For questions about these terms, please email",
  "terms.contact.suffix": ".",

  // -------------------------------------------------------------------------
  // /features (customer-facing)
  // -------------------------------------------------------------------------
  "features.metaTitle": "Features | Turkan Abla",
  "features.metaDescription":
    "Explore Turkan Abla features for finding salons and professionals, comparing prices, managing appointments, offers, gift cards and loyalty.",
  "features.hero.title": "Everything you need to book with confidence",
  "features.hero.sub":
    "Compare salons, prices and appointment options before you sign up.",
  "features.hero.alt": "A customer having her hair styled in a salon",
  "features.hero.find": "Find an appointment",
  "features.hero.offers": "Explore offers",

  "features.discover.eyebrow": "Search and discover",
  "features.discover.title": "Find the right appointment in a few clicks",
  "features.discover.sub": "Filter by location and service to find the businesses that suit you.",
  "features.discover.p1": "Choose a specific business or browse everyone listed",
  "features.discover.p2": "Narrow the map by area and postcode",
  "features.discover.p3": "Filter by service and switch between map and list views",
  "features.discover.alt": "Turkan Abla Discover filters and Google Maps results",

  "features.compare.panelTitle": "What each result shows",
  "features.compare.panelSub": "The details you need stay visible before you open a profile.",
  "features.compare.services.label": "Services",
  "features.compare.services.text": "See the category and the services on offer",
  "features.compare.price.label": "Price",
  "features.compare.price.text": "Compare the displayed starting price before opening a profile",
  "features.compare.location.label": "Location",
  "features.compare.location.text": "Check the area, the postcode, and whether they come to you, work online or see you at their place",
  "features.compare.trust.label": "Trust",
  "features.compare.trust.text": "See whether the business has completed verification",
  "features.compare.availability.label": "Availability",
  "features.compare.availability.text": "Open the business profile to view appointment times",
  "features.compare.eyebrow": "Compare with confidence",
  "features.compare.title": "The important details, together",
  "features.compare.sub": "Every result answers the same questions: what the business offers, where they work, what the price starts from, and how to view available times.",
  "features.compare.verifiedTitle": "Clear verification state",
  "features.compare.verifiedBody":
    "Every profile shows whether the business has been verified, without sharing the owner’s private details.",
  "features.compare.choicesTitle": "Appointment options before you sign up",
  "features.compare.choicesBody":
    "Browse services and times first. To book, you need a free account. Signing up takes a minute with a code we email you.",

  "features.more.title": "More ways to book and save",
  "features.more.bookings.title": "Manage your bookings",
  "features.more.bookings.text":
    "Keep upcoming appointments and booking actions together in your customer account.",
  "features.more.offers.title": "Explore offers",
  "features.more.offers.text": "Browse current offers, with their conditions and availability.",
  "features.more.giftCards.title": "Gift cards",
  "features.more.giftCards.text": "Buy gift cards and keep your balances in your account.",
  "features.more.loyalty.title": "Loyalty",
  "features.more.loyalty.text": "See your loyalty points and rewards from businesses that offer them.",

  "features.comparisonNote":
    "There are no booking fees on Turkan Abla: you pay exactly the price shown. Here is how we compare.",
  "features.final.title": "Find your next appointment",
  "features.final.sub":
    "Compare salons, prices and appointment options before you sign up.",

  // -------------------------------------------------------------------------
  // /services
  // -------------------------------------------------------------------------
  "services.metaTitle": "Browse Beauty and Wellness Services | Turkan Abla",
  "services.metaDescription":
    "Explore hair, nails, lashes, aesthetics, massage and more — find and book beauty professionals near you on Turkan Abla.",
  "services.eyebrow": "Services",
  "services.headline": "What are you booking today?",
  "services.sub": "Pick a service to see businesses and professionals near you.",
  "services.primary": "Find an appointment",
  "services.secondary": "Create a free account",
  "services.browseAll": "Or browse everything on the map →",
  "services.steps.title": "How booking works",
  "services.step1.title": "Search",
  "services.step1.body": "Choose a service or browse by category to see who is available near you.",
  "services.step2.title": "Compare businesses and prices",
  "services.step2.body": "Check reviews, prices and availability side by side before you choose.",
  "services.step3.title": "Book a time",
  "services.step3.body": "Choose a time that suits you and confirm your appointment in a few taps.",
  "services.step4.title": "Pay online or in person",
  "services.step4.body": "Pay securely at checkout, or settle up in person — whichever you prefer.",
  "services.faq1.q": "Do I pay online or in person?",
  "services.faq1.a":
    "Both are available, and neither carries a booking fee — you pay exactly the price shown either way.",
  "services.faq2.q": "Can I cancel or reschedule a booking?",
  "services.faq2.a":
    "Yes — manage your upcoming appointments any time from My Bookings, subject to the business’s own cancellation notice.",
  "services.faq3.q": "Are the reviews real?",
  "services.faq3.a":
    "Reviews can only be left by customers who have completed a booking through Turkan Abla, so what you read is genuine feedback.",
  "services.faq4.q": "Do I need an account to book?",
  "services.faq4.a":
    "Yes. A free customer account lets you book and keep track of your appointments.",
  "services.cta.headline": "For beauty business owners",
  "services.cta.sub":
    "List your business free and start reaching customers who are already searching for your services.",
  "services.cta.label": "List your business",

  // -------------------------------------------------------------------------
  // /salons
  // -------------------------------------------------------------------------
  "salons.metaTitle": "Find Salons Near You | Turkan Abla",
  "salons.metaDescription":
    "Find hair, beauty and nail salons near you. Browse profiles, read reviews from real customers and book appointments online.",
  "salons.eyebrow": "Salons",
  "salons.headline": "Find your new favourite salon",
  "salons.sub": "Salons with reviews from real customers and live availability.",
  "salons.primary": "Browse salons on the map",
  "salons.secondary": "Create a free account",
  "salons.grid.title": "Everything you need to choose with confidence",
  "salons.grid.verified.title": "Reviews you can trust",
  "salons.grid.verified.body":
    "Reviews can only be left by customers with a completed booking, so what you read is genuine.",
  "salons.grid.compare.title": "Compare prices and availability",
  "salons.grid.compare.body": "See prices and open slots side by side across salons before you choose.",
  "salons.grid.book.title": "Book online 24/7",
  "salons.grid.book.body":
    "Check real-time availability and confirm your appointment whenever suits you.",
  "salons.grid.pay.title": "Pay your way",
  "salons.grid.pay.body":
    "Pay online at checkout or settle up in the salon — either way there are no booking fees, so you pay exactly the price shown.",
  "salons.steps.title": "How it works",
  "salons.step1.title": "Search by area or category",
  "salons.step1.body": "Find salons near you offering the service you want.",
  "salons.step2.title": "Compare and choose",
  "salons.step2.body": "Check reviews, prices and availability before you decide.",
  "salons.step3.title": "Book and pay your way",
  "salons.step3.body": "Confirm your slot, then pay online or in the salon.",
  "salons.faq1.q": "How are salons verified?",
  "salons.faq1.a":
    "Every listed salon completes a verification step before going live, and reviews only come from customers with a completed booking.",
  "salons.faq2.q": "Is there a fee to book?",
  "salons.faq2.a":
    "No. There are no booking fees at all — online, in the salon or in cash, you pay exactly the price the salon lists.",
  "salons.faq3.q": "Can I cancel or reschedule?",
  "salons.faq3.a": "Yes, from My Bookings, subject to the salon’s own cancellation notice.",
  "salons.faq4.q": "Do I need an account?",
  "salons.faq4.a":
    "Yes. A free account lets you book and keep track of your appointments.",
  "salons.cta.headline": "Get discovered by customers near you",
  "salons.cta.sub": "List your business free and appear in front of customers already searching nearby.",
  "salons.cta.label": "List your business",

  // -------------------------------------------------------------------------
  // /professionals
  // -------------------------------------------------------------------------
  "professionals.metaTitle": "Book Independent Beauty Professionals | Turkan Abla",
  "professionals.metaDescription":
    "Find independent beauty professionals — mobile beauticians, home salons, makeup artists, lash technicians and more. Book online.",
  "professionals.eyebrow": "Professionals",
  "professionals.headline": "Independent beauty professionals",
  "professionals.sub":
    "Mobile beauticians, home salons, makeup artists and specialists — book direct, wherever they work.",
  "professionals.primary": "Find a professional",
  "professionals.secondary": "Create a free account",
  "professionals.grid.title": "Book independent professionals with confidence",
  "professionals.grid.mobile.title": "Mobile and home visits",
  "professionals.grid.mobile.body":
    "Many professionals travel to you within their radius, or work from home-based studios.",
  "professionals.grid.specialists.title": "Independent specialists",
  "professionals.grid.specialists.body":
    "Lashes, brows, makeup, aesthetics, massage and more — self-employed experts in their craft.",
  "professionals.grid.reviews.title": "Verified reviews",
  "professionals.grid.reviews.body":
    "Reviews can only be left by customers with a completed booking, so what you read is genuine.",
  "professionals.grid.flexible.title": "Flexible booking",
  "professionals.grid.flexible.body": "See real-time availability and book a slot that fits around you.",
  "professionals.steps.title": "How it works",
  "professionals.step1.title": "Search by area or specialism",
  "professionals.step1.body": "Find independent professionals near you offering what you need.",
  "professionals.step2.title": "Compare and choose",
  "professionals.step2.body": "Check reviews, prices and availability before you decide.",
  "professionals.step3.title": "Book and pay your way",
  "professionals.step3.body": "Confirm your slot, then pay online or in person.",
  "professionals.faq1.q": "Do professionals travel to me?",
  "professionals.faq1.a":
    "Many mobile professionals offer visits within their own travel radius, shown on their profile — others work from a home studio you visit.",
  "professionals.faq2.q": "How do I know they’re legitimate?",
  "professionals.faq2.a":
    "Every professional completes a verification step before their profile goes live, and reviews only come from customers with a completed booking.",
  "professionals.faq3.q": "How do payments work?",
  "professionals.faq3.a":
    "Pay online at checkout, or pay the professional directly in person. Either way there are no booking fees — you pay exactly the price shown.",
  "professionals.faq4.q": "Can I cancel or reschedule?",
  "professionals.faq4.a": "Yes, from My Bookings, subject to the professional’s own cancellation notice.",
  "professionals.cta.headline": "For beauty professionals",
  "professionals.cta.sub":
    "Join free, list your services and start taking bookings in minutes.",
  "professionals.cta.label": "Join free",

  // -------------------------------------------------------------------------
  // /gift-cards
  // -------------------------------------------------------------------------
  "giftCards.metaTitle": "Beauty Gift Cards | Turkan Abla",
  "giftCards.metaDescription": "Buy a digital gift card from a participating beauty business. Choose a value and send the code by email.",
  "giftCards.eyebrow": "Gift cards",
  "giftCards.headline": "Give them a treatment they can choose",
  "giftCards.sub": "Choose a salon that sells gift cards. The recipient can spend the balance at that business or in its online shop.",
  "giftCards.primary": "Find a salon",
  "giftCards.secondary": "Browse all offers",
  "giftCards.steps.title": "How gift cards work",
  "giftCards.step1.title": "Choose a salon and amount",
  "giftCards.step1.body": "Open a business profile and look for Gift cards. Choose one of the amounts listed and add it to your basket.",
  "giftCards.step2.title": "Choose who gets the email",
  "giftCards.step2.body": "Enter the recipient’s email before payment, or leave it blank to get the code yourself. Your purchase also includes a copy.",
  "giftCards.step3.title": "Show the code at the till",
  "giftCards.step3.body": "You can also use the code for products in the same business’s online shop. It won’t cover shipping, another gift card or online booking payments.",
  "giftCards.step4.title": "Use the remaining balance",
  "giftCards.step4.body": "Spend it over several visits before the card expires. Pending orders temporarily reduce the available balance.",
  "giftCards.validity": "Gift cards bought here are valid for 365 days from purchase. Check the expiry date in the email.",
  "giftCards.faq1.q": "Can I use part of the balance?",
  "giftCards.faq1.a":
    "Yes. If they spend less than the card’s value, the rest stays on the card for next time.",
  "giftCards.faq2.q": "What happens if the card expires?",
  "giftCards.faq2.a": "Once the card expires, you can no longer spend the remaining balance. Contact the issuing business if you have questions about your card.",
  "giftCards.faq3.q": "Can I gift a card to anyone?",
  "giftCards.faq3.a": "Yes. Only share the code with the intended recipient. Anyone who knows it can use the same balance, including the buyer.",
  "giftCards.cta.headline": "Sell gift cards for your salon",
  "giftCards.cta.sub":
    "Gift cards are part of the online shop on {smallPlan} and {bigPlan}. Set them up in minutes and let customers buy them for friends and family.",
  "giftCards.cta.label": "List your business",

  // -------------------------------------------------------------------------
  // /offers (the list page)
  // -------------------------------------------------------------------------
  "offers.metaTitle": "Special Offers | Turkan Abla",
  "offers.metaDescription":
    "Find limited-time beauty and wellness offers, flash sales and packages from salons and professionals on Turkan Abla.",
  "offers.eyebrow": "Special offers",
  "offers.headline": "Beauty deals worth booking",
  "offers.sub":
    "Real savings on services, packages and gift cards, with the full price, saving and expiry date shown before you buy.",
  "offers.primary": "Find an appointment",
  "offers.secondary": "Create a free account",
  "offers.how.title": "How Turkan Abla offers work",
  "offers.how.body":
    "Offers range from short flash sales to treatment packages. Salons and professionals list them themselves. Each one shows the full price, the saving and the expiry date up front, so you know what you get before you buy. Some offers are vouchers you use in person. Others you can book straight away.",
  "offers.faq1.q": "How do offers work?",
  "offers.faq1.a":
    "Buy a voucher for the offer, get a unique code by email, then redeem that code with the salon or professional when you book or arrive for your treatment.",
  "offers.faq2.q": "Do offers expire?",
  "offers.faq2.a":
    "Yes — every offer lists its own expiry date on the offer page, so check this before you buy.",
  "offers.faq3.q": "What if I need a refund?",
  "offers.faq3.a":
    "Refund terms are set by the business running the offer. If something has gone wrong, contact the business first, or email Turkan Abla support.",
  "offers.cta.headline": "Run offers that fill your quiet hours",
  "offers.cta.sub":
    "Special offers are included on {smallPlan} and {bigPlan}. {smallPlan} allows {smallOffers} a month, each running up to {smallOfferDays} days. {bigPlan} allows unlimited offers running up to {bigOfferDays} days.",
  "offers.cta.label": "List your business",

  // -------------------------------------------------------------------------
  // /pricing
  // -------------------------------------------------------------------------
  "pricing.metaTitle": "Pricing | Turkan Abla for Business",
  "pricing.metaDescription": "{freePlan} is free with {count} bookings a month. {smallPlan} is {price} a month and {bigPlan} {bigMonthly} a month, with your first {trialMonths} months free. The same prices everywhere, billed in GBP. No commission, ever.",
  "pricing.eyebrow": "Pricing",
  "pricing.headline": "No commission. Ever.",
  "pricing.sub": "{count} bookings a month at no cost. Then {price} a month for unlimited bookings and your own online shop, with your first {trialMonths} months free. No commission on any plan.",
  "pricing.proof.startLabel": "To start — no card, no time limit",
  "pricing.proof.bookingsLabel": "Free bookings every month",
  "pricing.proof.setupFigure": "2 min",
  "pricing.proof.setupLabel": "To set up and take your first booking",
  "pricing.getStarted": "Get started",
  "pricing.noCardNote": "No card needed to create your profile. {smallPlan} and {bigPlan} start with {trialMonths} months free. Change plan or cancel whenever you like.",
  "pricing.countriesNote": "The same plans and prices everywhere, billed in GBP. Your own prices stay in your currency, and there is no commission.",

  "pricing.suffix.forever": "forever",
  "pricing.suffix.perMonth": "per month",

  "pricing.card.free.nameNote": "Free",
  "pricing.card.free.tagline": "Everything you need to start taking bookings online.",
  "pricing.card.free.h1": "{count} bookings a month",
  "pricing.card.free.h2": "Up to {count} team members",
  "pricing.card.free.h3": "Your marketplace listing and booking page",
  "pricing.card.free.h4": "Booking link, QR code and website widget",
  "pricing.card.free.h5": "Email confirmations for every booking",
  "pricing.card.free.h6": "Take card payments online",
  "pricing.card.free.h7": "No commission on any booking",
  "pricing.card.free.h8": "No card needed, no time limit",

  "pricing.card.small.tagline": "Or {annual} a year, which is {months} months free. Plus, your first {trialMonths} months cost nothing.",
  "pricing.card.small.h1": "Unlimited bookings",
  "pricing.card.small.h2": "No commission on any booking",
  "pricing.card.small.h3": "Up to {count} team members included",
  "pricing.card.small.h4": "Your own online shop — sell products and gift cards",
  "pricing.card.small.h5": "SMS appointment reminders (coming soon)",
  "pricing.card.small.h6": "{count} special offers a month, up to {days} days each",
  "pricing.card.small.h7": "Everything in {freePlan}",

  "pricing.card.big.tagline": "Or {annual} a year, which is {months} months free. Plus, your first {trialMonths} months cost nothing.",
  "pricing.card.big.h1": "No commission on any booking",
  "pricing.card.big.h2": "Unlimited team members",
  "pricing.card.big.h3": "Unlimited offers, up to {days} days each",
  "pricing.card.big.h4": "Feature your offers at the top of the deals page",
  "pricing.card.big.h6": "Everything in {plan}",

  "pricing.row.monthly": "Monthly",
  "pricing.row.yearly": "Yearly",
  "pricing.row.commission": "Commission on bookings",
  "pricing.value.noCommission": "None",
  "pricing.row.bookings": "Bookings a month",
  "pricing.row.team": "Team members",
  "pricing.row.listing": "Marketplace listing and booking page",
  "pricing.row.emails": "Email confirmations",
  "pricing.row.cards": "Online card payments",
  "pricing.row.shop": "Online shop",
  "pricing.row.sms": "SMS appointment reminders (coming soon)",
  "pricing.row.offers": "Special offers",
  "pricing.row.featured": "Featured at the top of deals",
  "pricing.value.unlimited": "Unlimited",
  "pricing.value.included": "Included",
  "pricing.value.none": "—",
  "pricing.value.offersSmall": "{count} a month, {days} days each",
  "pricing.value.offersBig": "Unlimited, up to {days} days",
  // Customer job requests ("Post a job"), highlighted on the Silver and Gold
  // cards. {count} comes from JOB_BIDS_PER_MONTH in src/lib/plans.ts.
  "pricing.jobs.badge": "New",
  "pricing.jobs.small": "Customer job requests: see jobs posted by customers and send up to {count} quotes a month",
  "pricing.jobs.big": "Customer job requests: unlimited quotes",
  "pricing.jobs.free": "Customer job requests: not included",
  "pricing.row.jobs": "Customer job requests",
  "pricing.value.jobsSmall": "{count} quotes a month",
  "pricing.value.jobsUnlimited": "Unlimited quotes",
  "pricing.value.smsIncluded": "{count} a month, then credits",

  "pricing.addon.sms.label": "SMS credits",
  "pricing.addon.sms.value": "From {price}p per text",
  "pricing.addon.boost.label": "Featured offer boost",
  "pricing.addon.boost.value": "{price} for {days} days",
  "pricing.addon.email.label": "Email to the Turkan Abla mailing list",
  "pricing.addon.email.value": "{price} per send",


  "pricing.compare.title": "Compare the plans",
  // Visually hidden heading over the three plan cards (keeps h1 > h2 > h3).
  "pricing.plans.heading": "Plans and prices",
  "pricing.extras.title": "Optional extras",
  "pricing.steps.title": "Ready in three steps",
  "pricing.steps.s1.t": "Create your account",
  "pricing.steps.s1.d": "Your email address and a code we send you.",
  "pricing.steps.s2.t": "Add your services",
  "pricing.steps.s2.d": "Name, price and how long each one takes.",
  "pricing.steps.s3.t": "Share your link",
  "pricing.steps.s3.d": "Take bookings the same day.",
  "pricing.sms.title": "SMS credit packs",
  "pricing.sms.pack": "{count} texts",
  "pricing.sms.perText": "{price}p per text",
  "pricing.crm.title": "CRM email and SMS credits",
  "pricing.crm.sub":
    "Every plan includes the CRM: client profiles, import, segments, campaigns and automations. Messages are prepaid, credits never expire, and sending simply stops at zero, so there is never an extra charge. SMS packs above work for CRM texts too.",
  "pricing.crm.emailPack": "{count} emails",
  "pricing.crm.perEmail": "{price}p per email",
  "pricing.crm.included": "Free emails every month: {smallPlan} {small}, {bigPlan} {big}. They are used before your credits.",
  "pricing.row.crm": "CRM (email and SMS marketing)",
  "pricing.value.crmEmails": "+ {count} emails/month",

  "pricing.faq.free.q": "Is {freePlan} really free?",
  "pricing.faq.free.a": "Yes, and it does not expire. You get {bookings} bookings a month, up to {staff} team members, your marketplace listing, your booking link and email confirmations, with no card required. There is no commission on any booking, on {freePlan} or any other plan.",
  "pricing.faq.limit.q": "What happens if I hit the free booking limit?",
  "pricing.faq.limit.a":
    "New bookings pause until next month. Your dashboard shows how many you have left, so it will not be a surprise. If you upgrade, it works straight away.",
  "pricing.faq.commission.q": "Do you take commission?",
  "pricing.faq.commission.a": "No. Not on any plan, not on any booking, wherever it comes from. We earn from the plans businesses choose, never from their customers. When your customers pay by card, the money goes straight to your own Stripe account; Stripe’s own card fees are between you and Stripe. Cash is paid to you at your salon.",
  "pricing.faq.trial.q": "Is there a free trial?",
  "pricing.faq.trial.a": "Yes. Your first {smallPlan} or {bigPlan} plan is free for {trialMonths} months. You add a card when you choose the plan and are first charged when the trial ends. Cancel before then and you pay nothing. {freePlan} is free for as long as you like.",
  "pricing.faq.payments.q": "How do my customers pay me?",
  "pricing.faq.payments.a": "You choose: cash at your business, card online, or both. For card, you connect your own Stripe account and the money goes straight to you; Stripe’s card fees are between you and Stripe. We never take a share. Where Stripe does not yet offer accounts to businesses, customers pay at your business.",
  "pricing.faq.interval.q": "Monthly or yearly?",
  "pricing.faq.interval.a":
    "{smallPlan} is {smallMonthly} monthly or {smallAnnual} for the year — {smallMonths} months free. {bigPlan} is {bigMonthly} monthly or {bigAnnual} yearly.",
  "pricing.faq.change.q": "Can I change plan or cancel?",
  "pricing.faq.change.a":
    "Yes. You can change plan or cancel at any time. If you cancel you keep the paid features until the end of the period you have paid for, then drop back to {freePlan} (free) — your bookings, clients and history all stay exactly where they are.",
  "pricing.faq.shop.q": "What is the online shop?",
  "pricing.faq.shop.a":
    "On {smallPlan} and {bigPlan} you can sell products and gift cards from your profile page, with stock tracking and card payment. On {freePlan} the shop is hidden.",
  "pricing.faq.offers.q": "How do special offers work?",
  "pricing.faq.offers.a":
    "{freePlan} does not include special offers. {smallPlan} includes {smallOffers} offers a month, each running up to {smallDays} days. {bigPlan} is unlimited, each up to {bigDays} days, and your offers can be featured at the top of the deals page.",
  "pricing.faq.vat.q": "What about VAT?",
  "pricing.faq.vat.a": "Prices shown exclude VAT where applicable; VAT is shown on your invoice.",

  "pricing.cta.headline": "Start taking bookings today",
  "pricing.cta.sub": "Free for your first {count} bookings a month. No card, no contract.",

  // -------------------------------------------------------------------------
  // /business (the landing page)
  // -------------------------------------------------------------------------
  "business.metaTitle": "Salon and Beauty Business Software | Turkan Abla for Business",
  "business.metaDescription":
    "Turkish-speaking professionals anywhere can get booked. Online booking, calendar, clients, team, payments and marketing in one place, plus new customers from the Turkan Abla marketplace. Start free, no commission.",
  "business.eyebrow": "Turkish-speaking professionals anywhere can get booked",
  "business.headline": "Run your beauty business from one place",
  "business.sub": "Fill your quiet hours with offers, get found in the Turkan Abla directory, and run bookings and marketing from one dashboard. No commission on any booking.",
  "business.value.title": "Built to fill your diary",
  "business.value.offpeak.title": "Fill quiet times with offers",
  "business.value.offpeak.body":
    "Discount only your quiet hours. Customers browsing offers book the slots you would otherwise lose.",
  "business.value.directory.title": "Get found in the directory",
  "business.value.directory.body":
    "Your profile, services and availability are listed for customers searching for their next appointment. Free to start.",
  "business.value.allinone.title": "Bookings and marketing in one place",
  "business.value.allinone.body":
    "Calendar, clients, reminders, offers and campaigns in a single dashboard, so you never juggle a second tool.",
  "business.preview.eyebrow": "Inside the dashboard",
  "business.preview.title": "See your day at a glance",
  "business.preview.sub":
    "Bookings, services, sales and your team are organised in one dashboard. The image below is from Turkan Abla itself.",
  "business.preview.alt":
    "Turkan Abla business dashboard showing booking, revenue, store and appointment summaries",
  "business.grid.title": "Everything a modern salon needs",
  "business.grid.sub":
    "One system for the front desk, the back office and the marketing there is never time for.",
  "business.grid.booking.title": "Online booking",
  "business.grid.booking.body":
    "Real-time slots from your profile, booking link, QR code or website widget — straight into your calendar.",
  "business.grid.customers.title": "Client management",
  "business.grid.customers.body": "History, spend, allergies, patch tests and notes on every client card.",
  "business.grid.staff.title": "Team management",
  "business.grid.staff.body": "Invite your team with their own logins, hours and service assignments.",
  "business.grid.payments.title": "Payments and deposits",
  "business.grid.payments.body": "Card payments straight to your own Stripe account, per-service deposits, gift cards and discount codes. No commission on any booking.",
  "business.grid.reminders.title": "Automated reminders",
  "business.grid.reminders.body":
    "Confirmations, reminders the day before and review requests, sent automatically.",
  "business.grid.marketplace.title": "Get seen on the marketplace",
  "business.grid.marketplace.body":
    "Your profile and offers in front of customers browsing Turkan Abla for their next appointment.",
  "business.grid.reports.title": "Reports and analytics",
  "business.grid.reports.body":
    "Revenue, bookings, top services, team performance and where your bookings come from.",
  "business.grid.crm.title": "CRM with email and SMS",
  "business.grid.crm.body":
    "Import your clients, build segments, send branded email and SMS campaigns and set birthday, we-miss-you and review automations. Pay only for what you send: {emailPack} for {emailCount} emails, texts from {smsPerText}p.",
  "business.grid.app.title": "Works like an app",
  "business.grid.app.body":
    "Add Turkan Abla to your phone or tablet and use it like any other app.",
  "business.pricing.title": "No commission. Ever.",
  "business.pricing.sub": "{count} bookings a month at no cost, with no card and no time limit. When you need more, {monthly} a month (or {annual} a year, {months} months free) gives you unlimited bookings, your own online shop and SMS reminders (coming soon). Your first paid plan is free for {trialMonths} months.",
  "business.pricing.cta": "See full details",
  // The same plans and prices in every country (plans.ts).
  "business.pricing.marketNote": "The same plans and prices everywhere, billed in GBP. No commission, ever.",
  "business.faq.anywhere.q": "Can I join from any country?",
  "business.faq.anywhere.a": "Yes. Turkish-speaking professionals anywhere can get booked on Turkan Abla. Everyone pays the same: {freePlan} is free, {smallPlan} is {smallMonthly} a month and {bigPlan} is {bigMonthly} a month, billed in GBP. No commission.",
  "business.faq.cost.q": "How much does Turkan Abla cost?",
  "business.faq.cost.a": "Nothing to start. The free {freePlan} plan gives you {freeBookings} bookings a month, up to {freeStaff} team members and your marketplace listing, with no card required. {smallPlan} is {smallMonthly} a month (or {smallAnnual} a year, {smallMonths} months free) for unlimited bookings, your own online shop and SMS reminders (coming soon). {bigPlan} is {bigMonthly} a month for unlimited team members and offers. Your first paid plan is free for {trialMonths} months, and there is no commission on any plan.",
  "business.faq.commission.q": "Do you take commission from my earnings?",
  "business.faq.commission.a": "No. Never, on any plan and on any booking, wherever it comes from: the marketplace, your own link, your widget or a walk-in. We earn from the plans you choose, not from your customers. Card payments go straight to your own Stripe account, and cash is paid to you at your salon.",
  "business.faq.found.q": "How do customers find me?",
  "business.faq.found.a":
    "Your profile is listed in the Turkan Abla marketplace, and your offers appear in the deals section. You also get a booking link, a QR code and a website widget to share anywhere.",
  "business.faq.staff.q": "Can my team use it too?",
  "business.faq.staff.a":
    "Yes — team members get their own logins, calendars and services, and they can add their own time off. {freePlan} and {smallPlan} include up to {staff} people; {bigPlan} is unlimited.",
  "business.faq.contract.q": "Is there a contract?",
  "business.faq.contract.a":
    "No contract and no minimum term. Cancel whenever you like and you keep the paid features until the end of the period you have paid for, then drop back to the free {freePlan} plan with all your data intact.",
  "business.seo.industries": "Built for your industry",
  "business.seo.features": "Explore features",
  "business.seo.industryLink": "Software for {industry}",
  "business.cta.headline": "Join the platform built for beauty businesses",
  "business.cta.sub": "Set up your profile in minutes. Free to start, no card required.",
  "business.cta.label": "List your business",
  "business.wa.label": "Chat with us on WhatsApp",
  "business.wa.message": "Hi Turkan Abla, I'd like help listing my business.",
  "contact.wa.label": "Businesses: WhatsApp us",
  "contact.wa.message": "Hi Turkan Abla, I'd like help listing my business.",

  // -------------------------------------------------------------------------
  // /business/features
  // -------------------------------------------------------------------------
  "businessFeatures.metaTitle": "Features | Turkan Abla for Business",
  "businessFeatures.metaDescription":
    "Everything included in Turkan Abla business software — booking calendar, team management, beauty CRM, payments, reminders, marketing tools, reviews and reports.",
  "businessFeatures.eyebrow": "Turkan Abla for Business",
  "businessFeatures.headline": "Every tool your business needs, in one place",
  "businessFeatures.sub":
    "From the first booking to the fifth rebooking: see what each plan includes.",
  "businessFeatures.cat.bookings": "Bookings & Calendar",
  "businessFeatures.cat.team": "Team",
  "businessFeatures.cat.clients": "Clients & Marketing",
  "businessFeatures.cat.payments": "Payments & Reports",
  "businessFeatures.cta.headline": "See it with your own services in place",
  "businessFeatures.cta.sub": "Set up free in minutes — no card required.",
  "pricing.upgradeExisting": "Already listed? Upgrade from your dashboard",
  "partnersPage.title": "Become a founding partner | Turkan Abla",
  "partnersPage.description": "Founding partners: a featured spot at launch for the first 50 businesses, {trialMonths} months free on {smallPlan} or {bigPlan}, and no commission, ever.",
  "partnersPage.badge": "Founding partners · first 50 only",
  "partnersPage.heading": "Fill your quiet slots. Get booked online.",
  "partnersPage.sub": "Turkan Abla is the booking platform for Turkish- and English-speaking beauty and wellness professionals, wherever they work.",
  "partnersPage.offer": "{trialMonths} months free",
  "partnersPage.offerSub": "on {smallPlan} or {bigPlan}, as for every new business, plus a featured spot at launch and no commission on any booking, ever. We set up your profile for you.",
  "partnersPage.jump": "Claim my spot ↓",
  "partnersPage.point1": "24/7 online booking from Instagram and Google",
  "partnersPage.point2": "Automatic reminders that cut no-shows",
  "partnersPage.point3": "Deals that fill your quiet times",
  "partnersPage.point4": "Listed in English and Turkish",
  "partnersPage.form.business": "Business name",
  "partnersPage.form.businessPh": "e.g. Glow by Elif",
  "partnersPage.form.name": "Your name",
  "partnersPage.form.namePh": "First and last name",
  "partnersPage.form.email": "Email",
  "partnersPage.form.emailPh": "you@example.com",
  "partnersPage.form.phone": "WhatsApp number",
  "partnersPage.form.phonePh": "+44 7… or +90 5…",
  "partnersPage.form.what": "What do you do?",
  "partnersPage.form.cat.hair": "Hair",
  "partnersPage.form.cat.nails": "Nails",
  "partnersPage.form.cat.lashes_brows": "Lashes & brows",
  "partnersPage.form.cat.makeup": "Makeup",
  "partnersPage.form.cat.skin": "Skin",
  "partnersPage.form.cat.massage": "Massage",
  "partnersPage.form.cat.other": "Other",
  "partnersPage.form.consent": "Send me launch news and tips (optional).",
  "partnersPage.form.cta": "Claim my {trialMonths} free months",
  "partnersPage.form.sending": "Saving your spot…",
  "partnersPage.form.fine": "No card needed. Cancel any time. We only use your details to set up your account.",
  "partnersPage.form.doneTitle": "You’re in",
  "partnersPage.form.doneBody": "Your founding spot is saved. We’ll message you on WhatsApp within 48 hours to set up your profile for you.",
  "partnersPage.form.doneWa": "Message us on WhatsApp now",
  "partnersPage.form.error": "Something went wrong. Please try again.",
  "comingSoon.title": "Coming soon | Turkan Abla",
  "comingSoon.description": "Turkan Abla is almost here: find Turkish-speaking beauty professionals anywhere, and book them in a few taps.",
  "comingSoon.eyebrow": "Beauty and wellness appointments",
  "comingSoon.heading": "Coming soon",
  "comingSoon.body": "We are getting ready to open. Soon you can find Turkish-speaking beauty professionals and book them in a few taps.",
  "comingSoon.point1": "Book in minutes",
  "comingSoon.point2": "Quiet-time deals",
  "comingSoon.point3": "Verified reviews",
  "comingSoon.follow": "Follow us for launch news",
} as const;

const tr: TrOf<typeof en> = {
  // -------------------------------------------------------------------------
  // Ortak pazarlama bileşenleri
  // -------------------------------------------------------------------------
  "shell.startFree": "Ücretsiz başla",
  "shell.seePricing": "Fiyatları gör",
  "shell.comparePlans": "Planları karşılaştır",
  "shell.faqTitle": "Sıkça sorulan sorular",
  "shell.testimonialsTitle": "Güzellik uzmanları ne diyor?",
  "shell.whatsIncluded": "Neler dahil",
  "shell.relatedFeatures": "İlgili özellikler",
  "shell.featureCtaSub": "Başlamak ücretsiz. Kart bilgisi gerekmez.",

  "staticPage.lastUpdated": "Son güncelleme: {date}",
  "staticPage.contents": "İçindekiler",
  "staticPage.questionsPrefix": "Bir sorunuz varsa",
  "staticPage.questionsLink": "bize ulaşın",
  "staticPage.questionsSuffix": "— ekibimiz memnuniyetle yardımcı olur.",
  "staticPage.turkishNotice":
    "Bu Türkçe çeviri yalnızca bilgilendirme amaçlıdır. Bu belgenin hukuken bağlayıcı sürümü İngilizce metindir.",

  "planCard.mostPopular": "En popüler",
  "planCard.yourPlan": "Planınız",

  // -------------------------------------------------------------------------
  // Rakip karşılaştırması
  // -------------------------------------------------------------------------
  "competitor.heading": "Rakiplerle karşılaştırma",
  "competitor.intro": "Ücretsiz başlayın, büyüdükçe sabit aylık fiyata geçin ve hiçbir randevu için komisyon ödemeyin. Aşağıda Turkan Abla’yı bilinen iki alternatifle karşılaştırabilirsiniz.",
  "competitor.bestValue": "En avantajlı",
  "competitor.showAll": "Karşılaştırmanın tamamını göster",
  "competitor.cell.yes": "Var",
  "competitor.cell.no": "Yok",
  "competitor.disclaimer":
    "Karşılaştırma, Kasım 2026 itibarıyla Birleşik Krallık’ta kamuya açık bilgilere dayanmaktadır; rakiplerin özellikleri ve fiyatları zamanla değişir ve bölgeye göre farklılık gösterir, bu nedenle güncel koşullarını kontrol etmenizi öneririz. Treatwell fiyatları, Treatwell’in yayımladığı şekilde KDV hariç gösterilmiştir. Fresha ve Treatwell kendi sahiplerinin ticari markalarıdır ve Turkan Abla ile bağlantılı değildir.",

  // Shown in place of the switch to a signed-in business: its registered
  // country decides its pricing (src/lib/pricingModel.ts), never the language.

  "competitor.row.price.label": "Aylık ücret",
  "competitor.row.price.ta":
    "{freePlan} planında ücretsiz ya da {smallPlan} planında ayda {smallMonthly}, {bigPlan} planında ayda {bigMonthly} — ekibiniz dahil",
  "competitor.row.price.fresha":
    "Ayda £14.95 (Independent, randevu verebilen 1 kişi) ya da randevu verebilen her ekip üyesi için ayda £9.95",
  "competitor.row.price.treatwell":
    "Connect Freelancer ayda £9.99, Connect Advanced ayda £24.99 ya da Expert ayda £59 (KDV hariç)",

  "competitor.row.freePlan.label": "Ücretsiz plan",
  "competitor.row.freePlan.ta":
    "Evet — {freePlan} planı: ayda {freeBookings} randevu, en fazla {freeStaff} çalışan, kart bilgisi ve süre sınırı olmadan",
  "competitor.row.freePlan.fresha": "Hayır — ücretsiz plan kaldırıldı",
  "competitor.row.freePlan.treatwell": "Hayır — artık abonelik zorunlu",

  "competitor.row.newClient.label": "Pazar yerinden gelen yeni müşteri ücreti",
  "competitor.row.newClient.ta": "Komisyon yok, hiçbir planda",
  "competitor.row.newClient.fresha": "Pazar yerinden gelen her yeni müşteri için tek seferlik %20 ücret (en az £4)",
  "competitor.row.newClient.treatwell": "Müşterinin pazar yerinden aldığı ilk randevuda %35 + KDV komisyon",

  "competitor.row.repeat.label": "Tekrar gelen pazar yeri müşterileri",
  "competitor.row.repeat.ta": "Komisyon yok",
  "competitor.row.repeat.fresha": "Ek yeni müşteri ücreti yok",
  "competitor.row.repeat.treatwell": "Tekrar randevularda %0 komisyon",

  "competitor.row.card.label": "Kart işlem ücreti",
  "competitor.row.card.ta": "Kendi Stripe hesabınıza, Stripe’ın standart ücretleriyle ödenir; biz hiçbir ek ücret almayız",
  "competitor.row.card.fresha": "%1,2 + 20p’den başlar",
  "competitor.row.card.treatwell": "Burada karşılaştırılmadı — Treatwell’in koşullarını kontrol edin",

  "competitor.row.ownLink.label": "Kendi bağlantınızdan veya widget’ınızdan gelen randevular",
  "competitor.row.ownLink.ta": "Komisyon yok",
  "competitor.row.ownLink.fresha": "Ödeme işlem ücretleri yine de geçerli",
  "competitor.row.ownLink.treatwell": "Kendi kanalınızdaki widget üzerinden düşük veya sıfır komisyon",

  "competitor.row.cash.label": "Nakit ve işletmede alınan randevular",
  "competitor.row.cash.ta": "Hiçbir zaman komisyon yok",
  "competitor.row.cash.fresha": "Pazar yeri ücreti yok; POS özellikleri ücretli olabilir",
  "competitor.row.cash.treatwell": "Pazar yerinden gelen müşterilerde komisyon uygulanabilir",

  "competitor.row.core.label": "Çevrimiçi randevu, takvim ve çalışan programları",
  "competitor.row.emailReminders.label": "E-posta hatırlatmaları ücretsiz dahil",

  "competitor.row.sms.label": "SMS hatırlatmaları (yakında)",
  "competitor.row.sms.ta": "{smallPlan} ve {bigPlan} planlarında yakında",
  "competitor.row.sms.fresha": "Mesaj başına ücretli",
  "competitor.row.sms.treatwell": "Aboneliğe dahil",

  "competitor.row.giftCards.label": "Hediye kartları, fırsatlar ve sadakat puanları",

  "competitor.row.community.label": "Türkçe ve İngilizce konuşan topluluk",
  "competitor.row.community.ta":
    "Nerede çalışırlarsa çalışsınlar, Türkçe konuşan güzellik uzmanları düşünülerek kuruldu",

  "competitor.row.verified.label": "Yalnızca doğrulanmış değerlendirmeler",
  "competitor.row.verified.ta": "Değerlendirmeler yalnızca tamamlanmış randevulardan gelir",


  // -------------------------------------------------------------------------
  // Sektör sayfaları şablonu
  // -------------------------------------------------------------------------
  "industry.eyebrow": "{industry} için yazılım",
  "industry.builtFor": "{industry} için, çalışma biçiminize göre tasarlandı",
  "industry.screenshot": "{industry} için Turkan Abla paneli",
  "industry.howItWorks": "Nasıl çalışır?",
  "industry.everything": "İhtiyacınız olan her şey dahil",
  "industry.ctaSub": "Ayda {count} randevuyla ücretsiz başlayın. Hiçbir randevudan komisyon yok.",

  // -------------------------------------------------------------------------
  // /about
  // -------------------------------------------------------------------------
  "about.metaTitle": "Hakkımızda | Turkan Abla",
  "about.metaDescription":
    "Turkan Abla’yı tanıyın: dünyanın her yerinde Türkçe konuşan güzellik uzmanlarını bulun ve birkaç dokunuşla randevu alın.",
  "about.eyebrow": "Hikâyemiz",
  "about.title": "Turkan Abla Hakkında",
  "about.intro":
    "Dünyanın her yerinde Türkçe konuşan güzellik uzmanlarını bulup kolayca randevu alabileceğiniz bir yer kuruyoruz; bu uzmanlara da işlerini büyütecek araçları veriyoruz.",
  "about.mission.title": "Misyonumuz",
  "about.mission.p1":
    "Turkan Abla, nerede çalışırlarsa çalışsınlar Türkçe ve İngilizce konuşan güzellik uzmanları için kuruldu. Dünyanın her yerindeki Türkçe konuşan uzmanlar çevrimiçi randevu kabul edebilir. Müşteriler de kendilerini anlayan birini kolayca bulup randevu alabilir.",
  "about.mission.p2":
    "Adil ücretlere inanıyoruz: müşteriler gördükleri fiyatı öder, üzerine randevu ücreti eklenmez; işletmeler de ne ödeyeceklerini ödemeden önce bilir. Burası, her gün kullanan uzmanlar ve müşterilerle birlikte, yine onlar için kurulmuş, topluluk öncelikli bir pazar yeridir.",
  "about.what.title": "Ne yapıyoruz?",
  "about.what.body": "Turkan Abla, müşterileri ve işletmeleri buluşturan bir pazar yeridir. Müşteriler yakınlarındaki güzellik ve bakım hizmetlerini kolayca bulur, karşılaştırır ve randevu alır. Salonlar ve bağımsız uzmanlar randevu, ekip ve pazarlama araçlarına ve çevrimiçi bir mağazaya sahip olur. İşletmeler yazılım için ödeme yapar; ücretsiz bir plan da vardır. Randevularından hiçbir zaman komisyon almayız.",
  "about.why.title": "Neden varız?",
  "about.why.body": "Bir güzellik randevusu almak, hizmetin kendisi kadar özenli olmalıdır. Alanında çok iyi olan pek çok yerel uzmanı bulmak zordur, randevu almak daha da zordur. Onları çevrimiçi dünyaya taşıyoruz; net fiyatlar ve gerçek müşterilerin değerlendirmeleri sayesinde müşteriler güvenle randevu alır.",
  "about.standards.title": "Standartlarımız",
  "about.standards.body":
    "Her uzmanı, profili yayına girmeden önce kontrol ederiz. Sayıdan çok kaliteye önem veririz; böylece güvenle randevu alırsınız.",
  "about.cta.title": "Başlamanın iki yolu",
  "about.cta.body": "İster bir sonraki randevunuzu alın, ister o hizmeti veren işletmeyi yönetin — Turkan Abla ikisi için de tasarlandı.",
  "about.cta.find": "Randevu bul",
  "about.cta.list": "İşletmenizi ücretsiz ekleyin",

  // -------------------------------------------------------------------------
  // /blog
  // -------------------------------------------------------------------------
  "blog.metaTitle": "Blog | Turkan Abla",
  "blog.metaDescription": "Turkan Abla ekibinden güzellik, bakım ve işletme önerileri.",
  "blog.eyebrow": "Yazılar",
  "blog.title": "Turkan Abla Blogu",
  "blog.intro":
    "Müşteriler için trendler, bakım rehberleri ve ipuçları; güzellik işletmeleri için de büyüme tavsiyeleri.",
  "blog.comingSoon.title": "Çok yakında",
  "blog.comingSoon.body": "Hikâyeler, rehberler ve uzman tavsiyeleri hazırlıyoruz. Bu arada:",
  "blog.comingSoon.venues": "Yakınınızdaki işletmeleri keşfedin",
  "blog.comingSoon.offers": "Güncel özel fırsatlara göz atın",

  // -------------------------------------------------------------------------
  // /contact
  // -------------------------------------------------------------------------
  "contact.metaTitle": "İletişim | Turkan Abla",
  "contact.metaDescription":
    "Destek, iş birliği veya basın talepleri için Turkan Abla ekibiyle iletişime geçin.",
  "contact.eyebrow": "Yardıma hazırız",
  "contact.title": "Bize ulaşın",
  "contact.intro":
    "Randevusuyla ilgili sorusu olan bir müşteri de olsanız, bizimle çalışmak isteyen bir işletme de olsanız, bize yazmanızdan memnuniyet duyarız.",
  "contact.general.title": "Genel ve destek",
  "contact.business.title": "İşletme ve iş birlikleri",
  "contact.response.title": "Yanıt süreleri",
  "contact.response.body":
    "Tüm talepleri pazartesiden cumaya bir iş günü içinde yanıtlamayı hedefliyoruz.",

  // -------------------------------------------------------------------------
  // /help
  // -------------------------------------------------------------------------
  "help.metaTitle": "Yardım ve Destek | Turkan Abla",
  "help.metaDescription":
    "Randevu, ödeme ve Turkan Abla’yı müşteri ya da işletme olarak kullanma hakkında sık sorulan soruların yanıtları.",
  "help.eyebrow": "Yardım Merkezi",
  "help.title": "Yardım ve Destek",
  "help.intro":
    "En sık sorulan soruların yanıtlarını aşağıda bulabilirsiniz. Başka bir sorunuz olursa bize yazmanız yeterli.",

  "help.faq.book.q": "Nasıl randevu alırım?",
  "help.faq.book.a":
    "Keşfet veya Arama bölümünden bir uzman bulun, profilini açın, bir hizmet ve müsait bir saat seçip onaylayın. Onayı e-posta ile alırsınız.",
  "help.faq.account.q": "Randevu almak için hesap gerekli mi?",
  "help.faq.account.a":
    "Evet. Ücretsiz bir müşteri hesabıyla randevularınızı yönetir, bilgilerinizi kaydeder ve ziyaretinizden sonra değerlendirme bırakırsınız.",
  "help.faq.cancel.q": "Randevumu iptal edebilir veya erteleyebilir miyim?",
  "help.faq.cancel.a":
    "Yaklaşan randevularınızı görmek için müşteri panelinizde Randevularım bölümünü açın. Buradan iptal edebilir veya erteleyebilirsiniz. Her işletme kendi bildirim süresini belirler; bu süreyi randevu alırken görürsünüz.",
  "help.faq.payments.q": "Ödemeler nasıl işler?",
  "help.faq.payments.a": "Randevu ücreti yoktur. İster çevrimiçi ister işletmede ödeyin, gösterilen fiyatı ödersiniz.",
  "help.faq.klarna.q": "Klarna ile ödeyebilir miyim?",
  "help.faq.klarna.a": "Şu anda hayır. Bir işletme randevu alırken kaporayı ya da ücretin tamamını ödemenizi istediğinde kartla ödersiniz; ödeme doğrudan işletmenin kendi Stripe hesabına geçer. Fırsatlar, hediye kartları ve mağaza siparişleri Stripe’ın kendi ödeme sayfasını kullanır ve hangi ödeme yöntemlerinin görüneceğine o sayfa karar verir.",
  "help.faq.giftCards.q": "Hediye kartları nasıl çalışır?",
  "help.faq.giftCards.a":
    "Hediye kartını işletmenin sayfasından satın alın. Kart 365 gün geçerlidir. Kodu işletmede gösterin ya da işletmenin çevrimiçi mağazasında ödeme yaparken girin. Bakiye bitene kadar parça parça harcayabilirsiniz. Hediye kartıyla sitede randevu ödemesi henüz yapılamaz.",
  "help.faq.review.q": "Değerlendirme bırakabilir miyim?",
  "help.faq.review.a":
    "Evet, ancak yalnızca tamamlanmış bir randevunun ardından — bu kural, değerlendirmelerin gerçek ve diğer müşteriler için faydalı kalmasını sağlar.",
  "help.faq.offers.q": "Özel fırsatlar nasıl çalışır?",
  "help.faq.offers.a":
    "İşletmeler sınırlı süreli fırsatlarını Fırsatlar sayfamızda yayımlar. Ayrıntıları, indirimi ve son kullanma tarihini görmek için fırsatı açın, ardından doğrudan işletmeden randevu alın.",
  "help.faq.join.q": "İşletmeler Turkan Abla’ya nasıl katılır?",
  "help.faq.join.a": "Güzellik ve bakım alanındaki her işletme, işletme giriş sayfasından ücretsiz kayıt olabilir. {freePlan} planı ayda {freeBookings} randevu ve en fazla {freeStaff} çalışan içerir; kart bilgisi ve süre sınırı yoktur. {smallPlan} planı ayda {smallMonthly} karşılığında sınırsız randevu, çevrimiçi mağaza ve SMS hatırlatmaları (yakında) sunar; {bigPlan} planı ise ayda {bigMonthly} karşılığında sınırsız çalışan ve sınırsız fırsat sunar. İlk ücretli planınız {trialMonths} ay ücretsizdir. Hiçbir planda komisyon yoktur.",
  "help.faq.staff.q": "Bir işletme çalışan hesabı ekleyebilir mi?",
  "help.faq.staff.a":
    "Evet. {freePlan} ve {smallPlan} planlarında kendi girişi olan en fazla {freeStaff} çalışan olabilir, {bigPlan} planında ise sınırsız. Böylece her çalışan kendi takvimini yönetebilir.",
  "help.faq.support.q": "Destek ekibine nasıl ulaşırım?",
  "help.faq.support.a": "support@turkanabla.com adresine yazın ya da iletişim sayfamızı kullanın; bir iş günü içinde yanıt veririz.",

  "help.jobs.title": "Müşteri talepleri",
  "help.jobs.customers.title": "Talep oluşturma",
  "help.jobs.customers.p1":
    "Kimi seçeceğinizden emin değil misiniz? Hesabınızdan bir talep oluşturun: hizmeti seçin, ne istediğinizi, ne zaman (bir tarih ve zaman dilimi ya da “Tarihim esnek”) ve nerede istediğinizi yazın; isterseniz bütçe ve en fazla üç örnek fotoğraf ekleyin. Talep oluşturmak ücretsizdir.",
  "help.jobs.customers.p2":
    "Bu hizmeti sunan ve {smallPlan} ya da {bigPlan} planını kullanan yakınınızdaki işletmeler size teklif gönderebilir: bir fiyat, önerilen tarih ve saat ve kısa bir mesaj. İşletmeler talebinizi görür, ancak adınızı ve iletişim bilgilerinizi göremez. Yeni bir teklif geldiğinde size e-posta göndeririz.",
  "help.jobs.customers.p3":
    "Beğendiğiniz teklifi kabul ettiğinizde normal bir randevuya dönüşür; her zamanki onay ve hatırlatmalar gelir. İşletme çevrimiçi kapora alıyorsa kaporayı kabul ederken ödersiniz. Teklifleri reddedebilir ya da talebi istediğiniz zaman kapatabilirsiniz. Talep {days} gün sonra ya da istediğiniz gün geçtiğinde kendiliğinden kapanır.",
  "help.jobs.customers.link": "Talep oluştur",
  "help.jobs.business.title": "Taleplere teklif gönderme",
  "help.jobs.business.p1":
    "Müşteri talepleri {smallPlan} ve {bigPlan} planlarına dahildir. Şehrinizdeki ve sunduğunuz hizmetlerdeki açık talepleri görmek için panelinizdeki Müşteri talepleri sekmesini açın. {smallPlan} planında ayda {smallBids} teklif, {bigPlan} planında sınırsız teklif hakkı vardır. {freePlan} planına müşteri talepleri dahil değildir.",
  "help.jobs.business.p2":
    "Her talebe bir teklif gönderin: fiyatınız, bir tarih ve saat ve kısa bir mesaj. Talep açıkken teklifinizi düzenleyebilir ya da geri çekebilirsiniz; teklif verdiğiniz her talep, geri çekseniz bile aylık hakkınızdan bir kez düşülür. Teklifleri yalnızca işletme sahibi gönderebilir.",
  "help.jobs.business.p3": "Müşteri kabul ettiğinde bu, bilgileriyle birlikte takviminizde bir randevuya dönüşür. Bu randevudan komisyon alınmaz. Diğer işletmelerin fiyatları size hiçbir zaman gösterilmez; yalnızca bir talebe kaç teklif geldiğini görürsünüz.",
  "help.crm.title": "E-posta ve SMS pazarlaması",
  "help.crm.p1": "Turkan Abla’daki her işletmenin panelinde bir müşteri yönetim aracı (CRM) vardır. Müşteri profillerinde ziyaretler, harcama, notlar ve etiketler tutulur. CSV dosyası içe aktarabilir, müşterileri gruplara ayırabilir, e-posta ve SMS kampanyaları gönderebilirsiniz. Doğum günleri, bir süredir gelmeyen müşteriler ve değerlendirme istekleri için otomatik mesajlar da kurabilirsiniz.",
  "help.crm.p2":
    "Mesajlar önceden ödenen kredilerle gönderilir: e-posta paketleri {emailCount} e-posta için {emailPack} fiyatından, SMS ise SMS başına {smsPerText}p’den başlar (uzun bir mesaj birden fazla kredi kullanabilir). {smallPlan} planında ayda {small}, {bigPlan} planında {big} ücretsiz e-posta dahildir ve kredilerinizden önce kullanılır. Krediniz bitince gönderim durur; hiçbir zaman ek ücret ödemezsiniz.",
  "help.crm.consent.title": "Sade bir dille izin kuralları",
  "help.crm.consent.p1":
    "Pazarlama mesajlarını yalnızca sizden haber almayı kabul eden müşterilere, e-posta ve SMS için ayrı ayrı gönderebilirsiniz. Bu izni müşterinin kartına kaydedin ya da izin sütunları olan bir listeyi içe aktarırken onay kutusunu işaretleyin. İzni olmayan müşteriler aktarılır ama hiçbir zaman kampanya almaz.",
  "help.crm.consent.p2":
    "Her e-postada ve her SMS’te bir abonelikten çıkma bağlantısı bulunur. Abonelikten çıkma hemen ve yalnızca sizin işletmeniz için geçerli olur; abonelikten çıkan bir müşteriyi kimse yeniden abone yapamaz. SMS’ler 21:00 ile 08:00 arasında hiçbir zaman gönderilmez.",
  "help.crm.consent.p3":
    "Pazarlama SMS’leri yalnızca Birleşik Krallık ve AB cep telefonlarına gider. Türkiye’ye gönderilen ticari mesajların gönderen işletmenin kendi İYS (İleti Yönetim Sistemi) hesabına kayıtlı olması gerektiğinden +90 numaralar listeye dahil edilmez. Sessiz saatler müşterinin yerel saatine göre uygulanır.",
  "help.crm.consent.p4":
    "E-postalar pazarlama adresimizden “İşletmenizin adı via Turkan Abla” adıyla gönderilir; yanıtlar kendi e-posta adresinize gelir.",
  "help.payments.title": "Ödemeler",
  "help.payments.body": "Ödemeler güvenli şekilde işlenir. Kart bilgileriniz Stripe tarafından işlenir ve sunucularımızda hiçbir zaman saklanmaz. İşletmeye göre randevu alırken kartla ya da randevunuzda yüz yüze ödersiniz. Kartla ödediğinizde ödeme doğrudan işletmenin kendi Stripe hesabına geçer. Randevu ücreti hiçbir zaman eklenmez; gösterilen fiyatı birebir ödersiniz. Kapora ya da iptal koşulları onaylamadan önce gösterilir.",
  "help.gettingPaid.title": "Ödeme alma (işletmeler için)",
  "help.gettingPaid.intro":
    "Stripe’ın işletmelere hesap açtığı her yerde işletmeler, müşteriler randevu alırken çevrimiçi ödeme alabilir. Ödemeler Stripe üzerinden geçer ve Stripe parayı banka hesabınıza yatırır. Kurulumu işletme panelinizdeki Kazançlar sekmesinden yapın.",
  "help.gettingPaid.stepsTitle": "Nasıl bağlanır?",
  "help.gettingPaid.step1": "Kazançlar sekmesini açın ve “Banka hesabını Stripe’a bağla” düğmesine basın.",
  "help.gettingPaid.step2": "Stripe’ın kısa formunu doldurun. Ardından Stripe bilgilerinizi doğrular ve sizden bir bilgi daha isteyebilir.",
  "help.gettingPaid.step3": "Stripe kontrolü bitirdiğinde müşteriler çevrimiçi ödeme yapabilir ve her ödeme Kazançlar sekmesinde görünür.",
  "help.gettingPaid.asks":
    "Stripe; işletme sahibinin fotoğraflı kimliğini, paranın yatırılacağı banka hesabını ve temel işletme bilgilerini ister. Bu bilgileri Stripe’ın sitesinde girersiniz: Turkan Abla banka bilgilerinizi ya da kimliğinizi hiçbir zaman görmez ve saklamaz.",
  "help.gettingPaid.when":
    "Stripe aktarımları size özel aktarım takviminize göre yapar; bu takvim ülkenize ve hesabınıza bağlıdır. Takvimi ve her aktarımı Kazançlar sekmesindeki “Aktarımları Stripe’ta gör” düğmesiyle görebilirsiniz.",
  "help.gettingPaid.commission": "Turkan Abla komisyon almaz. Müşteri kartla ödediğinde ödemenin tamamı kendi Stripe hesabınıza geçer; Stripe kendi kart işlem ücretini alır ve bu sizinle Stripe arasındadır. Yerinde ödenen randevular Stripe’tan hiç geçmez.",
  "help.gettingPaid.refunds": "Bir müşteriye iade yaparsanız tutar Stripe bakiyenizden geri alınır. Hiçbir pay almadığımız için iade edilecek bir payımız da yoktur.",
  "help.gettingPaid.turkey": "Kartla ödeme için Stripe hesabı gerekir. Stripe’ın işletmelere henüz hesap açmadığı yerlerde müşteriler ödemeyi işletmenizde yapar. Planlar her yerde aynıdır ve komisyon yoktur.",
  "help.support.title": "Hâlâ yardım gerekiyor mu?",
  "help.support.p1": "Destek ekibimize istediğiniz zaman",
  "help.support.p2": "adresinden ya da",
  "help.support.link": "iletişim sayfamız",
  "help.support.p3": " üzerinden ulaşabilirsiniz.",

  // -------------------------------------------------------------------------
  // /how-it-works
  // -------------------------------------------------------------------------
  "howItWorks.metaTitle": "Nasıl Çalışır? | Turkan Abla",
  "howItWorks.metaDescription": "Turkan Abla’da güzellik randevularını nasıl bulup alacağınızı ve işletmelerin nasıl başladığını görün.",
  "howItWorks.eyebrow": "Kolaylık için tasarlandı",
  "howItWorks.title": "Nasıl çalışır?",
  "howItWorks.intro": "Güzellik ve bakım randevusu almak kolay olmalı. Turkan Abla’nın müşteriler ve işletmeler için nasıl çalıştığı aşağıda anlatılıyor.",
  "howItWorks.clients.title": "Müşteriler için",
  "howItWorks.step1.title": "1. Keşfedin",
  "howItWorks.step1.text": "Hizmete, bölgeye ve posta koduna göre arayarak yakınınızdaki uzmanları bulun.",
  "howItWorks.step2.title": "2. Randevu alın",
  "howItWorks.step2.text": "Hizmeti, kimden hizmet almak istediğinizi ve size uyan saati seçin.",
  "howItWorks.step3.title": "3. Keyfini çıkarın",
  "howItWorks.step3.text":
    "Randevunuza gelin ve bakımınızın keyfini çıkarın. Ziyaretinizden sonra bırakacağınız değerlendirme, başkalarının güvenle randevu almasına yardımcı olur.",
  "howItWorks.readyPrefix": "Başlamak için",
  "howItWorks.readyLink": "yakınınızdaki salonları bulun",
  "howItWorks.business.title": "İşletmeler için",
  "howItWorks.business.body": "Profilinizi dakikalar içinde oluşturun. Hizmetlerinizi, çalışanlarınızı ve çalışma saatlerinizi ekleyin; randevu kabul etmeye ve çevrimiçi ürün satmaya başlayın. Ayda {count} randevuyla ücretsiz başlayın ve büyüdükçe planınızı yükseltin. Her randevunun tamamı size kalır.",
  "howItWorks.business.linkPricing": "Fiyatları ve özellikleri görün",
  "howItWorks.business.or": "ya da",
  "howItWorks.business.linkPartner": "iş birliği yapın",

  // -------------------------------------------------------------------------
  // /sitemap
  // -------------------------------------------------------------------------
  "sitemap.metaTitle": "Site Haritası | Turkan Abla",
  "sitemap.metaDescription": "Turkan Abla’daki tüm ana sayfalar tek bir yerde.",
  "sitemap.eyebrow": "Gezinme",
  "sitemap.title": "Site Haritası",
  "sitemap.intro": "Turkan Abla’daki tüm ana sayfalar tek bir yerde.",
  "sitemap.group.explore": "Keşfet",
  "sitemap.group.business": "İşletmeler için",
  "sitemap.group.account": "Hesap",
  "sitemap.group.company": "Kurumsal",
  "sitemap.group.legal": "Destek ve yasal",
  "sitemap.link.home": "Ana Sayfa",
  "sitemap.link.discover": "Salonları keşfedin",
  "sitemap.link.services": "Hizmetlere göz atın",
  "sitemap.link.offers": "Özel fırsatlar",
  "sitemap.link.salons": "Salonlar",
  "sitemap.link.professionals": "Uzmanlar",
  "sitemap.link.giftCards": "Hediye kartları",
  "sitemap.link.businessSoftware": "İşletme yazılımı",
  "sitemap.link.features": "Özellikler",
  "sitemap.link.pricing": "Fiyatlar",
  "sitemap.link.businessLogin": "İşletme girişi",
  "sitemap.link.customerPortal": "Müşteri hesabı",
  "sitemap.link.businessPortal": "İşletme paneli",
  "sitemap.link.about": "Hakkımızda",
  "sitemap.link.howItWorks": "Nasıl çalışır?",
  "sitemap.link.blog": "Blog",
  "sitemap.link.contact": "İletişim",
  "sitemap.link.help": "Yardım ve destek",
  "sitemap.link.privacy": "Gizlilik politikası",
  "sitemap.link.terms": "Kullanım koşulları",

  // -------------------------------------------------------------------------
  // /privacy - resmî üslup; hiçbir yükümlülük, hak veya açıklama değişmedi
  // -------------------------------------------------------------------------
  "privacy.metaTitle": "Gizlilik Politikası | Turkan Abla",
  "privacy.metaDescription":
    "Turkan Abla’nın kişisel verilerinizi nasıl topladığı, kullandığı ve koruduğu.",
  "privacy.eyebrow": "Yasal",
  "privacy.title": "Gizlilik Politikası",
  "privacy.intro":
    "Bu politika, hangi kişisel verileri topladığımızı, bunları neden topladığımızı ve sahip olduğunuz seçenekleri açıklar. Turkan Abla’yı kullanan müşteriler, işletmeler ve çalışanlar için geçerlidir.",
  "privacy.who.title": "Biz kimiz?",
  "privacy.who.p1":
    "turkanabla.com platformu, İngiltere’de şahıs işletmesi olarak faaliyet gösteren Umit Bozdag (adres: 19 Handa Walk, London N1 2RF, Birleşik Krallık) tarafından Turkan Abla ticari adıyla işletilmektedir (“Turkan Abla”, “biz”). Aşağıda açıklanan hesap, randevu ve kullanım verileri bakımından veri sorumlusu sıfatıyla hareket ederiz. Gizlilikle ilgili sorularınız için iletişim adresimiz:",
  "privacy.who.p2": ".",
  "privacy.collect.title": "Topladığımız bilgiler",
  "privacy.collect.accountLabel": "Hesap bilgileri",
  "privacy.collect.accountBody":
    "ad, takma ad, e-posta adresi, isteğe bağlı telefon numarası ve isteğe bağlı doğum tarihi veya doğum günü (yaş kontrolleri ve doğum günü fırsatları için). İşletmeler için ayrıca yasal unvan, şirket sicil numarası ve adres dahil işletme bilgilerini tutarız.",
  "privacy.collect.ageLabel": "Kayıt sırasında yaş kontrolü",
  "privacy.collect.ageBody":
    "hesap oluştururken doğum tarihinizi sorarız; müşterilerin 16, işletme sahiplerinin 18 yaşını doldurmuş olduğunu kontrol etmek için. İşletme sahipleri için doğum tarihini değil, yalnızca kontrolün yapıldığını ve ne zaman yapıldığını saklarız. Müşterilerin doğum tarihi profillerinde tutulur. Kayıt yaş nedeniyle reddedilirse bununla ilgili hiçbir bilgi saklamayız.",
  "privacy.collect.bookingLabel": "Randevu ve işlem verileri",
  "privacy.collect.bookingBody": "alınan hizmetler, randevu saatleri ve ilgili geçmiş.",
  "privacy.collect.paymentLabel": "Ödeme verileri",
  "privacy.collect.paymentBody":
    "ödeme sağlayıcımız (Stripe) tarafından işlenir. Kart numaranızın tamamını saklamayız.",
  "privacy.collect.usageLabel": "Kullanım verileri",
  "privacy.collect.usageBody":
    "hizmeti işletmek ve geliştirmek için kullanılan cihaz, tarayıcı ve etkileşim verileri.",
  "privacy.cookies.title": "Çerezler",
  "privacy.cookies.p1":
    "Siteyi işletmek için kesinlikle gerekli çerezleri, analitik çerezleri ise yalnızca önceden alınmış onayınızla kullanırız. Kullandığımız her çerez ve cihaz depolama öğesi, amacı ve süresiyle birlikte",
  "privacy.cookies.link": "çerez politikamızda",
  "privacy.cookies.p2":
    " listelenmiştir; tercihlerinizi de istediğiniz zaman oradan değiştirebilir veya geri çekebilirsiniz.",
  "privacy.use.title": "Bilgilerinizi nasıl kullanıyoruz?",
  "privacy.use.body":
    "Verilerinizi; hizmeti sunmak ve güvenliğini sağlamak, randevu ve ödemeleri işlemek, işlemsel mesajlar (doğrulama ve randevu onayları gibi) göndermek, dolandırıcılığı önlemek ve yasal yükümlülüklere uymak için kullanırız. Birleşik Krallık GDPR kapsamındaki hukuki dayanaklarımız rızanız, sizinle olan sözleşmemizin ifası ve meşru menfaatlerimizdir.",
  "privacy.marketing.title": "Pazarlama iletileri",
  "privacy.marketing.body":
    "Onayınızla Turkan Abla; adınızı, e-posta adresinizi ve cep telefonu numaranızı, platformdaki hizmetlerle ilgili fırsat ve haberleri e-posta ve SMS ile göndermek için kullanır. Her kanal için ayrı onay alınır ve onay vermek hiçbir zaman hizmeti kullanmanın koşulu değildir. Onayınızı istediğiniz zaman hesap ayarlarınızdan veya herhangi bir pazarlama e-postasındaki abonelikten çıkma bağlantısı üzerinden geri çekebilirsiniz; geri çekme anında geçerli olur. Onayın ne zaman verildiğine veya geri çekildiğine, hangi kanalları kapsadığına ve onayladığınız metne ilişkin kayıt tutarız. Bu işlemenin hukuki dayanağı, Birleşik Krallık GDPR kapsamındaki rızanızdır.",
  "privacy.sharing.title": "Paylaşım",
  "privacy.sharing.body":
    "Randevu aldığınızda, randevunuzu gerçekleştirebilmesi için ilgili bilgiler (adınız, iletişim bilgileriniz ve randevu) randevu aldığınız işletmeyle paylaşılır. Verileri bizim adımıza sözleşme kapsamında işleyen güvenilir hizmet sağlayıcılar kullanırız: Neon (Londra, Birleşik Krallık’ta barındırılan veritabanımız ve giriş hizmetimiz), Vercel (site barındırma ve görsel depolama), Stripe (ödemeler — kart numaranızın tamamını asla saklamayız), Resend (işlemsel ve pazarlama e-postaları), Infobip (SMS mesajları), Brevo (yalnızca onay verdiğiniz durumlarda pazarlama iletişim listeleri) ve Google (harita ve adres aramaları). Yalnızca çerez onayınızla, Google Analytics ve Meta reklam araçları da çerez politikamızda açıklandığı şekilde kullanım verilerini işler. Kişisel verilerinizi satmayız.",
  "privacy.roles.title": "İşletmelerin veri sorumlusu olduğu durumlar",
  "privacy.roles.body":
    "Turkan Abla’daki her işletme, kendi müşterileri hakkındaki kayıtları (müşteri listesi, randevu notları ve randevu geçmişi) kendisi tutar. Bu kayıtlar bakımından veri sorumlusu işletmedir; Turkan Abla bu verileri işletme adına veri işleyen sıfatıyla işler. Bir salonun kendi kayıtlarına ilişkin talepler öncelikle o salona iletilmelidir; yükümlülüklerini yerine getirmelerinde kendilerine yardımcı oluruz.",
  "privacy.transfers.title": "Yurt dışına veri aktarımı",
  "privacy.transfers.body":
    "Verileriniz esas olarak Birleşik Krallık’ta saklanır. Bazı hizmet sağlayıcılarımız (örneğin Vercel, Stripe, Resend, Google ve Meta) verileri Amerika Birleşik Devletleri’nde veya Birleşik Krallık dışındaki başka yerlerde işleyebilir. Böyle durumlarda aktarım, Birleşik Krallık GDPR kapsamında tanınan güvencelerle (örneğin AB–ABD Veri Gizliliği Çerçevesi’nin Birleşik Krallık Uzantısı veya ICO’nun Uluslararası Veri Aktarım Sözleşmesi/Eki) korunur.",
  "privacy.retention.title": "Verilerin saklanması ve haklarınız",
  "privacy.retention.body":
    "Kişisel verileri yalnızca gerekli olduğu sürece saklarız: hesap ve profil verilerini hesabınız var olduğu sürece; randevu ve sipariş kayıtlarını işlemden sonra 6 yıla kadar (Birleşik Krallık vergi ve muhasebe mevzuatı); pazarlama onay kayıtlarını onaya dayanıldığı sürece ve geri çekilme kaydıyla birlikte; ödeme olayı ve güvenlik günlüklerini 90 güne kadar. Hesabınızı sildiğinizde profiliniz silinir ve kalan işlem kayıtları yalnızca yasanın gerektirdiği asgari biçimde tutulur. Verilerinize istediğiniz zaman erişebilir, bunları düzeltebilir, dışa aktarabilir veya silebilirsiniz: panel ayarlarınızda hem “Verilerimi indir” dışa aktarımı hem de tam hesap silme bulunur. Diğer haklarınız için yukarıdaki adresten bize ulaşın. Ayrıca ico.org.uk üzerinden Birleşik Krallık Bilgi Komiserliği Ofisi’ne (ICO) şikâyette bulunabilirsiniz.",
  "privacy.changes.title": "Değişiklikler",
  "privacy.changes.body":
    "Bu politikayı zaman zaman güncelleyebiliriz. Esaslı değişiklikler yukarıdaki “son güncelleme” tarihine yansıtılır.",

  // -------------------------------------------------------------------------
  // /cookies - PECR açıklaması; çerez ve depolama adları veridir, çevrilmez
  // -------------------------------------------------------------------------
  "cookiePolicy.metaTitle": "Çerez Politikası | Turkan Abla",
  "cookiePolicy.metaDescription":
    "turkanabla.com’un kullandığı çerezler ve cihaz depolaması; her birinin amacı, süresi ve sahip olduğunuz seçenekler.",
  "cookiePolicy.eyebrow": "Yasal",
  "cookiePolicy.title": "Çerez Politikası",
  "cookiePolicy.intro":
    "Bu politika, turkanabla.com’un kullandığı her çerezi ve her cihaz depolama öğesini; ne işe yaradığını, ne kadar süreyle tutulduğunu ve bizim tarafımızdan mı yoksa üçüncü bir tarafça mı ayarlandığını tek tek açıklar.",
  "cookiePolicy.what.title": "Çerez nedir?",
  "cookiePolicy.what.body":
    "Çerezler, tarayıcınızın cihazınıza kaydettiği küçük metin dosyalarıdır. Yerel depolama ve önbellek depolaması gibi benzer teknolojiler de bilgileri aynı şekilde cihazınızda tutar; bu nedenle onları da burada açıklıyoruz. Birleşik Krallık Gizlilik ve Elektronik Haberleşme Düzenlemeleri (PECR) uyarınca, kesinlikle gerekli olmayan depolama yalnızca önceden alınmış onayınızla kullanılabilir.",
  "cookiePolicy.choices.title": "Seçenekleriniz",
  "cookiePolicy.choices.body":
    "İlk ziyaretinizde bir bildirim, analitik çerezleri kullanıp kullanamayacağımızı sorar. Reddetmek kabul etmek kadar kolaydır ve hizmetin her bölümü — giriş, randevu, ödeme — analitik çerezler olmadan çalışır. Tercihinizi istediğiniz zaman her sayfanın alt bölümündeki “Çerezleri yönet” bağlantısından değiştirebilir veya geri çekebilirsiniz; geri çekme anında geçerli olur. Çerezleri dilediğiniz zaman tarayıcı ayarlarınızdan da silebilirsiniz.",
  "cookiePolicy.essential.title": "Kesinlikle gerekli çerezler",
  "cookiePolicy.essential.body":
    "Bu çerezler sitenin çalışmasını sağlar: oturumunuzu açık tutar, oturumunuzun güvenliğini korur, seçtiğiniz dili hatırlar ve ödeme kartı girilebilen sayfalarda kart dolandırıcılığının önlenmesine yardımcı olur. Onay gerektirmezler ve site bunlar olmadan çalışamaz.",
  "cookiePolicy.analytics.title": "Analitik çerezler — yalnızca onayınızla",
  "cookiePolicy.analytics.body":
    "Bu çerezler yalnızca “Tümünü kabul et” seçeneğini seçtiğinizde veya çerez ayarlarında analitiği açtığınızda ayarlanır. Sitenin nasıl kullanıldığını anlamamıza ve reklamlarımızı ölçmemize yardımcı olurlar. Onay vermediyseniz hiçbiri ayarlanmaz; Google Analytics ve Meta Pixel hiç yüklenmez.",
  "cookiePolicy.storage.title": "Cihazınızdaki diğer depolama",
  "cookiePolicy.storage.body":
    "Bu öğeler çerezlerde değil, tarayıcınızın yerel depolamasında ve önbelleğinde tutulur. Arayüz tercihlerini ve sitenin daha hızlı yüklenmesi için sayfaların çevrimdışı kopyalarını saklarlar; hiçbiri sizi takip etmez ve hiçbiri cihazınızdan ayrılmaz.",
  "cookiePolicy.changes.title": "Değişiklikler",
  "cookiePolicy.changes.body":
    "Hizmet değiştikçe — örneğin bir çerez eklendiğinde veya kaldırıldığında — bu politikayı güncelleyebiliriz. Esaslı değişiklikler yukarıdaki “son güncelleme” tarihine yansıtılır.",

  // Tablo başlıkları
  "cookiePolicy.table.name": "Ad",
  "cookiePolicy.table.purpose": "Amaç",
  "cookiePolicy.table.duration": "Süre",
  "cookiePolicy.table.party": "Birinci veya üçüncü taraf",

  // Süreler ve taraflar
  "cookiePolicy.dur.oneYear": "1 yıl",
  "cookiePolicy.dur.oneHundredEightyDays": "180 gün",
  "cookiePolicy.dur.thirtyOneDays": "31 gün",
  "cookiePolicy.dur.thirtyDays": "30 gün",
  "cookiePolicy.dur.sevenDays": "7 gün",
  "cookiePolicy.dur.twoYears": "2 yıl",
  "cookiePolicy.dur.ninetyDays": "90 gün",
  "cookiePolicy.dur.thirtyMinutes": "30 dakika",
  "cookiePolicy.dur.session": "Oturumunuz açık kaldığı sürece",
  "cookiePolicy.dur.untilCleared": "Tarayıcı verilerinizi silene kadar",
  "cookiePolicy.dur.untilUpdated": "Güncellenene veya silinene kadar",
  "cookiePolicy.party.first": "Birinci taraf (Turkan Abla)",
  "cookiePolicy.party.thirdGoogle": "Üçüncü taraf (Google)",
  "cookiePolicy.party.thirdMeta": "Üçüncü taraf (Meta)",
  "cookiePolicy.party.thirdStripe": "Üçüncü taraf (Stripe)",
  "cookiePolicy.party.thirdNeon": "Üçüncü taraf (Neon)",

  // Satır amaçları
  "cookiePolicy.row.localePurpose": "Dil tercihinizi (İngilizce veya Türkçe) hatırlar.",
  "cookiePolicy.row.consentPurpose":
    "Çerez bildiriminde yaptığınız seçimi kaydeder; böylece tekrar sormayız ve seçiminize uyarız.",
  "cookiePolicy.row.authPurpose":
    "Hesabınızda oturumunuzu açık tutar ve oturumunuzu korur (giriş hizmetimiz Neon Auth).",
  "cookiePolicy.row.jobDraftPurpose":
    "Giriş yapmadan önce başlattığınız iş talebini kayıtlı taslağına bağlar; böylece giriş yaparken veya kaydolurken yazdıklarınız kaybolmaz.",
  "cookiePolicy.row.regDevicePurpose":
    "Kaydolduğunuz tarayıcıyı tanır; e-postanızı bu tarayıcıdan onayladığınızda, onaydan önce eklediklerinizi korur.",
  "cookiePolicy.row.previewPurpose":
    "Yalnızca site sahibinin yayın öncesi önizleme bağlantısıyla ayarlanır; böylece site sahibi siteyi herkese açılmadan önce tam hâliyle görebilir.",
  "cookiePolicy.row.stripeMidPurpose":
    "Ödeme sağlayıcımız Stripe — dolandırıcılığın önlenmesi. Yalnızca ödeme kartı girilebilen sayfalarda ayarlanır; şüpheli kart hareketlerinin tespit edilebilmesi için tarayıcınızı tanır.",
  "cookiePolicy.row.stripeSidPurpose":
    "Ödeme sağlayıcımız Stripe — geçerli ödeme oturumunda dolandırıcılığın önlenmesi.",
  "cookiePolicy.row.gaPurpose":
    "Google Analytics — sitenin nasıl kullanıldığını ölçebilmemiz için ziyaretçileri birbirinden ayırır.",
  "cookiePolicy.row.gaContainerPurpose":
    "Google Analytics — geçerli tarama oturumunuzun durumunu tutar.",
  "cookiePolicy.row.fbpPurpose":
    "Meta Pixel — Meta platformlarındaki reklamlarımızın performansını ölçebilmemiz için ziyaretçileri birbirinden ayırır.",
  "cookiePolicy.row.fbcPurpose":
    "Meta Pixel — siteye bir Meta reklamından geldiğinizi kaydeder.",
  "cookiePolicy.row.pwaDismissedPurpose":
    "Uygulama yükleme önerisini kapattığınızı hatırlar; öneri 14 gün boyunca gizli kalır.",
  "cookiePolicy.row.pwaInstalledPurpose":
    "Uygulamayı yüklediğinizi hatırlar; öneri bir daha görünmez.",
  "cookiePolicy.row.profileNudgePurpose":
    "Profil tamamlama hatırlatmasını kapattığınızı hatırlar; hatırlatma 7 gün boyunca gizli kalır.",
  "cookiePolicy.row.swCachePurpose":
    "Sayfaların ve statik varlıkların kopyalarını tutan service worker önbelleği; site daha hızlı yüklenir ve bağlantı olmadan çevrimdışı bir sayfa gösterilebilir. Hesap, randevu veya ödeme verisi asla tutmaz.",

  // -------------------------------------------------------------------------
  // /terms - resmî üslup; hiçbir yükümlülük, hak veya açıklama değişmedi
  // -------------------------------------------------------------------------
  "terms.metaTitle": "Kullanım Koşulları | Turkan Abla",
  "terms.metaDescription": "Turkan Abla platformunu kullanımınızı düzenleyen koşullar.",
  "terms.eyebrow": "Yasal",
  "terms.title": "Kullanım Koşulları",
  "terms.intro":
    "Bu koşullar, Turkan Abla’yı kullanımınızı düzenler. Hesap oluşturarak veya platformu kullanarak bu koşullarla bağlı olmayı kabul edersiniz.",
  "terms.using.title": "Platformun kullanımı",
  "terms.using.body":
    "Turkan Abla, müşterileri bağımsız güzellik ve bakım işletmeleriyle buluşturan bir pazar yeridir. Hesap oluşturmak için en az 16 yaşında olmanız gerekir. Giriş bilgilerinizin güvenliğinden ve hesabınız üzerinden yapılan işlemlerden siz sorumlusunuz.",
  "terms.bookings.title": "Randevular",
  "terms.bookings.body":
    "Randevu aldığınızda, hizmeti sunan işletmeyle doğrudan bir anlaşmaya girersiniz. Fiyatlar, müsaitlik, kapora ve iptal koşulları her işletme tarafından belirlenir ve onaylamadan önce size gösterilir. Bir randevuyu onayladığınızda o işletmenin iptal politikasını kabul etmiş olursunuz. Hizmet kapora gerektiriyorsa ve kayıtlı bir ödeme kartınız varsa; kaporanın ve randevunuzu belirtilen bildirim süresi başlamadan önce iptal etmeden kaçırmanız hâlinde kaporaya eşit bir gelmeme ücretinin — siz işlem başında olmasanız dahi — kayıtlı kartınızdan tahsil edilmesine izin vermiş olursunuz. Bu yalnızca politikayı görerek bizzat yaptığınız randevular için geçerlidir ve kartınızı istediğiniz zaman hesabınızdan kaldırabilirsiniz.",
  "terms.cancellations.title": "İptaller ve kuponlar",
  "terms.cancellations.body":
    "Bir randevuyu, işletmenin yayımladığı bildirim süresi başlamadan önce ücretsiz olarak iptal edebilir veya erteleyebilirsiniz. Çevrimiçi satın alınan hediye kartları, kuponlar ve fırsatlar için 2013 Tüketici Sözleşmeleri Yönetmeliği kapsamında 14 günlük yasal cayma hakkınız vardır; bunları kullanmış olmanız veya hizmetin bu süre içinde onayınızla gerçekleştirilmiş olması durumunda bu hak uygulanmaz. İadeler orijinal ödeme yöntemine yapılır. Bu koşullardaki hiçbir hüküm, 2015 Tüketici Hakları Yasası kapsamındakiler dahil yasal haklarınızı etkilemez.",
  "terms.fees.title": "İşletmeler ve ücretler",
  "terms.fees.responsibility":
    "İşletmeler; ilanlarının doğruluğundan, sundukları hizmetlerden ve geçerli mevzuata ve ruhsat şartlarına uyumdan sorumludur.",
  "terms.fees.plans": "Her işletme üç plandan birini seçer. {freePlan} planı ücretsizdir, süre sınırı yoktur ve her takvim ayında en fazla {freeBookings} çevrimiçi randevuya ve en fazla {freeStaff} çalışana izin verir. {smallPlan} planı ayda {smallMonthly} ya da yılda {smallAnnual} tutarındadır; sınırsız randevu, en fazla {smallStaff} çalışan, çevrimiçi mağaza, SMS hatırlatmaları (yakında) ve her ay {smallOffers} özel fırsat içerir; her fırsat en fazla {smallOfferDays} gün sürebilir. {bigPlan} planı ayda {bigMonthly} ya da yılda {bigAnnual} tutarındadır; sınırsız randevu, sınırsız çalışan ve sınırsız fırsat, en fazla {bigOfferDays} gün süren fırsatlar ve fırsatlar sayfasında öne çıkarılmış yerleşim içerir. Çalışan başına ayrı bir ücret alınmaz: çalışanlar plana dahildir. Bir işletmenin ilk {smallPlan} veya {bigPlan} aboneliği {trialMonths} aylık ücretsiz denemeyle başlar; deneme bitmeden iptal edilmezse ardından plan fiyatı üzerinden faturalandırılır. Plan ücretleri her ülkede aynıdır ve sterlin (GBP) olarak faturalandırılır.",
  "terms.fees.commission": "Turkan Abla, yazılımı ve hizmetleri için işletmelerden planları ve isteğe bağlı ekleri aracılığıyla ücret alır; bu ücretler her ülkede sterlin (GBP) olarak faturalandırılır. Turkan Abla hiçbir randevudan, siparişten veya kupondan komisyon almaz. Müşteriler işletmenin belirttiği fiyatı birebir öder ve ödeme adımında randevu ücreti eklenmez.",
  "terms.fees.cardPayments": "Müşterilerin kartla yaptığı ödemeler doğrudan işletmenin kendisinin bağladığı Stripe hesabına geçer. Turkan Abla bu ödemelerin tarafı değildir ve bunlardan pay almaz. Stripe’ın kendi işlem ücretleri işletme ile Stripe arasındadır. Stripe’ın hesap açmadığı ülkelerdeki (örneğin Türkiye) işletmeler ödemeyi müşteriden yerinde, işletmede alır.",
  "terms.fees.promotion":
    "İsteğe bağlı ücretli tanıtım: bir işletme, özel fırsatlarından birini fırsatlar sayfasının en üstünde {boostDays} gün boyunca öne çıkarmak için ücret ödeyebilir ve ücretli yerleşim her zaman etiketlenir. İşletmeler ayrıca Turkan Abla e-posta listesine gönderim başına ücret ödeyerek e-posta gönderebilir. Her kampanya gönderimden önce platform tarafından incelenir, yalnızca listeden çıkmamış üyelere iletilir ve ücretin ödenmesi onay garantisi vermez — reddedilen kampanyaların ücreti iade edilir. Özel fırsattan satın alınan kuponlar, aksi belirtilmedikçe satın alma tarihinden itibaren 90 gün geçerlidir.",
  "terms.payments.title": "Ödemeler ve iadeler",
  "terms.payments.body":
    "Ödemeler ödeme sağlayıcımız tarafından işlenir. Çevrimiçi ödenen hizmetlerde iadeler ve iptaller, işletmenin politikasına ve geçerli tüketici mevzuatına göre yürütülür.",
  "terms.dataProcessing.title": "İşletmelerin veri işlemesi",
  "terms.dataProcessing.body":
    "Turkan Abla’daki işletmeler, müşterileri hakkında kişisel veriler (ad, iletişim bilgileri, randevular, notlar) alır. Bu veriler bakımından veri sorumlusu işletmedir; Turkan Abla, işletme adına veri işleyen sıfatıyla hareket eder. Platformu kullanarak her işletme şunları kabul eder: müşteri verilerini yalnızca hizmetlerini sunmak ve müşterinin onay verdiği pazarlama için kullanmak; verileri gizli ve güvenli tutmak; müşterilerin veri koruma haklarına uymak; herhangi bir kişisel veri ihlalini gecikmeksizin bize bildirmek; ve müşteri verilerini ilgisiz amaçlarla platform dışına aktarmamak. Sözleşme sona erdiğinde işletme kendi kayıtlarını dışa aktarabilir; ardından bunları saklama çizelgemize uygun olarak sileriz veya anonimleştiririz. Gizlilik politikamızda adı geçen alt işleyicilerle çalışırız.",
  "terms.acceptable.title": "Kabul edilebilir kullanım",
  "terms.acceptable.body":
    "Platformu kötüye kullanmamayı kabul edersiniz; buna yanlış bilgi girmek, başkalarının haklarını ihlal etmek, hizmeti aksatmaya çalışmak veya hukuka aykırı amaçlarla kullanmak dahildir. Bu koşulları ihlal eden hesapları askıya alabilir veya kaldırabiliriz.",
  "terms.liability.title": "Sorumluluk",
  "terms.liability.body":
    "Turkan Abla platformu “olduğu gibi” sunar ve bir işletmenin verdiği hizmetin tarafı değildir. Yasaların izin verdiği ölçüde, işletmelerin veya müşterilerin eylem ve ihmallerinden sorumlu değiliz. Bu koşullardaki hiçbir hüküm, yasa gereği sınırlanamayan sorumluluğu sınırlamaz.",
  "terms.contact.title": "İletişim",
  "terms.contact.prefix": "Bu koşullarla ilgili sorularınız için e-posta adresimiz:",
  "terms.contact.suffix": ".",

  // -------------------------------------------------------------------------
  // /features (müşteri tarafı)
  // -------------------------------------------------------------------------
  "features.metaTitle": "Özellikler | Turkan Abla",
  "features.metaDescription": "Salon ve uzman bulma, fiyatları karşılaştırma, randevu yönetimi, fırsatlar, hediye kartları ve sadakat gibi Turkan Abla özelliklerini keşfedin.",
  "features.hero.title": "Güvenle randevu almak için ihtiyacınız olan her şey",
  "features.hero.sub":
    "Kayıt olmadan önce salonları, fiyatları ve randevu seçeneklerini karşılaştırın.",
  "features.hero.alt": "Salonda saçı şekillendirilen bir müşteri",
  "features.hero.find": "Randevu bul",
  "features.hero.offers": "Fırsatları keşfet",

  "features.discover.eyebrow": "Ara ve keşfet",
  "features.discover.title": "Doğru randevuyu birkaç tıklamayla bulun",
  "features.discover.sub": "Size uygun işletmeleri bulmak için konuma ve hizmete göre filtreleyin.",
  "features.discover.p1": "Belirli bir işletmeyi seçin ya da listelenen herkese göz atın",
  "features.discover.p2": "Haritayı bölgeye ve posta koduna göre daraltın",
  "features.discover.p3": "Hizmete göre filtreleyin, harita ve liste görünümü arasında geçiş yapın",
  "features.discover.alt": "Turkan Abla Keşfet filtreleri ve Google Haritalar sonuçları",

  "features.compare.panelTitle": "Her sonuçta neler görünür?",
  "features.compare.panelSub": "İhtiyacınız olan ayrıntılar, profili açmadan önce de görünür kalır.",
  "features.compare.services.label": "Hizmetler",
  "features.compare.services.text": "Kategoriyi ve sunulan hizmetleri görün",
  "features.compare.price.label": "Fiyat",
  "features.compare.price.text": "Profili açmadan önce başlangıç fiyatını karşılaştırın",
  "features.compare.location.label": "Konum",
  "features.compare.location.text": "Bölgeyi, posta kodunu ve adrese hizmet, çevrimiçi ya da yerinde randevu sunup sunmadığını kontrol edin",
  "features.compare.trust.label": "Güven",
  "features.compare.trust.text": "İşletmenin doğrulamayı tamamlayıp tamamlamadığını görün",
  "features.compare.availability.label": "Müsaitlik",
  "features.compare.availability.text": "Randevu saatlerini görmek için işletmenin profilini açın",
  "features.compare.eyebrow": "Güvenle karşılaştırın",
  "features.compare.title": "Önemli ayrıntılar bir arada",
  "features.compare.sub": "Her sonuç aynı soruları yanıtlar: işletme ne sunuyor, nerede çalışıyor, fiyat kaçtan başlıyor ve müsait saatleri nasıl görebilirsiniz.",
  "features.compare.verifiedTitle": "Net doğrulama durumu",
  "features.compare.verifiedBody": "Her profil, işletme sahibinin özel bilgilerini paylaşmadan işletmenin doğrulanıp doğrulanmadığını gösterir.",
  "features.compare.choicesTitle": "Kayıt olmadan önce randevu seçenekleri",
  "features.compare.choicesBody":
    "Önce hizmetlere ve saatlere göz atın. Randevu almak için ücretsiz bir hesap gerekir. E-postanıza gelen kodla bir dakikada kaydolursunuz.",

  "features.more.title": "Randevu almanın ve tasarruf etmenin daha fazla yolu",
  "features.more.bookings.title": "Randevularınızı yönetin",
  "features.more.bookings.text":
    "Yaklaşan randevularınızı ve randevu işlemlerinizi müşteri hesabınızda bir arada tutun.",
  "features.more.offers.title": "Fırsatları keşfedin",
  "features.more.offers.text": "Güncel fırsatlara, koşullarına ve müsaitliğine göz atın.",
  "features.more.giftCards.title": "Hediye kartları",
  "features.more.giftCards.text": "Hediye kartı satın alın ve bakiyelerinizi hesabınızda tutun.",
  "features.more.loyalty.title": "Sadakat",
  "features.more.loyalty.text": "Sadakat programı sunan işletmelerden kazandığınız puanları ve ödülleri görün.",

  "features.comparisonNote":
    "Turkan Abla’da randevu ücreti yoktur; tam olarak gösterilen fiyatı ödersiniz. Karşılaştırma aşağıdadır.",
  "features.final.title": "Bir sonraki randevunuzu bulun",
  "features.final.sub": "Kayıt olmadan önce salonları, fiyatları ve randevu seçeneklerini karşılaştırın.",

  // -------------------------------------------------------------------------
  // /services
  // -------------------------------------------------------------------------
  "services.metaTitle": "Güzellik ve Bakım Hizmetlerine Göz Atın | Turkan Abla",
  "services.metaDescription": "Saç, tırnak, kirpik, estetik, masaj ve daha fazlasını keşfedin — Turkan Abla’da yakınınızdaki güzellik uzmanlarını bulun ve randevu alın.",
  "services.eyebrow": "Hizmetler",
  "services.headline": "Bugün ne için randevu alıyorsunuz?",
  "services.sub": "Bir hizmet seçin, yakınınızdaki işletmeleri ve uzmanları görün.",
  "services.primary": "Randevu bul",
  "services.secondary": "Ücretsiz hesap oluştur",
  "services.browseAll": "Ya da haritada her şeye göz atın →",
  "services.steps.title": "Randevu almak nasıl işler?",
  "services.step1.title": "Arayın",
  "services.step1.body":
    "Bir hizmet seçin ya da kategorilere göz atarak yakınınızda kimin müsait olduğunu görün.",
  "services.step2.title": "İşletmeleri ve fiyatları karşılaştırın",
  "services.step2.body":
    "Seçim yapmadan önce değerlendirmeleri, fiyatları ve müsait saatleri yan yana inceleyin.",
  "services.step3.title": "Saat seçin",
  "services.step3.body": "Size uyan saati seçin ve randevunuzu birkaç dokunuşla onaylayın.",
  "services.step4.title": "Çevrimiçi ya da yerinde ödeyin",
  "services.step4.body":
    "Ödemeyi güvenle çevrimiçi yapın ya da yerinde ödeyin — hangisi size uyuyorsa.",
  "services.faq1.q": "Ödemeyi çevrimiçi mi yoksa yerinde mi yaparım?",
  "services.faq1.a":
    "İkisi de mümkün ve hiçbirinde randevu ücreti yok — her iki durumda da tam olarak gösterilen fiyatı ödersiniz.",
  "services.faq2.q": "Randevumu iptal edebilir veya erteleyebilir miyim?",
  "services.faq2.a":
    "Evet — işletmenin kendi iptal süresine tabi olmak üzere, yaklaşan randevularınızı istediğiniz zaman Randevularım bölümünden yönetebilirsiniz.",
  "services.faq3.q": "Değerlendirmeler gerçek mi?",
  "services.faq3.a":
    "Değerlendirme yalnızca Turkan Abla üzerinden randevusunu tamamlamış müşteriler tarafından bırakılabilir; yani okuduklarınız gerçektir.",
  "services.faq4.q": "Randevu almak için hesap gerekli mi?",
  "services.faq4.a":
    "Evet. Ücretsiz bir müşteri hesabıyla randevu alır ve randevularınızı takip edersiniz.",
  "services.cta.headline": "Güzellik işletmesi sahipleri için",
  "services.cta.sub":
    "İşletmenizi ücretsiz ekleyin ve hâlihazırda hizmetlerinizi arayan müşterilere ulaşmaya başlayın.",
  "services.cta.label": "İşletmenizi ekleyin",

  // -------------------------------------------------------------------------
  // /salons
  // -------------------------------------------------------------------------
  "salons.metaTitle": "Yakınınızdaki Salonları Bulun | Turkan Abla",
  "salons.metaDescription": "Yakınınızdaki saç, güzellik ve tırnak salonlarını bulun. Profillere göz atın, gerçek müşterilerin değerlendirmelerini okuyun ve çevrimiçi randevu alın.",
  "salons.eyebrow": "Salonlar",
  "salons.headline": "Yeni favori salonunuzu bulun",
  "salons.sub": "Gerçek müşterilerin değerlendirmeleri ve güncel müsaitliğiyle salonlar.",
  "salons.primary": "Salonları haritada gör",
  "salons.secondary": "Ücretsiz hesap oluştur",
  "salons.grid.title": "Güvenle seçmeniz için ihtiyacınız olan her şey",
  "salons.grid.verified.title": "Güvenebileceğiniz değerlendirmeler",
  "salons.grid.verified.body":
    "Değerlendirme yalnızca randevusunu tamamlamış müşteriler tarafından bırakılabilir; yani okuduklarınız gerçektir.",
  "salons.grid.compare.title": "Fiyatları ve müsaitliği karşılaştırın",
  "salons.grid.compare.body":
    "Seçim yapmadan önce salonların fiyatlarını ve boş saatlerini yan yana görün.",
  "salons.grid.book.title": "7/24 çevrimiçi randevu",
  "salons.grid.book.body":
    "Güncel müsaitliği kontrol edin ve size uygun olan her an randevunuzu onaylayın.",
  "salons.grid.pay.title": "Dilediğiniz gibi ödeyin",
  "salons.grid.pay.body":
    "Ödemeyi çevrimiçi yapın ya da salonda ödeyin — her iki durumda da randevu ücreti yoktur, tam olarak gösterilen fiyatı ödersiniz.",
  "salons.steps.title": "Nasıl çalışır?",
  "salons.step1.title": "Bölgeye veya kategoriye göre arayın",
  "salons.step1.body": "Aradığınız hizmeti sunan, yakınınızdaki salonları bulun.",
  "salons.step2.title": "Karşılaştırın ve seçin",
  "salons.step2.body": "Karar vermeden önce değerlendirmeleri, fiyatları ve müsaitliği inceleyin.",
  "salons.step3.title": "Randevu alın, dilediğiniz gibi ödeyin",
  "salons.step3.body": "Saatinizi onaylayın, ardından çevrimiçi ya da salonda ödeyin.",
  "salons.faq1.q": "Salonlar nasıl doğrulanıyor?",
  "salons.faq1.a":
    "Listelenen her salon yayına alınmadan önce bir doğrulama adımını tamamlar ve değerlendirmeler yalnızca randevusunu tamamlamış müşterilerden gelir.",
  "salons.faq2.q": "Randevu almak ücretli mi?",
  "salons.faq2.a":
    "Hayır. Hiçbir randevu ücreti yoktur — ister çevrimiçi, ister salonda, ister nakit ödeyin, salonun belirttiği fiyatı birebir ödersiniz.",
  "salons.faq3.q": "Randevumu iptal edebilir veya erteleyebilir miyim?",
  "salons.faq3.a":
    "Evet, Randevularım bölümünden iptal edebilir veya erteleyebilirsiniz; salonun kendi iptal süresi geçerlidir.",
  "salons.faq4.q": "Hesap oluşturmam gerekiyor mu?",
  "salons.faq4.a":
    "Evet. Ücretsiz bir hesapla randevu alır ve randevularınızı takip edersiniz.",
  "salons.cta.headline": "Yakınınızdaki müşteriler sizi bulsun",
  "salons.cta.sub":
    "İşletmenizi ücretsiz ekleyin ve yakınınızda arama yapan müşterilerin karşısına çıkın.",
  "salons.cta.label": "İşletmenizi ekleyin",

  // -------------------------------------------------------------------------
  // /professionals
  // -------------------------------------------------------------------------
  "professionals.metaTitle": "Bağımsız Güzellik Uzmanlarından Randevu Alın | Turkan Abla",
  "professionals.metaDescription": "Bağımsız güzellik uzmanlarını bulun — gezici güzellik uzmanları, ev salonları, makyaj sanatçıları, kirpik uzmanları ve daha fazlası. Çevrimiçi randevu alın.",
  "professionals.eyebrow": "Uzmanlar",
  "professionals.headline": "Bağımsız güzellik uzmanları",
  "professionals.sub":
    "Gezici güzellik uzmanları, ev salonları, makyaj sanatçıları ve alanında uzman kişiler — nerede çalışıyorlarsa doğrudan randevu alın.",
  "professionals.primary": "Uzman bul",
  "professionals.secondary": "Ücretsiz hesap oluştur",
  "professionals.grid.title": "Bağımsız uzmanlardan güvenle randevu alın",
  "professionals.grid.mobile.title": "Gezici hizmet ve ev ziyaretleri",
  "professionals.grid.mobile.body":
    "Birçok uzman, belirlediği hizmet bölgesi içinde size gelir ya da evindeki stüdyosunda çalışır.",
  "professionals.grid.specialists.title": "Bağımsız uzmanlar",
  "professionals.grid.specialists.body":
    "Kirpik, kaş, makyaj, estetik, masaj ve daha fazlası — işinin ehli serbest çalışan uzmanlar.",
  "professionals.grid.reviews.title": "Doğrulanmış değerlendirmeler",
  "professionals.grid.reviews.body":
    "Değerlendirme yalnızca randevusunu tamamlamış müşteriler tarafından bırakılabilir; yani okuduklarınız gerçektir.",
  "professionals.grid.flexible.title": "Esnek randevu",
  "professionals.grid.flexible.body":
    "Güncel müsaitliği görün ve programınıza uyan bir saat ayırtın.",
  "professionals.steps.title": "Nasıl çalışır?",
  "professionals.step1.title": "Bölgeye veya uzmanlığa göre arayın",
  "professionals.step1.body": "Yakınınızda ihtiyacınız olanı sunan bağımsız uzmanları bulun.",
  "professionals.step2.title": "Karşılaştırın ve seçin",
  "professionals.step2.body": "Karar vermeden önce değerlendirmeleri, fiyatları ve müsaitliği inceleyin.",
  "professionals.step3.title": "Randevu alın, dilediğiniz gibi ödeyin",
  "professionals.step3.body": "Saatinizi onaylayın, ardından çevrimiçi ya da yerinde ödeyin.",
  "professionals.faq1.q": "Uzmanlar bana geliyor mu?",
  "professionals.faq1.a":
    "Birçok gezici uzman, profilinde belirttiği hizmet bölgesi içinde size gelir — diğerleri ise sizin gideceğiniz bir ev stüdyosunda çalışır.",
  "professionals.faq2.q": "Güvenilir olduklarını nasıl bilebilirim?",
  "professionals.faq2.a":
    "Her uzman, profili yayına girmeden önce bir doğrulama adımını tamamlar ve değerlendirmeler yalnızca randevusunu tamamlamış müşterilerden gelir.",
  "professionals.faq3.q": "Ödemeler nasıl işler?",
  "professionals.faq3.a":
    "Ödemeyi çevrimiçi yapabilir ya da uzmana doğrudan yerinde ödeyebilirsiniz. Her iki durumda da randevu ücreti yoktur — tam olarak gösterilen fiyatı ödersiniz.",
  "professionals.faq4.q": "Randevumu iptal edebilir veya erteleyebilir miyim?",
  "professionals.faq4.a":
    "Evet, Randevularım bölümünden iptal edebilir veya erteleyebilirsiniz; uzmanın kendi iptal süresi geçerlidir.",
  "professionals.cta.headline": "Güzellik uzmanları için",
  "professionals.cta.sub": "Ücretsiz katılın, hizmetlerinizi ekleyin ve dakikalar içinde randevu kabul etmeye başlayın.",
  "professionals.cta.label": "Ücretsiz katıl",

  // -------------------------------------------------------------------------
  // /gift-cards
  // -------------------------------------------------------------------------
  "giftCards.metaTitle": "Güzellik Hediye Kartları | Turkan Abla",
  "giftCards.metaDescription": "Hediye kartı satan bir güzellik işletmesi seçin. Tutarı belirleyin ve kodu e-postayla gönderin.",
  "giftCards.eyebrow": "Hediye Kartları",
  "giftCards.headline": "Hangi bakımı istediğine o karar versin",
  "giftCards.sub": "Hediye kartı satan bir salon seçin. Alıcı bakiyeyi o işletmede veya işletmenin çevrimiçi mağazasında kullanabilir.",
  "giftCards.primary": "Salon bul",
  "giftCards.secondary": "Tüm fırsatlara göz at",
  "giftCards.steps.title": "Hediye kartları nasıl çalışır?",
  "giftCards.step1.title": "Bir salon ve tutar seçin",
  "giftCards.step1.body": "İşletmenin profilinde Hediye Kartları bölümünü bulun. Listelenen tutarlardan birini seçip sepete ekleyin.",
  "giftCards.step2.title": "E-postanın kime gideceğini seçin",
  "giftCards.step2.body": "Ödemeden önce alıcının e-posta adresini girin. Boş bırakırsanız kod size gelir. Kodun bir kopyası siparişinizde de saklanır.",
  "giftCards.step3.title": "Kasada kodu gösterin",
  "giftCards.step3.body": "Kodu aynı işletmenin çevrimiçi mağazasında ürün alırken de kullanabilirsiniz. Kargo ücreti, başka bir hediye kartı veya çevrimiçi randevu ödemesi için kullanamazsınız.",
  "giftCards.step4.title": "Kalan bakiyeyi kullanın",
  "giftCards.step4.body": "Kartın süresi dolmadan bakiyeyi parça parça kullanın. Bekleyen siparişler kullanılabilir bakiyeyi geçici olarak azaltır.",
  "giftCards.validity": "Buradan aldığınız hediye kartları satın alma tarihinden itibaren 365 gün geçerlidir. Son kullanım tarihini e-postadan kontrol edin.",
  "giftCards.faq1.q": "Bakiyenin bir kısmını kullanabilir miyim?",
  "giftCards.faq1.a":
    "Evet. Kartın değerinden az harcanırsa kalan bakiye bir sonraki sefer için kartta kalır.",
  "giftCards.faq2.q": "Kartın süresi dolarsa ne olur?",
  "giftCards.faq2.a": "Süresi dolan kartın kalan bakiyesini kullanamazsınız. Kartınızla ilgili sorularınız için kartı düzenleyen işletmeyle iletişime geçin.",
  "giftCards.faq3.q": "Kartı istediğim kişiye hediye edebilir miyim?",
  "giftCards.faq3.a": "Evet. Kodu yalnızca hediyeyi vereceğiniz kişiyle paylaşın. Satın alan kişi dahil kodu bilen herkes aynı bakiyeyi kullanabilir.",
  "giftCards.cta.headline": "Kendi hediye kartlarınızı satışa sunun",
  "giftCards.cta.sub":
    "Hediye kartları, {smallPlan} ve {bigPlan} planlarındaki çevrimiçi mağazanın parçasıdır. Dakikalar içinde kurun, müşterileriniz sevdiklerine hediye alsın.",
  "giftCards.cta.label": "İşletmenizi ekleyin",

  // -------------------------------------------------------------------------
  // /offers (liste sayfası)
  // -------------------------------------------------------------------------
  "offers.metaTitle": "Özel Fırsatlar | Turkan Abla",
  "offers.metaDescription": "Turkan Abla’daki salon ve uzmanlardan sınırlı süreli güzellik ve bakım fırsatlarını, flaş indirimleri ve paketleri bulun.",
  "offers.eyebrow": "Özel Fırsatlar",
  "offers.headline": "Kaçırılmayacak güzellik fırsatları",
  "offers.sub": "Hizmetlerde, paketlerde ve hediye kartlarında gerçek indirimler; satın almadan önce tam fiyat, indirim tutarı ve son kullanma tarihi görünür.",
  "offers.primary": "Randevu bul",
  "offers.secondary": "Ücretsiz hesap oluştur",
  "offers.how.title": "Turkan Abla fırsatları nasıl çalışır?",
  "offers.how.body":
    "Fırsatlar kısa süreli flaş indirimlerden bakım paketlerine kadar uzanır. Salonlar ve uzmanlar fırsatları kendileri yayımlar. Her fırsatta tam fiyat, indirim tutarı ve son kullanma tarihi baştan görünür; böylece satın almadan önce ne aldığınızı bilirsiniz. Bazı fırsatlar yerinde kullandığınız kuponlardır. Bazılarına ise hemen randevu alabilirsiniz.",
  "offers.faq1.q": "Fırsatlar nasıl çalışır?",
  "offers.faq1.a":
    "Fırsat için kuponu satın alın; e-posta ile size özel bir kod gelir. Randevu alırken ya da bakıma geldiğinizde bu kodu salona veya uzmana iletin.",
  "offers.faq2.q": "Fırsatların süresi doluyor mu?",
  "offers.faq2.a":
    "Evet — her fırsatın son kullanma tarihi kendi sayfasında yazar, satın almadan önce kontrol edin.",
  "offers.faq3.q": "İade gerekirse ne olur?",
  "offers.faq3.a": "İade koşulları fırsatı düzenleyen işletme tarafından belirlenir. Bir sorun yaşarsanız önce işletmeyle iletişime geçin ya da Turkan Abla desteğine e-posta gönderin.",
  "offers.cta.headline": "Sakin saatlerinizi dolduran fırsatlar yayımlayın",
  "offers.cta.sub":
    "Özel fırsatlar {smallPlan} ve {bigPlan} planlarına dahildir. {smallPlan} planında ayda {smallOffers} fırsat sunabilirsiniz; her biri en fazla {smallOfferDays} gün sürer. {bigPlan} planında fırsat sayısı sınırsızdır ve her biri en fazla {bigOfferDays} gün sürer.",
  "offers.cta.label": "İşletmenizi ekleyin",

  // -------------------------------------------------------------------------
  // /pricing
  // -------------------------------------------------------------------------
  "pricing.metaTitle": "Fiyatlar | İşletmeler için Turkan Abla",
  "pricing.metaDescription": "{freePlan} ayda {count} randevuyla ücretsiz. {smallPlan} ayda {price}, {bigPlan} ayda {bigMonthly}; ilk {trialMonths} ay ücretsiz. Her yerde aynı fiyatlar, sterlin (GBP) olarak faturalandırılır. Komisyon yok, hiçbir zaman.",
  "pricing.eyebrow": "Fiyatlar",
  "pricing.headline": "Komisyon yok. Hiçbir zaman.",
  "pricing.sub": "Ayda {count} randevu ücretsiz. Sonrasında sınırsız randevu ve kendi çevrimiçi mağazanız için ayda {price}; ilk {trialMonths} ay ücretsiz. Hiçbir planda komisyon yok.",
  "pricing.proof.startLabel": "Başlamak için — kart yok, süre sınırı yok",
  "pricing.proof.bookingsLabel": "Her ay ücretsiz randevu",
  "pricing.proof.setupFigure": "2 dk",
  "pricing.proof.setupLabel": "Kurulum ve ilk randevunuz için",
  "pricing.getStarted": "Hemen başla",
  "pricing.noCardNote": "Profilinizi oluşturmak için kart gerekmez. {smallPlan} ve {bigPlan} planları {trialMonths} ay ücretsiz başlar. Planınızı dilediğiniz zaman değiştirin ya da iptal edin.",
  "pricing.countriesNote": "Her yerde aynı planlar ve fiyatlar; ücretler sterlin (GBP) olarak faturalandırılır. Kendi fiyatlarınız kendi para biriminizde kalır ve komisyon yoktur.",

  "pricing.suffix.forever": "süresiz",
  "pricing.suffix.perMonth": "aylık",

  "pricing.card.free.nameNote": "Ücretsiz",
  "pricing.card.free.tagline": "Çevrimiçi randevu kabul etmeye başlamak için gereken her şey.",
  "pricing.card.free.h1": "Ayda {count} randevu",
  "pricing.card.free.h2": "En fazla {count} çalışan",
  "pricing.card.free.h3": "Pazar yeri profiliniz ve randevu sayfanız",
  "pricing.card.free.h4": "Randevu bağlantısı, QR kod ve web sitesi widget’ı",
  "pricing.card.free.h5": "Her randevu için e-posta onayı",
  "pricing.card.free.h6": "Çevrimiçi kart ödemesi alın",
  "pricing.card.free.h7": "Hiçbir randevudan komisyon yok",
  "pricing.card.free.h8": "Kart bilgisi gerekmez, süre sınırı yok",

  "pricing.card.small.tagline": "Ya da yılda {annual}, yani {months} ay bedava. Üstelik ilk {trialMonths} ayınız ücretsiz.",
  "pricing.card.small.h1": "Sınırsız randevu",
  "pricing.card.small.h2": "Hiçbir randevudan komisyon yok",
  "pricing.card.small.h3": "En fazla {count} çalışan dahil",
  "pricing.card.small.h4": "Kendi çevrimiçi mağazanız — ürün ve hediye kartı satışı",
  "pricing.card.small.h5": "SMS randevu hatırlatmaları (yakında)",
  "pricing.card.small.h6": "Ayda {count} özel fırsat, her biri en fazla {days} gün",
  "pricing.card.small.h7": "{freePlan} planındaki her şey",

  "pricing.card.big.tagline": "Ya da yılda {annual}, yani {months} ay bedava. Üstelik ilk {trialMonths} ayınız ücretsiz.",
  "pricing.card.big.h1": "Hiçbir randevudan komisyon yok",
  "pricing.card.big.h2": "Sınırsız çalışan",
  "pricing.card.big.h3": "Sınırsız fırsat, her biri en fazla {days} gün",
  "pricing.card.big.h4": "Fırsatlarınızı fırsatlar sayfasının en üstünde öne çıkarın",
  "pricing.card.big.h6": "{plan} planındaki her şey",

  "pricing.row.monthly": "Aylık",
  "pricing.row.yearly": "Yıllık",
  "pricing.row.commission": "Randevu komisyonu",
  "pricing.value.noCommission": "Yok",
  "pricing.row.bookings": "Aylık randevu",
  "pricing.row.team": "Çalışan sayısı",
  "pricing.row.listing": "Pazar yeri profili ve randevu sayfası",
  "pricing.row.emails": "E-posta onayları",
  "pricing.row.cards": "Çevrimiçi kart ödemesi",
  "pricing.row.shop": "Çevrimiçi mağaza",
  "pricing.row.sms": "SMS randevu hatırlatmaları (yakında)",
  "pricing.row.offers": "Özel fırsatlar",
  "pricing.row.featured": "Fırsatlar sayfasında en üstte öne çıkma",
  "pricing.value.unlimited": "Sınırsız",
  "pricing.value.included": "Dahil",
  "pricing.value.none": "—",
  "pricing.value.offersSmall": "Ayda {count}, her biri {days} gün",
  "pricing.value.offersBig": "Sınırsız, en fazla {days} gün",
  "pricing.jobs.badge": "Yeni",
  "pricing.jobs.small": "Müşteri talepleri – müşterilerin oluşturduğu talepleri görün, ayda {count} teklife kadar gönderin",
  "pricing.jobs.big": "Müşteri talepleri – sınırsız teklif",
  "pricing.jobs.free": "Müşteri talepleri – dahil değil",
  "pricing.row.jobs": "Müşteri talepleri",
  "pricing.value.jobsSmall": "Ayda {count} teklif",
  "pricing.value.jobsUnlimited": "Sınırsız teklif",
  "pricing.value.smsIncluded": "Ayda {count}, sonrası kredi",

  "pricing.addon.sms.label": "SMS kredisi",
  "pricing.addon.sms.value": "Mesaj başına {price}p’den başlar",
  "pricing.addon.boost.label": "Fırsatı öne çıkarma",
  "pricing.addon.boost.value": "{days} gün için {price}",
  "pricing.addon.email.label": "Turkan Abla e-posta listesine gönderim",
  "pricing.addon.email.value": "Gönderim başına {price}",


  "pricing.compare.title": "Planları karşılaştırın",
  "pricing.plans.heading": "Planlar ve fiyatlar",
  "pricing.extras.title": "İsteğe bağlı ekler",
  "pricing.steps.title": "Üç adımda hazır",
  "pricing.steps.s1.t": "Hesabınızı oluşturun",
  "pricing.steps.s1.d": "E-posta adresiniz ve size gönderdiğimiz kod.",
  "pricing.steps.s2.t": "Hizmetlerinizi ekleyin",
  "pricing.steps.s2.d": "Adı, fiyatı ve ne kadar sürdüğü.",
  "pricing.steps.s3.t": "Bağlantınızı paylaşın",
  "pricing.steps.s3.d": "Aynı gün randevu kabul etmeye başlayın.",
  "pricing.sms.title": "SMS kredi paketleri",
  "pricing.sms.pack": "{count} mesaj",
  "pricing.sms.perText": "Mesaj başına {price}p",
  "pricing.crm.title": "CRM e-posta ve SMS kredileri",
  "pricing.crm.sub":
    "Her plana CRM dahildir: müşteri profilleri, içe aktarma, kitleler, kampanyalar ve otomasyonlar. Mesajlar önceden ödenir, kredilerin süresi dolmaz ve krediniz bitince gönderim durur — aşım ücreti ya da sürpriz fatura yoktur. Yukarıdaki SMS paketleri CRM mesajları için de geçerlidir.",
  "pricing.crm.emailPack": "{count} e-posta",
  "pricing.crm.perEmail": "E-posta başına {price}p",
  "pricing.crm.included": "Her ay ücretsiz e-posta: {smallPlan} {small}, {bigPlan} {big}. Kredilerinizden önce kullanılır.",
  "pricing.row.crm": "CRM (e-posta ve SMS pazarlaması)",
  "pricing.value.crmEmails": "+ ayda {count} e-posta",

  "pricing.faq.free.q": "{freePlan} planı gerçekten ücretsiz mi?",
  "pricing.faq.free.a": "Evet ve süresi dolmaz. Ayda {bookings} randevu, en fazla {staff} çalışan, pazar yeri profiliniz, randevu bağlantınız ve e-posta onayları dahildir; kart bilgisi gerekmez. {freePlan} planında da diğer planlarda da hiçbir randevudan komisyon alınmaz.",
  "pricing.faq.limit.q": "Ücretsiz randevu sınırına ulaşırsam ne olur?",
  "pricing.faq.limit.a": "Yeni randevular bir sonraki aya kadar durur. Kaç randevunuzun kaldığını panelinizde görürsünüz, yani sürpriz olmaz. Planınızı yükseltirseniz hemen geçerli olur.",
  "pricing.faq.commission.q": "Komisyon alıyor musunuz?",
  "pricing.faq.commission.a": "Hayır. Hiçbir planda, hiçbir randevuda, randevu nereden gelirse gelsin. Kazancımız işletmelerin seçtiği planlardan gelir, müşterilerinden asla. Müşterileriniz kartla ödediğinde para doğrudan kendi Stripe hesabınıza geçer; Stripe’ın kendi kart işlem ücretleri sizinle Stripe arasındadır. Nakit ödemeyi müşteri salonunuzda size yapar.",
  "pricing.faq.trial.q": "Ücretsiz deneme var mı?",
  "pricing.faq.trial.a": "Evet. İlk {smallPlan} veya {bigPlan} planınız {trialMonths} ay ücretsizdir. Planı seçerken kartınızı eklersiniz; ilk ödeme deneme süresi bitince alınır. Bu süre dolmadan iptal ederseniz hiçbir ücret ödemezsiniz. {freePlan} ise dilediğiniz sürece ücretsizdir.",
  "pricing.faq.payments.q": "Müşterilerim bana nasıl ödeme yapar?",
  "pricing.faq.payments.a": "Siz seçersiniz: işletmenizde nakit, çevrimiçi kart ya da ikisi birden. Kart için kendi Stripe hesabınızı bağlarsınız ve ödemeler doğrudan size geçer; Stripe’ın kart işlem ücretleri sizinle Stripe arasındadır. Biz hiçbir pay almayız. Stripe’ın işletmelere henüz hesap açmadığı yerlerde müşteriler ödemeyi işletmenizde yapar.",
  "pricing.faq.interval.q": "Aylık mı, yıllık mı?",
  "pricing.faq.interval.a":
    "{smallPlan} planı aylık {smallMonthly} ya da yıllık {smallAnnual} — {smallMonths} ay ücretsiz. {bigPlan} planı aylık {bigMonthly} ya da yıllık {bigAnnual}.",
  "pricing.faq.change.q": "Planımı değiştirebilir veya iptal edebilir miyim?",
  "pricing.faq.change.a":
    "Evet. Planınızı istediğiniz zaman değiştirebilir veya iptal edebilirsiniz. İptal ederseniz ödediğiniz dönemin sonuna kadar ücretli özellikleri kullanmaya devam eder, ardından {freePlan} planına dönersiniz — randevularınız, müşterileriniz ve geçmişiniz olduğu gibi kalır.",
  "pricing.faq.shop.q": "Çevrimiçi mağaza nedir?",
  "pricing.faq.shop.a":
    "{smallPlan} ve {bigPlan} planlarında profil sayfanızdan ürün ve hediye kartı satabilir, stok takibi yapabilir ve kart ödemesi alabilirsiniz. {freePlan} planında mağaza gizlidir.",
  "pricing.faq.offers.q": "Özel fırsatlar nasıl çalışır?",
  "pricing.faq.offers.a":
    "{freePlan} planı özel fırsat içermez. {smallPlan} planı ayda {smallOffers} fırsat içerir ve her biri en fazla {smallDays} gün sürer. {bigPlan} planı sınırsızdır, her fırsat en fazla {bigDays} gün sürer ve fırsatlarınız fırsatlar sayfasının en üstünde öne çıkarılabilir.",
  "pricing.faq.vat.q": "KDV dahil mi?",
  "pricing.faq.vat.a":
    "Gösterilen fiyatlar, uygulandığı yerlerde KDV hariçtir; KDV faturanızda gösterilir.",

  "pricing.cta.headline": "Bugün randevu kabul etmeye başlayın",
  "pricing.cta.sub": "Ayda ilk {count} randevu ücretsiz. Kart yok, sözleşme yok.",

  // -------------------------------------------------------------------------
  // /business
  // -------------------------------------------------------------------------
  "business.metaTitle": "Salon ve Güzellik İşletmesi Yazılımı | İşletmeler için Turkan Abla",
  "business.metaDescription":
    "Türkçe konuşan uzmanlar dünyanın her yerinden çevrimiçi randevu kabul edebilir. Çevrimiçi randevu, takvim, müşteriler, ekip, ödemeler ve pazarlama tek bir yerde. Turkan Abla pazar yerinden yeni müşteriler de gelir. Ücretsiz başlayın, komisyon yok.",
  "business.eyebrow": "Türkçe konuşan uzmanlar dünyanın her yerinden çevrimiçi randevu kabul edebilir",
  "business.headline": "Güzellik işletmenizi tek bir yerden yönetin",
  "business.sub": "Sakin saatlerinizi fırsatlarla doldurun, Turkan Abla dizininde bulunun; randevu ve pazarlamayı tek panelden yönetin. Hiçbir randevudan komisyon yok.",
  "business.value.title": "Takviminizi doldurmak için tasarlandı",
  "business.value.offpeak.title": "Boş saatleri sakin saat fırsatlarıyla doldurun",
  "business.value.offpeak.body":
    "Yalnızca sakin saatlerinizde indirim yapın. Fırsatlara göz atan müşteriler, aksi halde boş kalacak saatleri alır.",
  "business.value.directory.title": "Dizinde bulunun",
  "business.value.directory.body":
    "Profiliniz, hizmetleriniz ve müsait saatleriniz bir sonraki randevusunu arayan müşterilere listelenir. Başlamak ücretsiz.",
  "business.value.allinone.title": "Randevu ve pazarlama tek yerde",
  "business.value.allinone.body":
    "Takvim, müşteriler, hatırlatmalar, fırsatlar ve kampanyalar tek panelde; ikinci bir araçla uğraşmazsınız.",
  "business.preview.eyebrow": "Panelin içinden",
  "business.preview.title": "Gününüzü tek bakışta görün",
  "business.preview.sub":
    "Randevular, hizmetler, satışlar ve ekibiniz tek bir panelde düzenlenir. Aşağıdaki görsel doğrudan Turkan Abla’dan alınmıştır.",
  "business.preview.alt":
    "Randevu, ciro ve mağaza özetlerini gösteren Turkan Abla işletme paneli",
  "business.grid.title": "Modern bir güzellik işletmesinin ihtiyacı olan her şey",
  "business.grid.sub":
    "Ön büro, arka ofis ve hiçbir zaman vakit bulunamayan pazarlama için tek bir sistem.",
  "business.grid.booking.title": "Çevrimiçi randevu",
  "business.grid.booking.body":
    "Profilinizden, randevu bağlantınızdan, QR kodunuzdan ya da web sitesi widget’ınızdan gelen anlık saatler — doğrudan takviminize.",
  "business.grid.customers.title": "Müşteri yönetimi",
  "business.grid.customers.body":
    "Her müşteri kartında geçmiş, harcama, alerjiler, alerji testleri ve notlar.",
  "business.grid.staff.title": "Çalışan yönetimi",
  "business.grid.staff.body":
    "Ekibinizi kendi girişleri, çalışma saatleri ve hizmet atamalarıyla davet edin.",
  "business.grid.payments.title": "Ödemeler ve kaporalar",
  "business.grid.payments.body": "Kartla ödemeler doğrudan kendi Stripe hesabınıza, hizmete özel kaporalar, hediye kartları ve indirim kodları. Hiçbir randevudan komisyon yok.",
  "business.grid.reminders.title": "Otomatik hatırlatmalar",
  "business.grid.reminders.body": "Onaylar, randevudan önceki gün hatırlatmalar ve değerlendirme talepleri otomatik olarak gönderilir.",
  "business.grid.marketplace.title": "Pazar yerinde görünün",
  "business.grid.marketplace.body":
    "Profiliniz ve fırsatlarınız, bir sonraki randevusunu arayan Turkan Abla ziyaretçilerinin karşısına çıkar.",
  "business.grid.reports.title": "Raporlar ve analizler",
  "business.grid.reports.body": "Ciro, randevular, en çok tercih edilen hizmetler, çalışan performansı ve randevularınızın nereden geldiği.",
  "business.grid.crm.title": "E-posta ve SMS ile CRM",
  "business.grid.crm.body":
    "Müşterilerinizi içe aktarın, kitleler oluşturun, markanıza özel e-posta ve SMS kampanyaları gönderin; doğum günü, sizi özledik ve değerlendirme otomasyonlarını kurun. Yalnızca gönderdiğiniz kadar ödeyin: {emailCount} e-posta {emailPack}, SMS başına {smsPerText}p’den başlayan fiyatlarla.",
  "business.grid.app.title": "Uygulama gibi çalışır",
  "business.grid.app.body": "Turkan Abla’yı telefonunuza veya tabletinize ekleyin ve diğer uygulamalar gibi kullanın.",
  "business.pricing.title": "Komisyon yok. Hiçbir zaman.",
  "business.pricing.sub": "Ayda {count} randevu ücretsiz; kart bilgisi ve süre sınırı yok. Daha fazlasına ihtiyacınız olduğunda ayda {monthly} (ya da yılda {annual}, {months} ay ücretsiz) ile sınırsız randevu, kendi çevrimiçi mağazanız ve SMS hatırlatmaları (yakında) sizin. İlk ücretli planınız {trialMonths} ay ücretsizdir.",
  "business.pricing.cta": "Tüm ayrıntıları gör",
  // The same plans and prices in every country (plans.ts).
  "business.pricing.marketNote": "Her yerde aynı planlar ve fiyatlar; ücretler sterlin (GBP) olarak faturalandırılır. Hiçbir zaman komisyon yok.",
  "business.faq.anywhere.q": "Herhangi bir ülkeden katılabilir miyim?",
  "business.faq.anywhere.a": "Evet. Dünyanın her yerindeki Türkçe konuşan uzmanlar Turkan Abla’da çevrimiçi randevu kabul edebilir. Herkes aynı ücreti öder: {freePlan} ücretsiz, {smallPlan} ayda {smallMonthly}, {bigPlan} ayda {bigMonthly}; ücretler sterlin (GBP) olarak faturalandırılır. Komisyon yok.",
  "business.faq.cost.q": "Turkan Abla’nın ücreti ne kadar?",
  "business.faq.cost.a": "Başlamak ücretsiz. {freePlan} planı ayda {freeBookings} randevu, en fazla {freeStaff} çalışan ve pazar yeri profilinizi içerir; kart bilgisi gerekmez. {smallPlan} planı ayda {smallMonthly} (ya da yılda {smallAnnual}, {smallMonths} ay ücretsiz) karşılığında sınırsız randevu, kendi çevrimiçi mağazanız ve SMS hatırlatmaları (yakında) sunar. {bigPlan} planı ise ayda {bigMonthly} karşılığında sınırsız çalışan ve sınırsız fırsat sunar. İlk ücretli planınız {trialMonths} ay ücretsizdir ve hiçbir planda komisyon yoktur.",
  "business.faq.commission.q": "Kazancımdan komisyon alıyor musunuz?",
  "business.faq.commission.a": "Hayır. Hangi planda olursanız olun ve randevu nereden gelirse gelsin (pazar yeri, kendi bağlantınız, widget’ınız ya da randevusuz gelen müşteri) hiçbir zaman komisyon almayız. Kazancımız müşterilerinizden değil, seçtiğiniz plandan gelir. Kartla yapılan ödemeler doğrudan kendi Stripe hesabınıza geçer; nakit ödemeyi müşteri salonunuzda size yapar.",
  "business.faq.found.q": "Müşteriler beni nasıl buluyor?",
  "business.faq.found.a":
    "Profiliniz Turkan Abla pazar yerinde listelenir, fırsatlarınız da fırsatlar bölümünde görünür. Ayrıca istediğiniz yerde paylaşabileceğiniz bir randevu bağlantısı, QR kod ve web sitesi widget’ı alırsınız.",
  "business.faq.staff.q": "Çalışanlarım da kullanabilir mi?",
  "business.faq.staff.a":
    "Evet — çalışanların kendi girişleri, takvimleri ve hizmetleri olur, izinlerini de kendileri ekleyebilir. {freePlan} ve {smallPlan} planları en fazla {staff} kişi içerir; {bigPlan} planı sınırsızdır.",
  "business.faq.contract.q": "Sözleşme var mı?",
  "business.faq.contract.a":
    "Sözleşme ve asgari süre yok. İstediğiniz zaman iptal edin; ödediğiniz dönemin sonuna kadar ücretli özellikleri kullanmaya devam eder, ardından tüm verileriniz yerinde kalarak {freePlan} planına dönersiniz.",
  "business.seo.industries": "Sektörünüz için tasarlandı",
  "business.seo.features": "Özellikleri keşfedin",
  "business.seo.industryLink": "{industry} için yazılım",
  "business.cta.headline": "Güzellik işletmeleri için kurulan platforma katılın",
  "business.cta.sub": "Profilinizi dakikalar içinde kurun. Başlamak ücretsiz, kart bilgisi gerekmez.",
  "business.cta.label": "İşletmenizi ekleyin",
  "business.wa.label": "WhatsApp’tan bize yazın",
  "business.wa.message": "Merhaba Turkan Abla, işletmemi eklemek için yardım almak istiyorum.",
  "contact.wa.label": "İşletmeler: WhatsApp’tan yazın",
  "contact.wa.message": "Merhaba Turkan Abla, işletmemi eklemek için yardım almak istiyorum.",

  // -------------------------------------------------------------------------
  // /business/features
  // -------------------------------------------------------------------------
  "businessFeatures.metaTitle": "Özellikler | İşletmeler için Turkan Abla",
  "businessFeatures.metaDescription":
    "Turkan Abla işletme yazılımına dahil olan her şey — randevu takvimi, çalışan yönetimi, güzellik CRM’i, ödemeler, hatırlatmalar, pazarlama araçları, değerlendirmeler ve raporlar.",
  "businessFeatures.eyebrow": "İşletmeler için Turkan Abla",
  "businessFeatures.headline": "İşletmenizin ihtiyacı olan tüm araçlar tek bir yerde",
  "businessFeatures.sub":
    "İlk randevudan beşinci tekrar randevusuna kadar: her planın neleri içerdiğini görün.",
  "businessFeatures.cat.bookings": "Randevular ve Takvim",
  "businessFeatures.cat.team": "Ekip",
  "businessFeatures.cat.clients": "Müşteriler ve Pazarlama",
  "businessFeatures.cat.payments": "Ödemeler ve Raporlar",
  "businessFeatures.cta.headline": "Kendi hizmetlerinizle nasıl göründüğünü görün",
  "businessFeatures.cta.sub": "Dakikalar içinde ücretsiz kurun — kart bilgisi gerekmez.",
  "pricing.upgradeExisting": "İşletmeniz zaten kayıtlı mı? Panelinizden planınızı yükseltin",
  "partnersPage.title": "Kurucu iş ortağımız olun | Turkan Abla",
  "partnersPage.description": "Kurucu iş ortakları: ilk 50 işletmeye lansmanda öne çıkan bir yer, {smallPlan} veya {bigPlan} planında {trialMonths} ay ücretsiz ve hiçbir zaman komisyon yok.",
  "partnersPage.badge": "Kurucu iş ortakları · yalnızca ilk 50",
  "partnersPage.heading": "Boş saatlerinizi doldurun. Çevrimiçi randevu kabul edin.",
  "partnersPage.sub": "Turkan Abla, nerede çalışırlarsa çalışsınlar Türkçe ve İngilizce konuşan güzellik ve bakım uzmanları için bir randevu platformudur.",
  "partnersPage.offer": "{trialMonths} ay ücretsiz",
  "partnersPage.offerSub": "{smallPlan} veya {bigPlan} planında, her yeni işletmede olduğu gibi; ayrıca lansmanda öne çıkan bir profil ve hiçbir randevudan komisyon yok. Profilinizi de sizin için biz kuruyoruz.",
  "partnersPage.jump": "Yerimi ayır ↓",
  "partnersPage.point1": "Instagram ve Google’dan 7/24 çevrimiçi randevu",
  "partnersPage.point2": "Gelmeyen müşteriyi azaltan otomatik hatırlatmalar",
  "partnersPage.point3": "Sakin saatleri dolduran fırsatlar",
  "partnersPage.point4": "Türkçe ve İngilizce profil",
  "partnersPage.form.business": "İşletme adı",
  "partnersPage.form.businessPh": "örn. Glow by Elif",
  "partnersPage.form.name": "Adınız",
  "partnersPage.form.namePh": "Ad ve soyad",
  "partnersPage.form.email": "E-posta",
  "partnersPage.form.emailPh": "siz@ornek.com",
  "partnersPage.form.phone": "WhatsApp numarası",
  "partnersPage.form.phonePh": "+90 5… ya da +44 7…",
  "partnersPage.form.what": "Ne yapıyorsunuz?",
  "partnersPage.form.cat.hair": "Saç",
  "partnersPage.form.cat.nails": "Tırnak",
  "partnersPage.form.cat.lashes_brows": "Kirpik & kaş",
  "partnersPage.form.cat.makeup": "Makyaj",
  "partnersPage.form.cat.skin": "Cilt",
  "partnersPage.form.cat.massage": "Masaj",
  "partnersPage.form.cat.other": "Diğer",
  "partnersPage.form.consent": "Lansman haberleri ve ipuçları gönderin (isteğe bağlı).",
  "partnersPage.form.cta": "Ücretsiz {trialMonths} ayımı al",
  "partnersPage.form.sending": "Yeriniz kaydediliyor…",
  "partnersPage.form.fine": "Kart bilgisi gerekmez. İstediğiniz zaman iptal edebilirsiniz. Bilgilerinizi yalnızca hesabınızı kurmak için kullanırız.",
  "partnersPage.form.doneTitle": "Kaydınız alındı",
  "partnersPage.form.doneBody": "Kurucu iş ortağı yeriniz ayrıldı. Profilinizi sizin için kurmak üzere 48 saat içinde WhatsApp’tan size yazacağız.",
  "partnersPage.form.doneWa": "Şimdi WhatsApp’tan yaz",
  "partnersPage.form.error": "Bir sorun oluştu. Lütfen tekrar deneyin.",
  "comingSoon.title": "Çok yakında | Turkan Abla",
  "comingSoon.description": "Turkan Abla çok yakında: dünyanın her yerinde Türkçe konuşan güzellik uzmanlarını bulun ve birkaç dokunuşla randevu alın.",
  "comingSoon.eyebrow": "Güzellik ve bakım randevuları",
  "comingSoon.heading": "Çok yakında",
  "comingSoon.body": "Açılışa hazırlanıyoruz. Yakında Türkçe konuşan güzellik uzmanlarını bulup birkaç dokunuşla randevu alabileceksiniz.",
  "comingSoon.point1": "Dakikalar içinde randevu",
  "comingSoon.point2": "Sakin saat fırsatları",
  "comingSoon.point3": "Doğrulanmış değerlendirmeler",
  "comingSoon.follow": "Lansman haberleri için bizi takip edin",
};

export const marketingMessages: Messages<typeof en> = { en, tr };
