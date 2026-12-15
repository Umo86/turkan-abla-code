/**
 * The home page and the discovery surface: hero, benefit cards, the business
 * banner, the category grid, the value proposition, the featured/live listings,
 * the offers section and every control on /discover.
 *
 * Read the style rules in ../t.ts before adding a Turkish value.
 *
 * ---------------------------------------------------------------------------
 * THREE LABEL MAPS LIVE HERE, and other namespaces may reuse them
 * ---------------------------------------------------------------------------
 * `category.<Exact English category>` mirrors src/lib/constants.ts
 * `serviceCategories` one-for-one. The English string stays the stored value
 * and the URL parameter; only the label is translated. Use
 * `categoryLabelKey(value)` rather than building the key by hand - it returns
 * null for a category that is not in the list (the API's "Beauty" default, or
 * a value added to constants.ts without a translation) so the caller can fall
 * back to the raw string instead of rendering a missing key.
 *
 * `availability.*` maps the display copy that src/app/api/businesses/route.ts
 * computes SERVER-SIDE in English. That route should eventually return a code;
 * until it does, `availabilityLabelKeys` translates the four known strings at
 * the render site.
 *
 * `match.*` does the same for the static reasons produced by
 * src/lib/recommendations.ts. The interpolated ones ("Offers Nails",
 * "2.4 km away", "Based in London") are deliberately NOT mapped - they need a
 * structured reason code before they can be translated.
 */

import type { Messages, TFunction, TrOf } from "../t.ts";

