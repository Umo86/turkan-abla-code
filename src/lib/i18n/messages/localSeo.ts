/**
 * Namespace: `localSeo.*` - the programmatic landing pages at
 * /services/[category]/[city](/[area]) and the "Popular searches" block on
 * /services.
 *
 * Every message takes the SAME variable set in both languages (the
 * placeholder test compares them key by key), so the page passes already
 * locale-shaped values rather than letting a template guess:
 *
 *   plural      lower-case noun phrase    hair stylists   / kuaförler
 *   pluralCap   the same, capitalised     Hair stylists   / Kuaförler
 *   place       bare place name           Enfield         / Enfield, Londra -> "Londra"
 *   inPlace     "in X" as ONE token       in Enfield      / Enfield’de
 *   inPlaceFull "in X, City" as ONE token in Enfield, London / Enfield’de
 *
 * `inPlace` exists because of style rule 2 in t.ts: a Turkish case suffix can
 * never be glued to a placeholder. The locative form is built from a
 * hand-written table in src/lib/seo/localSeo.ts and arrives whole.
 *
 * The UK variants ("uk") say "Turkish-speaking"; the Turkey variants ("local")
 * do not, because in Istanbul that is not a differentiator.
 */

import type { Messages, TFunction, TrOf } from "../t.ts";

const en = {
  "localSeo.title.uk": "Turkish-speaking {plural} {inPlaceFull} | Turkan Abla",
  "localSeo.title.local": "Book {plural} {inPlaceFull} Online | Turkan Abla",
  "localSeo.h1.uk": "Turkish-speaking {plural} {inPlace}",
  "localSeo.h1.local": "Find {plural} {inPlace}",
  "localSeo.desc.uk": {
    one: "Find and book Turkish-speaking {plural} {inPlaceFull}. See {count} listed business with reviews, prices and online booking in English or Turkish.",
    other: "Find and book Turkish-speaking {plural} {inPlaceFull}. Compare {count} listed businesses with reviews, prices and online booking in English or Turkish.",
  },
  "localSeo.desc.local": {
    one: "Find and book {plural} {inPlaceFull}. See {count} listed business with reviews, prices and online booking in English or Turkish.",
    other: "Find and book {plural} {inPlaceFull}. Compare {count} listed businesses with reviews, prices and online booking in English or Turkish.",
  },
  "localSeo.desc.empty": "No {plural} are listed {inPlaceFull} yet. Browse nearby areas, or list your business free on Turkan Abla.",
  "localSeo.eyebrow.uk": "Turkish- and English-speaking professionals",
  "localSeo.eyebrow.local": "Book online in English or Turkish",

  "localSeo.intro.some.uk": {
    one: "Looking for Turkish-speaking {plural} {inPlaceFull}? Check the listed business on Turkan Abla, see prices and reviews, and book online in English or Turkish.",
    other: "Looking for Turkish-speaking {plural} {inPlaceFull}? Compare {count} listed businesses on Turkan Abla, check prices and reviews, and book online in English or Turkish.",
  },
  "localSeo.intro.some.local": {
    one: "Looking for {plural} {inPlaceFull}? Check the listed business on Turkan Abla, see prices and reviews, and book online in English or Turkish.",
    other: "Looking for {plural} {inPlaceFull}? Compare {count} listed businesses on Turkan Abla, check prices and reviews, and book online in English or Turkish.",
  },
  "localSeo.intro.empty": "We do not have any {plural} listed {inPlaceFull} yet. Browse nearby areas and related services below, or list your business free and be the first.",

  "localSeo.crumb.services": "Services",
  "localSeo.crumb.city": "{pluralCap} in {place}",
  "localSeo.listed.title": "Businesses on Turkan Abla",
  "localSeo.card.view": "View profile",
  "localSeo.card.reviews": { one: "{count} review", other: "{count} reviews" },
  "localSeo.card.quiet": "Quiet-time deals up to {percent}% off",
  "localSeo.deals.title": "Quiet-time deals {inPlace}",
  "localSeo.deals.body": {
    one: "{count} of these businesses offers quiet-time discounts of up to {percent}% off on slower days and hours.",
    other: "{count} of these businesses offer quiet-time discounts of up to {percent}% off on slower days and hours.",
  },
  "localSeo.deals.cta": "See all offers",
  "localSeo.more.categories": "More services {inPlace}",
  "localSeo.more.areas": "{pluralCap} in other areas",
  "localSeo.more.cities": "{pluralCap} in other cities",
  "localSeo.cta.browse": "Browse nearby businesses",
  "localSeo.cta.list": "List your business free",
  "localSeo.empty.title": "No listings here yet",
  "localSeo.empty.body": "Run a business like this? List it free so customers searching {inPlace} can find and book you.",

  "localSeo.faq.q1": "Can I book {plural} {inPlace} on Turkan Abla?",
  "localSeo.faq.a1.some": {
    one: "Yes. {count} business is listed {inPlace} on Turkan Abla. The site works in English and Turkish, and you can book online either way.",
    other: "Yes. {count} businesses are listed {inPlace} on Turkan Abla. The site works in English and Turkish, and you can book online either way.",
  },
  "localSeo.faq.a1.empty": "Not yet. No {plural} are listed {inPlace} at the moment, so try a nearby area or browse every business on Turkan Abla.",
  "localSeo.faq.q2": "How do I book {plural} {inPlace}?",
  "localSeo.faq.a2": "Open a business profile, choose a service and pick a time that suits you. You can pay online or in person, and there is no booking fee.",
  "localSeo.faq.q3": "Can I get a discount on {plural} {inPlace}?",
  "localSeo.faq.a3.some": {
    one: "Yes. {count} of the listed businesses offers quiet-time discounts of up to {percent}% off on slower days and hours.",
    other: "Yes. {count} of the listed businesses offer quiet-time discounts of up to {percent}% off on slower days and hours.",
  },
  "localSeo.faq.a3.none": "Some businesses offer quiet-time discounts on slower days and hours. Check the offers page for current offers.",
  "localSeo.faq.q4": "How can I list my business here?",
  "localSeo.faq.a4": "Create a free business account, add your services and opening hours, and publish your profile. Customers can then find and book you online.",

  "localSeo.popular.title": "Popular searches",
  "localSeo.popular.sub": "Find Turkish- and English-speaking professionals by service and place.",
  "localSeo.crumb.aria": "Breadcrumb",
} as const;

