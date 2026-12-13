/**
 * Marketing copy for the "Post a job / get quotes" feature, both sides:
 *
 *   customer.* - /post-a-job (src/app/post-a-job/page.tsx)
 *   biz.*      - /business/features/customer-jobs
 *   link.*     - the small links into those pages from /how-it-works,
 *                /business, /business/features and the HTML sitemap
 *
 * Own file so this feature's copy can be reviewed (and reverted) as one unit.
 * Every number is a PLACEHOLDER filled from src/lib/marketing/jobPagesCopy.ts
 * (which reads src/lib/plans.ts) - never type a rate or price in here.
 * There is no commission to quote (5 Dec 2026).
 *
 * Honesty rules for this feature: never promise how fast quotes arrive or how
 * many a customer will get. Plan names stay in English in both languages.
 * Turkish: "teklif" for a quote/bid, "talep" for the job a customer posts,
 * "uzman" for a professional on customer-facing copy (see ../t.ts).
 */

import type { Messages, TrOf } from "../t.ts";

const en = {
  // ---- /post-a-job (customers)
  "customer.metaTitle": "Post a beauty job and get quotes from local professionals | Turkan Abla",
  "customer.metaDescription": "Tell local salons, barbers and nail, lash and makeup professionals what you want. They can send you quotes; you compare prices and reviews, then book. Free to post.",
  "customer.eyebrow": "Post a job",
  "customer.headline": "Post once. Let local professionals quote. No ringing around.",
  "customer.sub": "Say what you want, when and where. Local beauty professionals can send you their price, and you book the one you like.",
  "customer.cta": "Post your job",
  "customer.myJobs": "See my jobs",
  "customer.freeNote": "Free to post. No phone calls.",

  "customer.steps.title": "How it works",
  "customer.step1.title": "Post your job in a minute",
  "customer.step1.body": "Pick the service, add a short description, your date (or “flexible”), your area and whether you want it at a salon or at home. Add a budget and up to {photos} inspiration photos if you like.",
  "customer.step2.title": "Local beauty professionals can send you quotes",
  "customer.step2.body": "Businesses that offer the service in your area can reply with a price, a proposed date and time, and a short message.",
  "customer.step3.title": "Pick the one you like and book",
  "customer.step3.body": "Compare prices and reviews, then tap Accept. Your quote becomes a normal booking straight away.",

  "customer.benefits.title": "Why post a job",
  "customer.benefit.free.title": "Free to post",
  "customer.benefit.free.body": "Posting a job costs nothing. You only pay for the booking you choose.",
  "customer.benefit.calls.title": "No phone calls",
  "customer.benefit.calls.body": "No ringing around salons or waiting on hold. Any quotes you get come to you in your account.",
  "customer.benefit.compare.title": "Compare prices and reviews",
  "customer.benefit.compare.body": "See each price, proposed time and message side by side, and check the business’s reviews before you decide.",
  "customer.benefit.private.title": "Your details stay private",
  "customer.benefit.private.body": "Businesses don’t see who you are until you accept a quote.",
  "customer.benefit.secure.title": "Book and pay a deposit securely",
  "customer.benefit.secure.body": "When you accept, your quote becomes a booking. Where the business takes online payments, you pay the deposit securely online.",
  "customer.benefit.home.title": "At a salon or at home",
  "customer.benefit.home.body": "Say where you want it done. Mobile professionals can quote for home visits.",

  "customer.examples.title": "What people post",
  "customer.examples.sub": "Any beauty service you can book on Turkan Abla. A few ideas:",
  "customer.example.bridal.title": "Bridal hair and makeup",
  "customer.example.bridal.body": "“Hair and makeup for me and two bridesmaids on the morning of the wedding.”",
  "customer.example.lashes.title": "Lash extensions",
  "customer.example.lashes.body": "“A natural classic set, any weekday evening.”",
  "customer.example.balayage.title": "Balayage",
  "customer.example.balayage.body": "“Soft caramel balayage on long dark hair. Photos attached.”",
  "customer.example.nails.title": "Nails for a party",
  "customer.example.nails.body": "“Gel nails for a birthday party on Saturday.”",
  "customer.example.home.title": "Home visits",
  "customer.example.home.body": "“Blow-dry and makeup at home before an evening event.”",

  "customer.faq1.q": "Is it free?",
  "customer.faq1.a": "Yes. Posting a job is free. You only pay for the booking if you accept a quote.",
  "customer.faq2.q": "How many quotes will I get?",
  "customer.faq2.a": "Quotes come from local businesses on Turkan Abla’s {smallPlan} and {bigPlan} plans that offer the service in your area. It depends on how many choose to reply, so we can’t promise a number. You can see every quote in My jobs.",
  "customer.faq3.q": "How fast will quotes come in?",
  "customer.faq3.a": "Businesses can see your job once it’s posted and reply when they’re ready, so there’s no set time. Your job stays open for up to {openDays} days, or until your date passes.",
  "customer.faq4.q": "Is my phone number shared?",
  "customer.faq4.a": "No. Businesses don’t see who you are until you accept a quote. After that, the business gets your booking details like any other booking.",
  "customer.faq5.q": "What if I don’t like any of the quotes?",
  "customer.faq5.a": "You don’t have to accept any of them. Nothing is booked and you pay nothing. The job closes after {openDays} days or when your date passes.",

  "customer.faq6.q": "Where can I post a job?",
  "customer.faq6.a": "Wherever you are. Post a job in your own city and Turkish-speaking professionals near you can send you a price.",

  "customer.final.title": "Tell local professionals what you want",
  "customer.final.sub": "Post your job for free and compare the quotes you get.",

  // ---- /business/features/customer-jobs (businesses)
  "biz.metaTitle": "Customer Job Requests: Quote and Get Booked | Turkan Abla for Business",
  "biz.metaDescription": "Customers post the beauty service they want. Send a quote and, when they accept, it lands in your calendar as a booking. Included in the {smallPlan} and {bigPlan} plans, with no lead fees.",
  "biz.navLabel": "Customer Job Requests",
  "biz.cardBody": "Customers post what they want. You quote, and an accepted quote lands in your calendar as a booking.",
  "biz.eyebrow": "Customer job requests",
  "biz.headline": "Customers post what they want. You quote and get booked.",
  "biz.sub": "See requests from local customers, send your price in seconds, and when they accept it becomes a booking in your calendar.",
  "biz.ctaSignUp": "List your business",
  "biz.ctaPricing": "See plans and pricing",
  "biz.ctaDashboard": "Open Customer Jobs",

  "biz.steps.title": "How it works for your business",
  "biz.step1.title": "See jobs that match your services and area",
  "biz.step1.body": "Customers post the service they want, a short description, a date or “flexible”, their area, salon or home, and sometimes a budget and inspiration photos.",
  "biz.step2.title": "Send a quote in seconds",
  "biz.step2.body": "Add your price, a proposed date and time, and a short message. That’s it.",
  "biz.step3.title": "The customer accepts and it lands in your calendar",
  "biz.step3.body": "An accepted quote becomes a normal booking, with a deposit taken online if you accept online payments.",
  "biz.badge": "Included in {smallPlan} and {bigPlan}",

  "biz.benefits.title": "Why businesses use it",
  "biz.benefit.customers.title": "New customers without ad spend",
  "biz.benefit.customers.body": "Customers come to you with exactly what they want. No ads to run.",
  "biz.benefit.fees.title": "No lead fees",
  "biz.benefit.fees.body": "Quoting is included in the {smallPlan} and {bigPlan} plans. You never pay to see a job or send a quote.",
  "biz.benefit.price.title": "You set your own price",
  "biz.benefit.price.body": "Quote what the job is worth to you. A budget, if the customer adds one, is only a guide.",
  "biz.benefit.deposits.title": "Deposits help reduce no-shows",
  "biz.benefit.deposits.body": "Where you take online payments, the customer pays a deposit when they accept your quote.",

  "biz.plans.title": "A key feature of {smallPlan} and {bigPlan}",
  "biz.plans.sub": "Customer job requests are included in both paid plans. Businesses on {freePlan} need to upgrade to see them.",
  "biz.plan.included": "Included",
  "biz.plan.free.limit": "Upgrade to see jobs",
  "biz.plan.free.body": "Customer job requests aren’t part of {freePlan}. Upgrade to see them and start quoting.",
  "biz.plan.small.limit": "Up to {smallBids} quotes a month",
  "biz.plan.small.body": "{smallMonthly} a month or {smallAnnual} a year.",
  "biz.plan.big.limit": "Unlimited quotes",
  "biz.plan.big.body": "{bigMonthly} a month or {bigAnnual} a year.",
  "biz.plan.commission": "Accepted job bookings carry no commission, like every booking on Turkan Abla. No fee per quote or per lead either.",

  "biz.faq1.q": "Does it cost extra?",
  "biz.faq1.a": "No. Quoting is included in {smallPlan} and {bigPlan}. There’s no lead fee, no charge per quote and no commission on an accepted job booking.",
  "biz.faq2.q": "Which plans include customer job requests?",
  "biz.faq2.a": "{smallPlan} (up to {smallBids} quotes a month) and {bigPlan} (unlimited quotes). Businesses on {freePlan} don’t see job requests until they upgrade.",
  "biz.faq3.q": "Who sees the customer’s details?",
  "biz.faq3.a": "Customers stay anonymous until they accept a quote. Once they accept yours, you get their booking like any other booking.",
  "biz.faq4.q": "How long is a job open?",
  "biz.faq4.a": "A job closes after {openDays} days, or once the customer’s wanted date has passed.",
  "biz.faq5.q": "What happens when a customer accepts my quote?",
  "biz.faq5.a": "It turns straight into a normal booking in your calendar. If you take online payments, the customer pays a deposit online.",

  "biz.final.title": "Start quoting on jobs near you",
  "biz.final.sub": "Create your business account, then choose {smallPlan} or {bigPlan} to see job requests and start quoting.",

  // ---- links from other pages
  "link.howItWorks.prefix": "Prefer to let professionals come to you?",
  "link.howItWorks.link": "Post a job and get quotes",
  "link.business.label": "Customer job requests",
  "link.sitemap.customer": "Post a job",
  "link.sitemap.business": "Customer job requests",
};