const en = {
  // ---- home: hero
  "home.hero.eyebrow": "The beauty marketplace",
  "home.hero.title": "Find your",
  "home.hero.highlight": "glow.",
  "home.hero.subtitle": "Book Turkish-speaking beauty professionals near you.",
  "search.date": "Date",
  "search.anyDate": "Any date",
  "search.preferred": "Preferred date",
  "home.hero.offersCta": "Explore current offers",

  // ---- home: "How to book", three numbered steps for customers
  "home.steps.eyebrow": "How it works",
  "home.steps.title": "How to book",
  "home.steps.subtitle": "Book in three simple steps.",
  "home.steps.search.title": "Search",
  "home.steps.search.body": "Choose a service and a city. Compare prices and reviews. No account needed.",
  "home.steps.time.title": "Pick a time",
  "home.steps.time.body": "Open a business and choose a date and a time that suit you. Pick a professional, or anyone available.",
  "home.steps.book.title": "Book",
  "home.steps.book.body": "Sign in with a code we email you and confirm. We email you the booking details.",
  "home.steps.cta": "Find a service",

  // ---- home: business platform banner
  "home.business.eyebrow": "For salons and beauty professionals",
  "home.business.title": "Run your salon from one dashboard",
  "home.business.body": "Turkish-speaking professionals anywhere can get booked. Bookings, automatic reminders, team rotas, online payments and client records, all in one place.",
  "home.business.freePrice": "Free",
  "home.business.freeSuffix": "to start",
  "home.business.freeNote": {
    one: "{freePlan} plan: 1 booking a month, no card needed",
    other: "{freePlan} plan: {count} bookings a month, no card needed",
  },
  "home.business.paidNote":
    "a month on {smallPlan} for unlimited bookings, or {annual} a year with {months} months free",
  "home.business.commission": "No commission. Ever.",
  "home.business.perks": "On {smallPlan} and {bigPlan}: your own shop and SMS reminders (coming soon). Cancel any time.",
  // The same plans and prices in every country (plans.ts).
  "home.business.marketNote": "The same plans and prices everywhere, billed in GBP. Your first paid plan is free for {trialMonths} months.",
  "home.business.listCta": "List your business",
  "home.business.pricingCta": "See pricing",
  "home.businessLink.prompt": "For salon owners and beauty professionals",
  "home.businessLink.cta": "See how Turkan Abla works for business →",

  // ---- home: closing call to action
  "home.closing.eyebrow": "Free to join",
  "home.closing.title": "Find the right service and book it",
  "home.closing.body":
    "Creating an account is free. Manage your appointments, get reminders and collect rewards.",
  "home.closing.findCta": "Find an appointment",
  "home.closing.accountCta": "Create a free account",

  // ---- home: "Socialise with us" Instagram section
  "home.social.eyebrow": "Instagram",
  "home.social.title": "Socialise with us",
  "home.social.intro": "New looks, salon stories and quiet-time deals, straight from our Instagram.",
  "home.social.followCta": "Follow us on Instagram",
  "home.social.newTab": "(opens in a new tab)",
  "home.social.postFallbackAlt": "Instagram post from {handle}",
  "home.social.video": "Video",
  "home.social.carousel": "Several photos",

  // ---- the search form, and the identical controls on /discover
  "search.formAria": "Find a beauty appointment",
  "search.service": "Treatment",
  "search.city": "Location",
  "search.area": "Area",
  "search.allServices": "All treatments",
  "search.allCities": "All cities",
  "search.allAreas": "All areas",
  "search.selectCityFirst": "Select a city first",
  "search.submit": "Search",

  // ---- the category grid
  "categories.title": "Browse treatments",
  "categories.subtitle": "Hair, nails, skin, spa and more, from salons and professionals near you.",
  "categories.viewAll": "View all",
  "categories.allServices": "All services",
  "categories.tile.hair.name": "Hair Styling",
  "categories.tile.hair.desc": "Expert cuts, colour and blow-dries",
  "categories.tile.spa.name": "Spa",
  "categories.tile.spa.desc": "Massage and relaxing spa treatments",
  "categories.tile.nails.name": "Nails",
  "categories.tile.nails.desc": "Manicures and pedicures",
  "categories.tile.skin.name": "Facials & Skin",
  "categories.tile.skin.desc": "Facials and skincare treatments",

  // ---- service category labels. Keyed by the EXACT stored English string.
  "category.Hair Styling": "Hair Styling",
  "category.Hair Color": "Hair Colour",
  "category.Hair Extensions": "Hair Extensions",
  "category.Barbering": "Barbering",
  "category.Spa & Massage": "Spa & Massage",
  "category.Nails": "Nails",
  "category.Manicure": "Manicure",
  "category.Pedicure": "Pedicure",
  "category.Facials & Skin": "Facials & Skin",
  "category.Aesthetics": "Aesthetics",
  "category.Botox & Fillers": "Botox & Fillers",
  "category.Makeup": "Makeup",
  "category.Lashes & Brows": "Lashes & Brows",
  "category.Laser Hair Removal": "Laser Hair Removal",
  "category.Waxing": "Waxing",
  "category.Threading": "Threading",
  "category.Teeth Whitening": "Teeth Whitening",
  "category.Tanning": "Tanning",
  "category.Piercing": "Piercing",
  "category.Tattoo": "Tattoo",
  "category.Other": "Other",
  // The fallback label when a business has no category yet
  // (businessCategory.chosenPrimaryCategory) - r56 R11.
  "category.Beauty": "Beauty",

  // ---- featured partners
  "today.eyebrow": "Today only",
  "today.title": "Today’s deals",
  "today.subtitle": "Quiet-time discounts running at these businesses today.",
  "today.until": "until {time}",
  "today.cta": "See times",
  "featured.eyebrow": "Live marketplace",
  "featured.title": "Available to book",
  "featured.subtitle": "Salons and professionals you can book today.",
  "featured.viewAll": "View all businesses",
  "featured.verified": "Verified",
  "featured.from": "From",
  "featured.availability": "Availability",

  // ---- vocabulary shared by every listing card
  // "Sponsored" is the unambiguous paid-placement disclosure (UK ASA), shared
  // by every surface where payment changes the order: homepage featured cards,
  // /discover list + map cards and the offers page.
  "listing.promoted": "Sponsored",
  "listing.seeServices": "See services",
  "listing.serviceArea": "Service area shown on profile",
  "listing.viewServices": "View services and times",
  "listing.verifiedProvider": "Verified business",
  "listing.new": "New",
  "listing.googleRating": "{rating} on Google",
  // Shown only when a listing row arrives with a blank businessName. The
  // normalizer keeps the English sentinel because the value is also what the
  // search box filters on; this is the label the card renders.
  "listing.unnamedProvider": "Beauty business",

  // ---- availabilityLabel() in src/app/api/businesses/route.ts
  "availability.sameDay": "Same-day appointments",
  "availability.weekends": "Weekend appointments",
  "availability.evenings": "Evening appointments",
  "availability.viewTimes": "View available times",

  // ---- delivery modes
  "delivery.physical": "At the business",
  "delivery.mobile": "Mobile",
  "delivery.online": "Online",

  // ---- the static match reasons from src/lib/recommendations.ts
  "match.sameDay": "Same-day availability",
  "match.postcode": "Matches your postcode",
  "match.budget": "Within your typical budget",
  "match.mobile": "Offers mobile appointments",
  "match.online": "Offers online appointments",
  "match.atVenue": "Appointments at the business",
  "match.offers": "Offers {service}",
  "match.distance": "{km} km away",
  "match.city": "Based in {city}",
  "match.speaks": "Speaks {language}",

  // ---- special offers
  "offers.loading": "Finding current offers…",
  "offers.error.title": "Offers are temporarily unavailable",
  "offers.error.body": "Please try again in a moment.",
  "offers.error.retry": "Try again",
  "offers.empty.title": "No active offers right now",
  "offers.empty.body": "Browse businesses and appointment times instead.",
  "offers.empty.cta": "Find an appointment",
  "offers.count": {
    one: "1 live deal · up to {percent}% off",
    other: "{count} live deals · up to {percent}% off",
  },
  "offers.heading.lead": "Today’s best",
  "offers.heading.highlight": "beauty deals",
  "offers.intro":
    "Real savings from salons and professionals. Price, expiry date and availability are shown up front, with no surprises at checkout.",
  "offers.featured": "Featured deals",
  "offers.sort": "Sort",
  "offers.sort.ending": "Ending soonest",
  "offers.sort.saving": "Biggest saving",
  "offers.sort.price": "Lowest price",
  "offers.type.all": "All deals",
  "offers.type.services": "Services",
  "offers.type.package": "Packages",
  "offers.type.giftcard": "Gift cards",
  "offers.none.all": "No deals right now",
  "offers.none.services": "No services on offer right now",
  "offers.none.package": "No packages right now",
  "offers.none.giftcard": "No gift cards right now",
  "offers.showAll": "Show all deals",
  "offers.save": "Save {percent}%",
  "offers.saveShort": "-{percent}%",
  "offers.flashSale": "Flash sale",
  "offers.flashShort": "Flash",
  "offers.grab": "View deal",
  "offers.remaining": { one: "Only 1 left", other: "Only {count} left" },
  "offers.remainingShort": { one: "1 left", other: "{count} left" },
  "offers.viewDeal": "View deal",
  "offers.badge.giftcard": "Gift card",
  "offers.badge.sessions": { one: "1 session", other: "{count} sessions" },
  "offers.badge.bundle": "Bundle",
  "offers.countdown.ended": "Ended",
  "offers.countdown.days": "{days}d {hours}h left",
  "offers.countdown.hours": "{hours}h {minutes}m left",
  "offers.countdown.minutes": "{minutes}m {seconds}s left",
  "offers.locked.title": { one: "See the deal", other: "See all {count} deals" },
  "offers.locked.body":
    "Create a free account to see every offer, save your favourites and book online.",
  "offers.locked.cta": "Create a free account",
  "offers.locked.member": "Already have an account?",
  "offers.locked.signIn": "Sign in",

  // ---- discovery
  "discover.hero.title": "Discover beauty near you",
  "discover.hero.subtitle": "Compare local salons and professionals and book in minutes.",
  "discover.eyebrow": "Beauty professionals near you",
  "discover.title.recommended": "Recommended for you",
  "discover.title.default": "Find your next appointment",
  "discover.subtitle":
    "Compare services, prices and availability before you create an account.",
  "discover.view.aria": "Results view",
  "discover.view.list": "List",
  "discover.view.map": "Map",
  "discover.filters.business": "Business",
  "discover.filters.businessPlaceholder": "Name, category or town",
  "discover.filters.postcode": "Postcode",
  "discover.filters.allPostcodes": "All postcodes",
  "discover.filters.more": "More",
  "listing.quietTime": "Quiet-time deals up to {percent}% off",
  "discover.filters.toggle": "Filters",
  "discover.filters.toggleCount": "Filters ({count})",
  "discover.filters.hide": "Hide filters",
  "discover.filters.moreOne": "More (1)",
  "discover.filters.minRating": "Minimum rating",
  "discover.filters.anyRating": "Any rating",
  "discover.filters.ratingChip": "{rating}+ rating",
  "discover.filters.clear": "Clear filters",
  "discover.error.title": "Businesses are temporarily unavailable",
  "discover.error.body": "We couldn’t load businesses just now. Please try again, or explore current offers.",
  "discover.error.retry": "Try again",
  "discover.error.offers": "Explore offers",
  "discover.map.count": {
    one: "1 business on the map",
    other: "{count} businesses on the map",
  },
  "discover.map.hint":
    "Select a pin or a listing to highlight that business.",
  // ---- DiscoverMap.tsx. The legend and the marker tooltip render CATEGORY
  // names, which are stored English values - they go through categoryLabelKey
  // exactly as the listing cards do, so the map cannot drift from the list.
  "discover.map.unavailable": "The map is unavailable. You can still browse every business in the list.",
  "discover.map.loading": "Loading map…",
  "discover.map.aria": "Map of the businesses in the list. The list has the same businesses.",
  "discover.map.noPins": "These businesses have no map location yet. You can still browse them all in the list.",
  "discover.map.noLocation": {
    one: "1 business has no map location yet. It is still in the list.",
    other: "{count} businesses have no map location yet. They are still in the list.",
  },
  "discover.map.popupClose": "Close",
  // Mapbox's own control labels and gesture hints (Map `locale` option).
  "discover.map.zoomIn": "Zoom in",
  "discover.map.zoomOut": "Zoom out",
  "discover.map.ctrlScroll": "Use ctrl + scroll to zoom the map",
  "discover.map.cmdScroll": "Use ⌘ + scroll to zoom the map",
  "discover.map.twoFingers": "Use two fingers to move the map",
  "discover.map.attribution": "Map credits",
  "discover.map.logo": "Mapbox homepage",
  "discover.map.legendAria": "Map category colours",
  "discover.map.legendTitle": "Categories",
  "discover.map.markerTitle": "{name} · {category}",
  "discover.listing.aria": "{name} listing",
  "discover.listing.ariaSelected": "{name} listing, selected on map",
  "discover.listing.selected": "Selected",
  "discover.listing.from": "From",
  "discover.card.startingFrom": "Starting from",
  "discover.card.nextAppointment": "Next available",
  "discover.empty.category.title": "No {category} businesses here yet",
  "discover.empty.category.body": "If you run a {category} business, list it and be the first one on Turkan Abla.",
  "discover.empty.onboarding.title": "New salons are joining in your area",
  "discover.empty.onboarding.body": "Post what you need, and local professionals can send you a price. Or check back soon.",
  // Where customer job requests are off (Turkish cities for now): no "post what you need".
  "discover.empty.onboarding.bodyNoJobs": "See today’s offers, or check back soon.",
  "discover.empty.all.title": "No businesses match these filters",
  "discover.empty.all.body": "If you run a beauty business, list it and be the first one in this area.",
  "discover.listBusiness": "List your business",
} as const;