const tr: TrOf<typeof en> = {
  "localSeo.title.uk": "{inPlaceFull} Türkçe konuşan {plural} | Turkan Abla",
  "localSeo.title.local": "{inPlaceFull} {plural} – Çevrimiçi Randevu | Turkan Abla",
  "localSeo.h1.uk": "{inPlace} Türkçe konuşan {plural}",
  "localSeo.h1.local": "{inPlace} {plural}",
  "localSeo.desc.uk": {
    one: "{inPlaceFull} Türkçe konuşan {plural} bulun ve randevu alın. Değerlendirmeler, fiyatlar ve Türkçe veya İngilizce çevrimiçi randevuyla {count} işletmeye göz atın.",
    other: "{inPlaceFull} Türkçe konuşan {plural} bulun ve randevu alın. Değerlendirmeler, fiyatlar ve Türkçe veya İngilizce çevrimiçi randevuyla {count} işletmeyi karşılaştırın.",
  },
  "localSeo.desc.local": {
    one: "{inPlaceFull} {plural} bulun ve randevu alın. Değerlendirmeler, fiyatlar ve Türkçe veya İngilizce çevrimiçi randevuyla {count} işletmeye göz atın.",
    other: "{inPlaceFull} {plural} bulun ve randevu alın. Değerlendirmeler, fiyatlar ve Türkçe veya İngilizce çevrimiçi randevuyla {count} işletmeyi karşılaştırın.",
  },
  "localSeo.desc.empty": "{inPlaceFull} henüz listelenmiş {plural} yok. Yakın bölgelere göz atın ya da işletmenizi Turkan Abla’da ücretsiz listeleyin.",
  "localSeo.eyebrow.uk": "Türkçe ve İngilizce hizmet veren uzmanlar",
  "localSeo.eyebrow.local": "Türkçe veya İngilizce çevrimiçi randevu",

  "localSeo.intro.some.uk": {
    one: "{inPlaceFull} Türkçe konuşan {plural} mı arıyorsunuz? Turkan Abla’da listelenen işletmeye göz atın, fiyatları ve değerlendirmeleri görün, Türkçe veya İngilizce çevrimiçi randevu alın.",
    other: "{inPlaceFull} Türkçe konuşan {plural} mı arıyorsunuz? Turkan Abla’da listelenen {count} işletmeyi karşılaştırın, fiyatlara ve değerlendirmelere göz atın, Türkçe veya İngilizce çevrimiçi randevu alın.",
  },
  "localSeo.intro.some.local": {
    one: "{inPlaceFull} {plural} mı arıyorsunuz? Turkan Abla’da listelenen işletmeye göz atın, fiyatları ve değerlendirmeleri görün, Türkçe veya İngilizce çevrimiçi randevu alın.",
    other: "{inPlaceFull} {plural} mı arıyorsunuz? Turkan Abla’da listelenen {count} işletmeyi karşılaştırın, fiyatlara ve değerlendirmelere göz atın, Türkçe veya İngilizce çevrimiçi randevu alın.",
  },
  "localSeo.intro.empty": "{inPlaceFull} henüz listelenmiş {plural} bulunmuyor. Aşağıdan yakın bölgelere ve ilgili hizmetlere göz atın ya da işletmenizi ücretsiz ekleyip ilk siz olun.",

  "localSeo.crumb.services": "Hizmetler",
  "localSeo.crumb.city": "{place}: {pluralCap}",
  "localSeo.listed.title": "Turkan Abla’daki işletmeler",
  "localSeo.card.view": "Profili gör",
  "localSeo.card.reviews": { one: "{count} değerlendirme", other: "{count} değerlendirme" },
  "localSeo.card.quiet": "Sakin saat: en fazla %{percent} indirim",
  "localSeo.deals.title": "{inPlace} sakin saat fırsatları",
  "localSeo.deals.body": {
    one: "Bu işletmelerden {count} tanesi, sakin gün ve saatlerde en fazla %{percent} indirim sunuyor.",
    other: "Bu işletmelerden {count} tanesi, sakin gün ve saatlerde en fazla %{percent} indirim sunuyor.",
  },
  "localSeo.deals.cta": "Tüm fırsatları gör",
  "localSeo.more.categories": "{inPlace} diğer hizmetler",
  "localSeo.more.areas": "{pluralCap}: diğer bölgeler",
  "localSeo.more.cities": "{pluralCap}: diğer şehirler",
  "localSeo.cta.browse": "Yakındaki işletmelere göz at",
  "localSeo.cta.list": "İşletmenizi ücretsiz ekleyin",
  "localSeo.empty.title": "Burada henüz işletme yok",
  "localSeo.empty.body": "Böyle bir işletmeniz mi var? Ücretsiz listeleyin; {inPlace} arama yapan müşteriler sizi bulup randevu alabilsin.",

  "localSeo.faq.q1": "Turkan Abla’da {inPlace} {plural} için randevu alabilir miyim?",
  "localSeo.faq.a1.some": {
    one: "Evet. Turkan Abla’da {inPlace} listelenen {count} işletme var. Site Türkçe ve İngilizce çalışır; her iki dilde de çevrimiçi randevu alabilirsiniz.",
    other: "Evet. Turkan Abla’da {inPlace} listelenen {count} işletme var. Site Türkçe ve İngilizce çalışır; her iki dilde de çevrimiçi randevu alabilirsiniz.",
  },
  "localSeo.faq.a1.empty": "Henüz değil. Şu anda {inPlace} listelenen {plural} bulunmuyor; yakın bir bölgeye bakın ya da Turkan Abla’daki tüm işletmelere göz atın.",
  "localSeo.faq.q2": "{inPlace} {plural} için nasıl randevu alırım?",
  "localSeo.faq.a2": "Bir işletme profilini açın, hizmeti ve size uygun saati seçin. Çevrimiçi veya yerinde ödeyebilirsiniz; randevu ücreti yoktur.",
  "localSeo.faq.q3": "{inPlace} {plural} için indirim bulabilir miyim?",
  "localSeo.faq.a3.some": {
    one: "Evet. Listelenen işletmelerden {count} tanesi, sakin gün ve saatlerde en fazla %{percent} indirim sunuyor.",
    other: "Evet. Listelenen işletmelerden {count} tanesi, sakin gün ve saatlerde en fazla %{percent} indirim sunuyor.",
  },
  "localSeo.faq.a3.none": "Bazı işletmeler daha sakin gün ve saatlerde indirim sunuyor. Güncel fırsatlar için fırsatlar sayfasına bakın.",
  "localSeo.faq.q4": "İşletmemi buraya nasıl ekleyebilirim?",
  "localSeo.faq.a4": "Ücretsiz bir işletme hesabı oluşturun, hizmetlerinizi ve çalışma saatlerinizi ekleyin, profilinizi yayınlayın. Müşteriler sizi bulup çevrimiçi randevu alabilir.",

  "localSeo.popular.title": "Popüler aramalar",
  "localSeo.popular.sub": "Türkçe ve İngilizce hizmet veren uzmanları hizmete ve bölgeye göre bulun.",
  "localSeo.crumb.aria": "Sayfa yolu",
};

export const localSeoMessages: Messages<typeof en> = { en, tr };
export type LocalSeoT = TFunction<typeof en>;
