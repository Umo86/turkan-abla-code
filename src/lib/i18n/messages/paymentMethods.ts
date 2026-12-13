/**
 * "How will your customers pay?" - the onboarding step and the dashboard
 * payment settings (src/components/payments/PaymentMethodsChooser.tsx), and
 * the help offered beside them.
 *
 * The choices are data ("cash" | "card" | "both", src/lib/paymentMethods.ts);
 * these are their labels. Turkish: formal "siz", "salonunuzda", "kart",
 * "Stripe hesabınız". No commission is the rule everywhere - say it plainly.
 */

import type { Messages, TrOf } from "../t.ts";

const en = {
  "pm.title": "How will your customers pay?",
  "pm.lede": "You can change this at any time in your dashboard. We take no commission on any payment.",
  "pm.choice.cash": "Cash / pay in person",
  "pm.choice.cash.hint": "Customers book online and pay you in person.",
  "pm.choice.card": "Card online",
  "pm.choice.card.hint": "Customers pay by card when they book. Connect your own Stripe account and the money goes straight to you.",
  "pm.choice.both": "Both",
  "pm.choice.both.hint": "Customers choose: pay by card when they book, or pay in person. Any deposits you set are taken by card.",
  "pm.cardNote": "Card payments go straight to your own Stripe account. Stripe’s card fees are between you and Stripe. We never see or keep your Stripe passwords or keys.",
  "pm.noCard.title": "Your customers pay at your business",
  "pm.noCard.body": "Card payments online need a Stripe account, and Stripe does not yet offer accounts to businesses in your country. Your customers book online and pay you in person. There is still no commission.",
  "pm.status.cardReady": "Card payments are on.",
  "pm.status.cardPending": "Card payments start once your Stripe account is connected and ready. Until then, customers pay in person.",
  "pm.connectStripe": "Connect your Stripe account",
  "pm.save": "Save",
  "pm.saving": "Saving…",
  "pm.saved": "Saved.",
  "pm.settingsTitle": "Customer payments",
  "pm.help.title": "Help me set this up",
  "pm.help.body": "We will walk you through it, including connecting Stripe.",
  "pm.help.bodyNoCard": "Questions about how your customers pay? We are happy to help.",
  "pm.help.whatsapp": "Chat on WhatsApp",
  "pm.help.email": "Email {email}",
  "pm.help.waMessage": "Hello, I’d like help setting up payments for my business.",
} as const;

const tr: TrOf<typeof en> = {
  "pm.title": "Müşterileriniz nasıl ödeyecek?",
  "pm.lede": "Bunu dilediğiniz zaman panelinizden değiştirebilirsiniz. Hiçbir ödemeden komisyon almıyoruz.",
  "pm.choice.cash": "Nakit / yerinde ödeme",
  "pm.choice.cash.hint": "Müşteriler çevrimiçi randevu alır, ödemeyi size yüz yüze yapar.",
  "pm.choice.card": "Çevrimiçi kart",
  "pm.choice.card.hint": "Müşteriler randevu alırken kartla öder. Kendi Stripe hesabınızı bağlayın; ödemeler doğrudan size geçer.",
  "pm.choice.both": "İkisi de",
  "pm.choice.both.hint": "Müşteri seçer: randevu alırken kartla ya da yerinde öder. Belirlediğiniz kaporalar kartla alınır.",
  "pm.cardNote": "Kartla yapılan ödemeler doğrudan kendi Stripe hesabınıza geçer. Stripe’ın kart işlem ücretleri sizinle Stripe arasındadır. Stripe şifrelerinizi veya anahtarlarınızı hiçbir zaman görmeyiz ve saklamayız.",
  "pm.noCard.title": "Müşterileriniz ödemeyi işletmenizde yapar",
  "pm.noCard.body": "Çevrimiçi kartla ödeme için Stripe hesabı gerekir ve Stripe, ülkenizdeki işletmelere henüz hesap açmıyor. Müşterileriniz çevrimiçi randevu alır ve ödemeyi size yüz yüze yapar. Bu durumda da komisyon alınmaz.",
  "pm.status.cardReady": "Kartla ödeme açık.",
  "pm.status.cardPending": "Stripe hesabınız bağlanıp hazır olduğunda kartla ödeme başlar. O zamana kadar müşteriler yerinde öder.",
  "pm.connectStripe": "Stripe hesabınızı bağlayın",
  "pm.save": "Kaydet",
  "pm.saving": "Kaydediliyor…",
  "pm.saved": "Kaydedildi.",
  "pm.settingsTitle": "Müşteri ödemeleri",
  "pm.help.title": "Kurulumda yardım istiyorum",
  "pm.help.body": "Stripe’ı bağlamak dahil her adımda size yardımcı oluruz.",
  "pm.help.bodyNoCard": "Müşterilerinizin nasıl ödeyeceğiyle ilgili sorularınız mı var? Size seve seve yardımcı oluruz.",
  "pm.help.whatsapp": "WhatsApp’tan yazın",
  "pm.help.email": "{email} adresine yazın",
  "pm.help.waMessage": "Merhaba, işletmem için ödemeleri ayarlamada yardım almak istiyorum.",
};

export const paymentMethodsMessages: Messages<typeof en> = { en, tr };
export type PaymentMethodsKey = keyof typeof en;