const tr: TrOf<typeof en> = {
  // ---- home: hero
  "home.hero.eyebrow": "Güzellik platformu",
  "home.hero.title": "Işıltınızı",
  "home.hero.highlight": "keşfedin.",
  "home.hero.subtitle": "Yakınınızdaki Türkçe konuşan güzellik uzmanlarından randevu alın.",
  "search.date": "Tarih",
  "search.anyDate": "Tüm tarihler",
  "search.preferred": "Tercih edilen tarih",
  "home.hero.offersCta": "Güncel fırsatları keşfet",

  // ---- home: "How to book"
  "home.steps.eyebrow": "Nasıl çalışır",
  "home.steps.title": "Nasıl randevu alırsınız?",
  "home.steps.subtitle": "Üç kolay adımda randevu alın.",
  "home.steps.search.title": "Arayın",
  "home.steps.search.body": "Bir hizmet ve şehir seçin. Fiyatları ve değerlendirmeleri karşılaştırın. Hesap gerekmez.",
  "home.steps.time.title": "Saat seçin",
  "home.steps.time.body": "Bir işletmeyi açın, size uygun günü ve saati seçin. İsterseniz bir uzman seçin ya da müsait olan herhangi bir uzmanla devam edin.",
  "home.steps.book.title": "Randevu alın",
  "home.steps.book.body": "E-postanıza gönderdiğimiz kodla giriş yapın ve onaylayın. Randevu ayrıntılarını size e-postayla göndeririz.",
  "home.steps.cta": "Hizmet bulun",

  // ---- home: business platform banner
  "home.business.eyebrow": "Salonlar ve güzellik uzmanları için",
  "home.business.title": "Salonunuzu tek bir panelden yönetin",
  "home.business.body": "Türkçe konuşan uzmanlar dünyanın her yerinden çevrimiçi randevu kabul edebilir. Randevu takvimi, otomatik hatırlatmalar, ekip vardiyaları, çevrimiçi ödemeler ve müşteri kayıtları tek bir yerde.",
  "home.business.freePrice": "Ücretsiz",
  // Rendered inline right after freePrice, so the two read as one phrase:
  // "Ücretsiz başlangıç". "başlangıç için" put the words in English order and
  // came out as "Ücretsiz başlangıç için".
  "home.business.freeSuffix": "başlangıç",
  "home.business.freeNote": {
    one: "{freePlan} planı: ayda 1 randevu, kart bilgisi gerekmez",
    other: "{freePlan} planı: ayda {count} randevu, kart bilgisi gerekmez",
  },
  "home.business.paidNote":
    "aylık ücretle {smallPlan} planında sınırsız randevu. Ya da yılda {annual} ödeyin, {months} ay bedava olsun.",
  "home.business.commission": "Komisyon yok. Hiçbir zaman.",
  "home.business.perks": "{smallPlan} ve {bigPlan} planlarında kendi mağazanız ve SMS hatırlatmaları (yakında). İstediğiniz zaman iptal edebilirsiniz.",
  // The same plans and prices in every country (plans.ts).
  "home.business.marketNote": "Her yerde aynı planlar ve fiyatlar; sterlin (GBP) olarak faturalandırılır. İlk ücretli planınız {trialMonths} ay ücretsizdir.",
  "home.business.listCta": "İşletmenizi ekleyin",
  "home.business.pricingCta": "Fiyatları gör",
  "home.businessLink.prompt": "Salon sahipleri ve güzellik uzmanları için",
  "home.businessLink.cta": "İşletmeler için Turkan Abla’yı inceleyin →",

  // ---- home: closing call to action
  "home.closing.eyebrow": "Kayıt ücretsiz",
  "home.closing.title": "Doğru hizmeti bulun ve randevunuzu alın",
  "home.closing.body":
    "Hesap oluşturmak ücretsizdir. Randevularınızı yönetin, hatırlatma alın ve ödül kazanın.",
  "home.closing.findCta": "Randevu bul",
  "home.closing.accountCta": "Ücretsiz hesap oluştur",

  // ---- home: "Socialise with us" Instagram section
  "home.social.eyebrow": "Instagram",
  "home.social.title": "Bizi takip edin",
  "home.social.intro": "Yeni görünümler, salonlardan hikâyeler ve sakin saat fırsatları; hepsi Instagram hesabımızda.",
  "home.social.followCta": "Instagram’da takip et",
  "home.social.newTab": "(yeni sekmede açılır)",
  "home.social.postFallbackAlt": "Instagram gönderisi: {handle}",
  "home.social.video": "Video",
  "home.social.carousel": "Birden fazla fotoğraf",

  // ---- the search form, and the identical controls on /discover
  "search.formAria": "Güzellik randevusu bulun",
  "search.service": "Hizmet",
  "search.city": "Şehir",
  "search.area": "Bölge",
  "search.allServices": "Tüm hizmetler",
  "search.allCities": "Tüm şehirler",
  "search.allAreas": "Tüm bölgeler",
  "search.selectCityFirst": "Önce şehir seçin",
  "search.submit": "Ara",

  // ---- the category grid
  "categories.title": "Kategoriye göre inceleyin",
  "categories.subtitle":
    "Saç, tırnak, cilt, spa ve daha fazlası — yakınınızdaki işletmelerden.",
  "categories.viewAll": "Tümünü gör",
  "categories.allServices": "Tüm hizmetler",
  "categories.tile.hair.name": "Saç Tasarımı",
  "categories.tile.hair.desc": "Uzman kesim, renk ve fön",
  "categories.tile.spa.name": "Spa",
  "categories.tile.spa.desc": "Masaj ve rahatlatıcı spa bakımları",
  "categories.tile.nails.name": "Tırnak",
  "categories.tile.nails.desc": "Manikür ve pedikür",
  "categories.tile.skin.name": "Yüz ve Cilt Bakımı",
  "categories.tile.skin.desc": "Yüz ve cilt bakımı uygulamaları",

  // ---- service category labels
  "category.Hair Styling": "Saç Tasarımı",
  "category.Hair Color": "Saç Boyama",
  "category.Hair Extensions": "Saç Kaynağı",
  "category.Barbering": "Erkek Kuaförü",
  "category.Spa & Massage": "Spa ve Masaj",
  "category.Nails": "Tırnak",
  "category.Manicure": "Manikür",
  "category.Pedicure": "Pedikür",
  "category.Facials & Skin": "Cilt Bakımı",
  "category.Aesthetics": "Estetik",
  "category.Botox & Fillers": "Botoks ve Dolgu",
  "category.Makeup": "Makyaj",
  "category.Lashes & Brows": "Kirpik ve Kaş",
  "category.Laser Hair Removal": "Lazer Epilasyon",
  "category.Waxing": "Ağda",
  "category.Threading": "İp Epilasyonu",
  "category.Teeth Whitening": "Diş Beyazlatma",
  "category.Tanning": "Bronzlaşma",
  "category.Piercing": "Piercing",
  "category.Tattoo": "Dövme",
  "category.Other": "Diğer",
  "category.Beauty": "Güzellik",

  // ---- featured partners
  "today.eyebrow": "Sadece bugün",
  "today.title": "Bugünün fırsatları",
  "today.subtitle": "Bu işletmelerde bugün geçerli sakin saat indirimleri.",
  "today.until": "{time} saatine kadar",
  "today.cta": "Saatleri gör",
  "featured.eyebrow": "Canlı pazar yeri",
  "featured.title": "Randevuya açık işletmeler",
  "featured.subtitle": "Bugün randevu alabileceğiniz salonlar ve uzmanlar.",
  "featured.viewAll": "Tüm işletmeleri gör",
  "featured.verified": "Doğrulanmış",
  "featured.from": "Başlangıç fiyatı",
  "featured.availability": "Müsaitlik",

  // ---- vocabulary shared by every listing card
  // "Sponsorlu" is the established Turkish disclosure for paid placement -
  // one label wherever payment changes the order.
  "listing.promoted": "Sponsorlu",
  // Button, so bare imperative - and it now matches its sibling below.
  "listing.seeServices": "Hizmetleri gör",
  "listing.serviceArea": "Hizmet bölgesi profilde belirtilmiştir",
  "listing.viewServices": "Hizmetleri ve saatleri gör",
  "listing.verifiedProvider": "Doğrulanmış işletme",
  "listing.new": "Yeni",
  "listing.googleRating": "Google’da {rating}",
  "listing.unnamedProvider": "Güzellik işletmesi",

  // ---- availabilityLabel() in src/app/api/businesses/route.ts
  "availability.sameDay": "Aynı gün randevuları",
  "availability.weekends": "Hafta sonu randevuları",
  "availability.evenings": "Akşam randevuları",
  "availability.viewTimes": "Müsait saatleri gör",

  // ---- delivery modes
  "delivery.physical": "İşletmede",
  "delivery.mobile": "Adrese hizmet",
  "delivery.online": "Çevrimiçi",

  // ---- the static match reasons from src/lib/recommendations.ts
  "match.sameDay": "Aynı gün müsaitlik",
  "match.postcode": "Posta kodunuzla eşleşiyor",
  "match.budget": "Bütçenize uygun",
  "match.mobile": "Adrese hizmet veriyor",
  // A business "randevu verir"; "randevu sunmak" is the English verb borrowed.
  "match.online": "Çevrimiçi randevu veriyor",
  "match.atVenue": "Kendi işletmesinde randevu veriyor",
  "match.offers": "{service} hizmeti veriyor",
  "match.distance": "{km} km uzakta",
  "match.city": "Konum: {city}",
  "match.speaks": "{language} konuşuluyor",

  // ---- special offers
  "offers.loading": "Güncel fırsatlar getiriliyor…",
  "offers.error.title": "Fırsatlara şu anda ulaşılamıyor",
  "offers.error.body": "Lütfen birazdan tekrar deneyin.",
  "offers.error.retry": "Tekrar dene",
  "offers.empty.title": "Şu anda yayında fırsat yok",
  "offers.empty.body": "Bunun yerine işletmeleri ve randevu saatlerini inceleyebilirsiniz.",
  "offers.empty.cta": "Randevu bul",
  "offers.count": {
    one: "1 fırsat yayında · en fazla %{percent} indirim",
    other: "{count} fırsat yayında · en fazla %{percent} indirim",
  },
  "offers.heading.lead": "Bugünün en iyi",
  "offers.heading.highlight": "güzellik fırsatları",
  "offers.intro": "Salonlardan ve uzmanlardan gerçek indirimler. Fiyat, son kullanma tarihi ve müsaitlik baştan gösterilir; ödeme adımında sürpriz yok.",
  "offers.featured": "Öne çıkan fırsatlar",
  "offers.sort": "Sırala",
  "offers.sort.ending": "Süresi en yakın",
  "offers.sort.saving": "En yüksek indirim",
  "offers.sort.price": "En düşük fiyat",
  "offers.type.all": "Tüm fırsatlar",
  "offers.type.services": "Hizmetler",
  "offers.type.package": "Paketler",
  "offers.type.giftcard": "Hediye kartları",
  "offers.none.all": "Şu anda fırsat yok",
  "offers.none.services": "Şu anda hizmet fırsatı yok",
  "offers.none.package": "Şu anda paket fırsatı yok",
  "offers.none.giftcard": "Şu anda hediye kartı fırsatı yok",
  "offers.showAll": "Tüm fırsatları göster",
  "offers.save": "%{percent} tasarruf",
  "offers.saveShort": "-%{percent}",
  "offers.flashSale": "Flaş indirim",
  "offers.flashShort": "Flaş",
  // Card button, alongside "Fırsatı gör" - both take the bare imperative.
  "offers.grab": "Fırsatı gör",
  "offers.remaining": { one: "Son 1 adet", other: "Son {count} adet" },
  "offers.remainingShort": { one: "1 adet kaldı", other: "{count} adet kaldı" },
  "offers.viewDeal": "Fırsatı gör",
  "offers.badge.giftcard": "Hediye kartı",
  "offers.badge.sessions": { one: "1 seans", other: "{count} seans" },
  "offers.badge.bundle": "Hizmet paketi",
  "offers.countdown.ended": "Sona erdi",
  "offers.countdown.days": "{days}g {hours}sa kaldı",
  "offers.countdown.hours": "{hours}sa {minutes}dk kaldı",
  "offers.countdown.minutes": "{minutes}dk {seconds}sn kaldı",
  "offers.locked.title": {
    one: "Fırsatı görün",
    other: "{count} fırsatın tamamını görün",
  },
  "offers.locked.body":
    "Tüm fırsatları görmek, favorilerinizi kaydetmek ve çevrimiçi randevu almak için ücretsiz hesap oluşturun.",
  "offers.locked.cta": "Ücretsiz hesap oluştur",
  "offers.locked.member": "Zaten hesabınız var mı?",
  "offers.locked.signIn": "Giriş yap",

  // ---- discovery
  "discover.hero.title": "Yakınınızdaki güzellik hizmetlerini keşfedin",
  "discover.hero.subtitle": "Yakınınızdaki salonları ve uzmanları karşılaştırın, dakikalar içinde randevu alın.",
  "discover.eyebrow": "Yakınınızdaki güzellik uzmanları",
  "discover.title.recommended": "Size önerilenler",
  "discover.title.default": "Bir sonraki randevunuzu bulun",
  "discover.subtitle":
    "Hesap oluşturmadan önce hizmetleri, fiyatları ve müsaitliği karşılaştırın.",
  "discover.view.aria": "Sonuç görünümü",
  "discover.view.list": "Liste",
  "discover.view.map": "Harita",
  "discover.filters.business": "İşletme",
  "discover.filters.businessPlaceholder": "İsim, kategori veya şehir",
  "discover.filters.postcode": "Posta kodu",
  "discover.filters.allPostcodes": "Tüm posta kodları",
  "discover.filters.more": "Daha fazla",
  "listing.quietTime": "Sakin saat: en fazla %{percent} indirim",
  "discover.filters.toggle": "Filtreler",
  "discover.filters.toggleCount": "Filtreler ({count})",
  "discover.filters.hide": "Filtreleri gizle",
  "discover.filters.moreOne": "Daha fazla (1)",
  "discover.filters.minRating": "En düşük puan",
  "discover.filters.anyRating": "Tüm puanlar",
  "discover.filters.ratingChip": "{rating}+ puan",
  "discover.filters.clear": "Filtreleri temizle",
  "discover.error.title": "İşletmelere şu anda ulaşılamıyor",
  "discover.error.body": "İşletmeler şu anda yüklenemedi. Lütfen tekrar deneyin ya da güncel fırsatlara göz atın.",
  "discover.error.retry": "Tekrar dene",
  "discover.error.offers": "Fırsatları keşfet",
  "discover.map.count": {
    one: "Haritada 1 işletme",
    other: "Haritada {count} işletme",
  },
  "discover.map.hint": "Bir işletmeyi öne çıkarmak için haritadaki işarete ya da listedeki kayda dokunun.",
  "discover.map.unavailable":
    "Harita şu anda kullanılamıyor. Tüm işletmeleri listeden görmeye devam edebilirsiniz.",
  "discover.map.loading": "Harita yükleniyor…",
  "discover.map.aria": "Listedeki işletmelerin haritası. Liste aynı işletmeleri gösterir.",
  "discover.map.noPins": "Bu işletmelerin henüz harita konumu yok. Hepsine listeden göz atabilirsiniz.",
  "discover.map.noLocation": {
    one: "1 işletmenin henüz harita konumu yok. Listede yer alıyor.",
    other: "{count} işletmenin henüz harita konumu yok. Listede yer alıyorlar.",
  },
  "discover.map.popupClose": "Kapat",
  "discover.map.zoomIn": "Yakınlaştır",
  "discover.map.zoomOut": "Uzaklaştır",
  "discover.map.ctrlScroll": "Haritayı yakınlaştırmak için ctrl tuşuna basılı tutup kaydırın",
  "discover.map.cmdScroll": "Haritayı yakınlaştırmak için ⌘ tuşuna basılı tutup kaydırın",
  "discover.map.twoFingers": "Haritayı hareket ettirmek için iki parmağınızı kullanın",
  "discover.map.attribution": "Harita kaynakları",
  "discover.map.logo": "Mapbox ana sayfası",
  "discover.map.legendAria": "Harita kategori renkleri",
  "discover.map.legendTitle": "Kategoriler",
  "discover.map.markerTitle": "{name} · {category}",
  "discover.listing.aria": "{name} - işletme kaydı",
  "discover.listing.ariaSelected": "{name} - işletme kaydı, haritada seçili",
  "discover.listing.selected": "Seçili",
  "discover.listing.from": "Başlangıç fiyatı",
  "discover.card.startingFrom": "Başlangıç fiyatı",
  "discover.card.nextAppointment": "En yakın müsait randevu",
  "discover.empty.category.title": "{category} alanında henüz işletme yok",
  "discover.empty.category.body": "{category} alanında bir işletmeniz varsa ekleyin ve Turkan Abla’da bu alandaki ilk işletme siz olun.",
  "discover.empty.onboarding.title": "Bölgenize yeni salonlar katılıyor",
  "discover.empty.onboarding.body": "İhtiyacınızı yazın, bölgenizdeki uzmanlar size fiyat göndersin. Ya da kısa süre sonra yeniden bakın.",
  "discover.empty.onboarding.bodyNoJobs": "Bugünün fırsatlarına göz atın ya da kısa süre sonra yeniden bakın.",
  "discover.empty.all.title": "Bu filtrelere uyan işletme yok",
  "discover.empty.all.body":
    "Bir güzellik işletmeniz varsa ekleyin ve bu bölgedeki ilk işletme siz olun.",
  "discover.listBusiness": "İşletmenizi ekleyin",
};

