/**
 * r39 (owner brief, 5 Dec 2026; r44: three ready-made pictures): the avatar picker, the private
 * customer profile salons see ("salon card"), the customer's own notes and
 * preview of it, the business celebrations (end of sign-up, go-live), and the
 * public-profile lines for what a business entered at registration.
 *
 * Turkish: formal "siz"; işletme for business/salon in prose; randevu for a
 * booking. A preference value ("English") is data; only its label changes.
 */

import type { Messages, TrOf } from "../t.ts";

const en = {
  // --- avatar picker (customers, staff) ---------------------------------
  "avatar.legend": "Profile picture",
  "avatar.help": "Upload your own photo, or pick one of these.",
  "avatar.none": "Use my initials instead",
  "avatar.slot.man": "Man",
  "avatar.slot.woman": "Woman",
  "avatar.slot.logo": "Turkan Abla logo",
  "avatar.upload": "Upload a photo",
  "avatar.change": "Change photo",
  "avatar.yourPhoto": "Your photo",
  "avatar.tooLarge": "That photo is too large. Choose one under 5 MB.",
  "avatar.unreadable": "We couldn’t read that image. Try a JPG or PNG photo.",

  // --- the salon card, wherever it is drawn ---------------------------------
  "card.avatarAlt": "Profile picture",
  "card.memberSince": "On Turkan Abla since {date}",
  "card.language": "Preferred language: {language}",
  "card.language.en": "English",
  "card.language.tr": "Turkish",
  "card.record.business": "History with your business",
  "card.record.preview": "History with this business",
  "card.record.visits": "Visits",
  "card.record.noShows": "No-shows",
  "card.record.lateCancellations": "Late cancellations",
  "card.record.lateHelp": "A late cancellation is one the customer made less than 24 hours before the appointment.",
  "card.notes.title": "Notes from the customer",
  "card.notes.none": "No notes shared.",
  "card.loading": "Loading profile…",
  "card.unavailable": "This profile isn’t available.",

  // --- business side (Clients panel) ----------------------------------------
  "card.business.title": "Turkan Abla profile",
  "card.business.private": "Private. Only businesses this customer has booked with can see it.",

  // --- customer side (Profile > Personal details) ----------------------------
  "card.settings.title": "What businesses see",
  "card.settings.intro": "Only businesses you have booked with can see your profile. Each one sees only its own bookings with you. It is never public and never shown in search.",
  "card.notes.label": "Notes for businesses (optional)",
  "card.notes.help": "For example: “I prefer quiet appointments” or “Please call me Ayşe.”",
  "card.notes.healthWarning": "Please don’t write health or medical information here. If a business needs to know, tell them directly at your appointment.",
  "card.notes.counter": "{count} / {max}",
  "card.notes.save": "Save notes",
  "card.notes.saving": "Saving…",
  "card.notes.delete": "Delete notes",
  "card.notes.saved": "Your notes are saved.",
  "card.notes.deleted": "Your notes are deleted.",
  "card.notes.failed": "We couldn’t save your notes. Please try again.",
  "card.preview.open": "Preview what businesses see",
  "card.preview.close": "Close preview",
  "card.preview.title": "What a business sees",
  "card.preview.salon": "Show the history for",
  "card.preview.noBookings": "You have no bookings yet, so no business can see your profile. This is how it will look.",
  "card.preview.hiddenTitle": "Not on your profile",
  "card.preview.hiddenList": "Your phone number, email, date of birth, address and your bookings at other businesses. A business only gets the contact details you give when you book with it.",

  // --- celebrations (business) -----------------------------------------------
  "celebrate.signup.title": "Your business is on Turkan Abla!",
  "celebrate.signup.body": "Finish the checklist below, then go live when you’re ready.",
  "celebrate.live.title": "You’re live!",
  "celebrate.live.body": "Customers can now find you and book.",
  "celebrate.dismiss": "Close",

  // --- public business profile -----------------------------------------------
  "public.pay.title": "How you can pay",
  "public.pay.salon": "Pay in person",
  "public.pay.card": "Card online when you book",
  "public.where.title": "Where",
  "public.where.salon": "At the business",
  "public.where.mobile": "Comes to you",
  "public.where.mobileWithin": "Comes to you within {distance} of {place}",
  "public.where.mobileAreas": "Comes to you in {areas}",
  "public.distance.miles": { one: "1 mile", other: "{count} miles" },
  "public.distance.km": "{count} km",
};