const tr: TrOf<typeof en> = {
  // ---- /post-a-job (müşteriler)
  "customer.metaTitle": "Güzellik Talebi Oluşturun, Yakındaki Uzmanlardan Teklif Alın | Turkan Abla",
  "customer.metaDescription": "Salonlara, berberlere, tırnak, kirpik ve makyaj uzmanlarına ne istediğinizi söyleyin. Size teklif göndersinler; fiyatları ve değerlendirmeleri karşılaştırıp randevunuzu alın. Talep oluşturmak ücretsizdir.",
  "customer.eyebrow": "Talep oluşturun",
  "customer.headline": "Bir kez yazın, yakınınızdaki uzmanlar teklif versin. Tek tek aramaya son.",
  "customer.sub": "Ne istediğinizi, ne zaman ve nerede istediğinizi yazın. Yakınınızdaki güzellik uzmanları size fiyatlarını gönderebilir; beğendiğinizden randevu alın.",
  "customer.cta": "Talep oluştur",
  "customer.myJobs": "Taleplerimi gör",
  "customer.freeNote": "Talep oluşturmak ücretsiz. Tek tek telefon açmanıza gerek yok.",

  "customer.steps.title": "Nasıl çalışır?",
  "customer.step1.title": "Talebinizi bir dakikada oluşturun",
  "customer.step1.body": "Hizmeti seçin, kısa bir açıklama ekleyin, tarihinizi (ya da “esnek”) ve bölgenizi yazın, salonda mı evde mi istediğinizi belirtin. Dilerseniz bütçe ve en fazla {photos} örnek fotoğraf ekleyin.",
  "customer.step2.title": "Yakınınızdaki uzmanlar size teklif gönderebilir",
  "customer.step2.body": "Bölgenizde bu hizmeti veren işletmeler fiyat, önerdikleri tarih ve saat ile kısa bir mesajla yanıt verebilir.",
  "customer.step3.title": "Beğendiğinizi seçin, randevunuzu alın",
  "customer.step3.body": "Fiyatları ve değerlendirmeleri karşılaştırın, ardından Kabul et’e dokunun. Teklif hemen normal bir randevuya dönüşür.",

  "customer.benefits.title": "Neden talep oluşturmalısınız?",
  "customer.benefit.free.title": "Ücretsiz",
  "customer.benefit.free.body": "Talep oluşturmak ücretsizdir. Yalnızca seçtiğiniz randevu için ödeme yaparsınız.",
  "customer.benefit.calls.title": "Telefonla uğraşmak yok",
  "customer.benefit.calls.body": "Salonları tek tek aramanıza ya da hatta beklemenize gerek yok. Gelen teklifler hesabınızda görünür.",
  "customer.benefit.compare.title": "Fiyatları ve değerlendirmeleri karşılaştırın",
  "customer.benefit.compare.body": "Her teklifin fiyatını, önerilen saatini ve mesajını yan yana görün; karar vermeden önce işletmenin değerlendirmelerine bakın.",
  "customer.benefit.private.title": "Bilgileriniz gizli kalır",
  "customer.benefit.private.body": "Bir teklifi kabul edene kadar işletmeler kim olduğunuzu görmez.",
  "customer.benefit.secure.title": "Güvenle randevu alın, kaporanızı ödeyin",
  "customer.benefit.secure.body": "Kabul ettiğinizde teklif randevuya dönüşür. İşletme çevrimiçi ödeme alıyorsa kaporayı güvenle çevrimiçi ödersiniz.",
  "customer.benefit.home.title": "Salonda ya da evde",
  "customer.benefit.home.body": "Hizmeti nerede istediğinizi belirtin. Eve gelen uzmanlar ev ziyaretleri için teklif verebilir.",

  "customer.examples.title": "Neler için talep oluşturuluyor?",
  "customer.examples.sub": "Turkan Abla’da randevu alabileceğiniz her güzellik hizmeti için. Birkaç örnek:",
  "customer.example.bridal.title": "Gelin saçı ve makyajı",
  "customer.example.bridal.body": "“Düğün sabahı benim ve iki nedimemin saçı ve makyajı.”",
  "customer.example.lashes.title": "İpek kirpik",
  "customer.example.lashes.body": "“Doğal görünümlü klasik set, hafta içi herhangi bir akşam.”",
  "customer.example.balayage.title": "Balyaj",
  "customer.example.balayage.body": "“Uzun koyu saça yumuşak karamel balyaj. Fotoğraflar ekte.”",
  "customer.example.nails.title": "Parti için tırnak",
  "customer.example.nails.body": "“Cumartesi günkü doğum günü partisi için kalıcı oje.”",
  "customer.example.home.title": "Ev ziyaretleri",
  "customer.example.home.body": "“Akşamki davetten önce evde fön ve makyaj.”",

  "customer.faq1.q": "Ücretsiz mi?",
  "customer.faq1.a": "Evet. Talep oluşturmak ücretsizdir. Yalnızca bir teklifi kabul ederseniz randevunun ücretini ödersiniz.",
  "customer.faq2.q": "Kaç teklif alırım?",
  "customer.faq2.a": "Teklifler, bölgenizde bu hizmeti veren ve Turkan Abla’nın {smallPlan} ya da {bigPlan} planını kullanan işletmelerden gelir. Sayı, yanıt vermeyi seçen işletmelere bağlıdır; bu yüzden bir sayı sözü veremeyiz. Tüm teklifleri Taleplerim bölümünde görebilirsiniz.",
  "customer.faq3.q": "Teklifler ne kadar sürede gelir?",
  "customer.faq3.a": "İşletmeler talebinizi yayınlandığı andan itibaren görebilir ve hazır olduklarında yanıt verir; bu yüzden belirli bir süre yoktur. Talebiniz en fazla {openDays} gün ya da istediğiniz tarih geçene kadar açık kalır.",
  "customer.faq4.q": "Telefon numaram paylaşılır mı?",
  "customer.faq4.a": "Hayır. Bir teklifi kabul edene kadar işletmeler kim olduğunuzu görmez. Kabul ettikten sonra işletme, diğer randevularda olduğu gibi randevu bilgilerinizi alır.",
  "customer.faq5.q": "Tekliflerin hiçbirini beğenmezsem ne olur?",
  "customer.faq5.a": "Hiçbirini kabul etmek zorunda değilsiniz. Randevu oluşturulmaz, hiçbir ödeme yapmazsınız. Talep {openDays} gün sonra ya da tarihiniz geçtiğinde kapanır.",

  "customer.faq6.q": "Talebimi nerede oluşturabilirim?",
  "customer.faq6.a": "Nerede olursanız olun. Kendi şehrinizde talep oluşturun; yakınınızdaki Türkçe konuşan uzmanlar size fiyat gönderebilir.",

  "customer.final.title": "Ne istediğinizi yakınınızdaki uzmanlara söyleyin",
  "customer.final.sub": "Ücretsiz talep oluşturun ve gelen teklifleri karşılaştırın.",

  // ---- /business/features/customer-jobs (işletmeler)
  "biz.metaTitle": "Müşteri Talepleri: Teklif Verin, Yeni Randevular Kazanın | İşletmeler için Turkan Abla",
  "biz.metaDescription": "Müşteriler istedikleri güzellik hizmeti için talep oluşturur. Siz teklif gönderirsiniz; kabul ettiklerinde takviminize randevu olarak düşer. {smallPlan} ve {bigPlan} planlarına dahildir, müşteri başına ücret yoktur.",
  "biz.navLabel": "Müşteri Talepleri",
  "biz.cardBody": "Müşteriler ne istediklerini yazar. Siz teklif verirsiniz; kabul edilen teklif takviminize randevu olarak düşer.",
  "biz.eyebrow": "Müşteri talepleri",
  "biz.headline": "Müşteriler ne istediklerini yazar. Siz teklif verirsiniz, randevu takviminize gelir.",
  "biz.sub": "Yakınınızdaki müşterilerin taleplerini görün, fiyatınızı saniyeler içinde gönderin; kabul edildiğinde takviminizde randevu olarak yerini alsın.",
  "biz.ctaSignUp": "İşletmenizi ekleyin",
  "biz.ctaPricing": "Planları ve fiyatları gör",
  "biz.ctaDashboard": "Müşteri Talepleri’ni aç",

  "biz.steps.title": "İşletmeniz için nasıl çalışır?",
  "biz.step1.title": "Hizmetlerinize ve bölgenize uyan talepleri görün",
  "biz.step1.body": "Müşteriler istedikleri hizmeti, kısa bir açıklamayı, tarihi ya da “esnek” seçeneğini, bölgelerini, salonda mı evde mi istediklerini, bazen de bütçe ve örnek fotoğraflar paylaşır.",
  "biz.step2.title": "Saniyeler içinde teklif gönderin",
  "biz.step2.body": "Fiyatınızı, önerdiğiniz tarih ve saati ve kısa bir mesaj ekleyin. Hepsi bu kadar.",
  "biz.step3.title": "Müşteri kabul eder, randevu takviminize düşer",
  "biz.step3.body": "Kabul edilen teklif normal bir randevuya dönüşür; çevrimiçi ödeme alıyorsanız kapora çevrimiçi tahsil edilir.",
  "biz.badge": "{smallPlan} ve {bigPlan} planlarına dahil",

  "biz.benefits.title": "İşletmeler neden kullanıyor?",
  "biz.benefit.customers.title": "Reklam harcaması olmadan yeni müşteriler",
  "biz.benefit.customers.body": "Müşteriler tam olarak ne istediklerini bilerek size gelir. Reklam vermenize gerek yok.",
  "biz.benefit.fees.title": "Müşteri başına ücret yok",
  "biz.benefit.fees.body": "Teklif vermek {smallPlan} ve {bigPlan} planlarına dahildir. Bir talebi görmek ya da teklif göndermek için asla ödeme yapmazsınız.",
  "biz.benefit.price.title": "Fiyatı siz belirlersiniz",
  "biz.benefit.price.body": "İşin sizin için değeri neyse onu teklif edin. Müşteri bütçe eklediyse bu yalnızca bir fikir verir.",
  "biz.benefit.deposits.title": "Kapora, gelmeyen müşteriyi azaltmaya yardımcı olur",
  "biz.benefit.deposits.body": "Çevrimiçi ödeme alıyorsanız müşteri teklifinizi kabul ederken kapora öder.",

  "biz.plans.title": "{smallPlan} ve {bigPlan} planlarının öne çıkan özelliği",
  "biz.plans.sub": "Müşteri talepleri iki ücretli plana da dahildir. {freePlan} planındaki işletmeler, talepleri görmek için planlarını yükseltmelidir.",
  "biz.plan.included": "Dahil",
  "biz.plan.free.limit": "Talepleri görmek için planınızı yükseltin",
  "biz.plan.free.body": "Müşteri talepleri {freePlan} planına dahil değildir. Talepleri görmek ve teklif vermek için planınızı yükseltin.",
  "biz.plan.small.limit": "Ayda en fazla {smallBids} teklif",
  "biz.plan.small.body": "Aylık {smallMonthly} ya da yıllık {smallAnnual}.",
  "biz.plan.big.limit": "Sınırsız teklif",
  "biz.plan.big.body": "Aylık {bigMonthly} ya da yıllık {bigAnnual}.",
  "biz.plan.commission": "Talepten gelen randevulardan, Turkan Abla’daki her randevu gibi komisyon alınmaz. Teklif ya da müşteri başına da ücret yoktur.",

  "biz.faq1.q": "Ek ücreti var mı?",
  "biz.faq1.a": "Hayır. Teklif vermek {smallPlan} ve {bigPlan} planlarına dahildir. Müşteri başına ücret, teklif başına ücret ve kabul edilen talep randevusundan komisyon yoktur.",
  "biz.faq2.q": "Müşteri talepleri hangi planlara dahil?",
  "biz.faq2.a": "{smallPlan} (ayda en fazla {smallBids} teklif) ve {bigPlan} (sınırsız teklif). {freePlan} planındaki işletmeler, planlarını yükseltene kadar talepleri görmez.",
  "biz.faq3.q": "Müşterinin bilgilerini kim görür?",
  "biz.faq3.a": "Müşteriler bir teklifi kabul edene kadar anonim kalır. Sizin teklifinizi kabul ettiklerinde randevuyu diğer randevularınız gibi alırsınız.",
  "biz.faq4.q": "Bir talep ne kadar süre açık kalır?",
  "biz.faq4.a": "Talep {openDays} gün sonra ya da müşterinin istediği tarih geçtiğinde kapanır.",
  "biz.faq5.q": "Müşteri teklifimi kabul edince ne olur?",
  "biz.faq5.a": "Teklif hemen takviminizde normal bir randevuya dönüşür. Çevrimiçi ödeme alıyorsanız müşteri kaporayı çevrimiçi öder.",

  "biz.final.title": "Yakınınızdaki taleplere teklif vermeye başlayın",
  "biz.final.sub": "İşletme hesabınızı oluşturun, ardından talepleri görmek ve teklif vermek için {smallPlan} ya da {bigPlan} planını seçin.",

  // ---- diğer sayfalardan bağlantılar
  "link.howItWorks.prefix": "Uzmanların size gelmesini mi tercih edersiniz?",
  "link.howItWorks.link": "Talep oluşturun, teklif alın",
  "link.business.label": "Müşteri talepleri",
  "link.sitemap.customer": "Talep oluştur",
  "link.sitemap.business": "Müşteri talepleri",
};

export const jobPagesMessages: Messages<typeof en> = { en, tr };
export type JobPagesKey = keyof typeof en;