export const homeMessages: Messages<typeof en> = { en, tr };

/** The bound `t` for this namespace, for helpers that take it as an argument. */
export type HomeT = TFunction<typeof homeMessages.en>;

type HomeKey = keyof typeof en;

/**
 * The dictionary key for a stored service category, or null when the value is
 * not one of `serviceCategories` - the caller then renders the raw string
 * rather than a missing key. NEVER change the stored value itself: it is the
 * URL parameter, the filter comparison and the column in the database.
 */
export function categoryLabelKey(category: string): HomeKey | null {
  const key = `category.${category}`;
  if (key in en) return key as HomeKey;
  // Same category in another case ("BEAUTY", "nails"): still translated.
  const lower = key.toLowerCase();
  const match = Object.keys(en).find((candidate) => candidate.startsWith("category.") && candidate.toLowerCase() === lower);
  return match ? (match as HomeKey) : null;
}

/**
 * The four English strings availabilityLabel() renders server-side. TODO: the
 * route should return a code ("sameDay") and let the client pick the wording.
 */
export const availabilityLabelKeys: Record<string, HomeKey> = {
  "Same-day appointments": "availability.sameDay",
  "Weekend appointments": "availability.weekends",
  "Evening appointments": "availability.evenings",
  "View available times": "availability.viewTimes",
};