const tr: TrOf<typeof en> = {
  "avatar.legend": "Profil fotoğrafı",
  "avatar.help": "Kendi fotoğrafınızı yükleyin ya da bunlardan birini seçin.",
  "avatar.none": "Bunun yerine baş harflerimi kullan",
  "avatar.slot.man": "Erkek",
  "avatar.slot.woman": "Kadın",
  "avatar.slot.logo": "Turkan Abla logosu",
  "avatar.upload": "Fotoğraf yükle",
  "avatar.change": "Fotoğrafı değiştir",
  "avatar.yourPhoto": "Fotoğrafınız",
  "avatar.tooLarge": "Bu fotoğraf çok büyük. 5 MB’tan küçük bir fotoğraf seçin.",
  "avatar.unreadable": "Bu görseli okuyamadık. JPG ya da PNG bir fotoğraf deneyin.",

  "card.avatarAlt": "Profil fotoğrafı",
  "card.memberSince": "{date} tarihinden beri Turkan Abla’da",
  "card.language": "Tercih ettiği dil: {language}",
  "card.language.en": "İngilizce",
  "card.language.tr": "Türkçe",
  "card.record.business": "İşletmenizdeki geçmişi",
  "card.record.preview": "Bu işletmedeki geçmişiniz",
  "card.record.visits": "Ziyaret",
  "card.record.noShows": "Gelmediği randevu",
  "card.record.lateCancellations": "Son dakika iptali",
  "card.record.lateHelp": "Son dakika iptali, müşterinin randevuya 24 saatten az kala yaptığı iptaldir.",
  "card.notes.title": "Müşterinin notları",
  "card.notes.none": "Paylaşılan not yok.",
  "card.loading": "Profil yükleniyor…",
  "card.unavailable": "Bu profil görüntülenemiyor.",

  "card.business.title": "Turkan Abla profili",
  "card.business.private": "Gizli. Yalnızca bu müşterinin randevu aldığı işletmeler görebilir.",

  "card.settings.title": "İşletmelerin gördükleri",
  "card.settings.intro": "Profilinizi yalnızca randevu aldığınız işletmeler görebilir; her işletme yalnızca kendisiyle olan randevularınızı görür. Profiliniz herkese açık değildir ve aramalarda gösterilmez.",
  "card.notes.label": "İşletmeler için notlar (isteğe bağlı)",
  "card.notes.help": "Örneğin: “Sakin randevuları tercih ederim” ya da “Bana Ayşe diye hitap edin.”",
  "card.notes.healthWarning": "Lütfen buraya sağlık bilgisi yazmayın. İşletmenin bilmesi gerekiyorsa randevunuzda doğrudan söyleyin.",
  "card.notes.counter": "{count} / {max}",
  "card.notes.save": "Notları kaydet",
  "card.notes.saving": "Kaydediliyor…",
  "card.notes.delete": "Notları sil",
  "card.notes.saved": "Notlarınız kaydedildi.",
  "card.notes.deleted": "Notlarınız silindi.",
  "card.notes.failed": "Notlarınızı kaydedemedik. Lütfen tekrar deneyin.",
  "card.preview.open": "İşletmelerin gördüğünü önizle",
  "card.preview.close": "Önizlemeyi kapat",
  "card.preview.title": "Bir işletmenin gördüğü",
  "card.preview.salon": "Geçmişi gösterilecek işletme",
  "card.preview.noBookings": "Henüz randevunuz olmadığı için hiçbir işletme profilinizi göremez. Profiliniz böyle görünecek.",
  "card.preview.hiddenTitle": "Profilinizde yer almaz",
  "card.preview.hiddenList": "Telefon numaranız, e-posta adresiniz, doğum tarihiniz, adresiniz ve diğer işletmelerdeki randevularınız. Bir işletme yalnızca o işletmeden randevu alırken verdiğiniz iletişim bilgilerini alır.",

  "celebrate.signup.title": "İşletmeniz Turkan Abla’da!",
  "celebrate.signup.body": "Aşağıdaki listeyi tamamlayın, hazır olduğunuzda yayına alın.",
  "celebrate.live.title": "Yayındasınız!",
  "celebrate.live.body": "Müşteriler artık sizi bulup randevu alabilir.",
  "celebrate.dismiss": "Kapat",

  "public.pay.title": "Ödeme seçenekleri",
  "public.pay.salon": "Yerinde ödeme",
  "public.pay.card": "Randevu alırken çevrimiçi kartla",
  "public.where.title": "Hizmet yeri",
  "public.where.salon": "İşletmede",
  "public.where.mobile": "Adresinize gelir",
  "public.where.mobileWithin": "{place} çevresinde {distance} mesafeye kadar adresinize gelir",
  "public.where.mobileAreas": "Şu bölgelerde adresinize gelir: {areas}",
  "public.distance.miles": { one: "1 mil", other: "{count} mil" },
  "public.distance.km": "{count} km",
};

export const profilesMessages: Messages<typeof en> = { en, tr };
export type ProfilesKey = keyof typeof en;