/** Delivery mode value -> label key. Unknown modes render as themselves. */
export const deliveryModeKeys: Record<string, HomeKey> = {
  physical: "delivery.physical",
  mobile: "delivery.mobile",
  online: "delivery.online",
};

/**
 * The match reasons that are fixed sentences (older API answers that only
 * carry the English text). New answers carry `matchReasonCodes`, rendered by
 * matchReasonText below.
 */
export const matchReasonKeys: Record<string, HomeKey> = {
  "Same-day availability": "match.sameDay",
  "Matches your postcode": "match.postcode",
  "Within your typical budget": "match.budget",
  "Offers mobile appointments": "match.mobile",
  "Offers online appointments": "match.online",
  "Offers appointments at their location": "match.atVenue",
  "Evening appointments": "availability.evenings",
  "Weekend appointments": "availability.weekends",
};

/** A reason code from rankBusinesses (src/lib/recommendations.ts). */
export type MatchReasonInput = { code: string; value?: string };

/**
 * One match reason in the reader's language (r54 E14). Category, language and
 * access values are stored in English; the caller passes the label helpers it
 * already has. Distance uses the locale's decimal mark.
 */
export function matchReasonText(
  reason: MatchReasonInput,
  t: HomeT,
  helpers: { locale: string; category?: (value: string) => string; language?: (value: string) => string; access?: (value: string) => string; city?: (value: string) => string },
): string {
  const value = String(reason.value ?? "");
  switch (reason.code) {
    case "offers": return t("match.offers", { service: helpers.category ? helpers.category(value) : value });
    case "distance": {
      const km = Number(value);
      const shown = Number.isFinite(km) ? new Intl.NumberFormat(helpers.locale === "tr" ? "tr-TR" : "en-GB", { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(km) : value;
      return t("match.distance", { km: shown });
    }
    case "postcode": return t("match.postcode");
    case "city": return t("match.city", { city: helpers.city ? helpers.city(value) : value });
    case "mobile": return t("match.mobile");
    case "online": return t("match.online");
    case "atVenue": return t("match.atVenue");
    case "sameDay": return t("match.sameDay");
    case "evenings": return t("availability.evenings");
    case "weekends": return t("availability.weekends");
    case "budget": return t("match.budget");
    case "speaks": return t("match.speaks", { language: helpers.language ? helpers.language(value) : value });
    case "access": return helpers.access ? helpers.access(value) : value;
    default: return value;
  }
}
