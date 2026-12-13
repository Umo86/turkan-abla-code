/**
 * The entire translation runtime. No dependencies, no React, no Next.
 *
 * ---------------------------------------------------------------------------
 * HOW A DICTIONARY IS WRITTEN
 * ---------------------------------------------------------------------------
 *   const en = {
 *     "nav.home": "Home",
 *     "quota.reached": { one: "1 booking left", other: "{count} bookings left" },
 *   } as const;
 *
 *   const tr: TrOf<typeof en> = {
 *     "nav.home": "Ana Sayfa",
 *     "quota.reached": { one: "1 randevu hakkı kaldı", other: "{count} randevu hakkı kaldı" },
 *   };
 *
 *   export const navMessages = { en, tr } satisfies Messages<typeof en>;
 *
 * `TrOf` is a mapped type over the English keys, so a MISSING Turkish key is a
 * compile error, not a silent English string in production. Keys are string
 * literals, so a typo at the call site is a compile error too.
 *
 * ---------------------------------------------------------------------------
 * TURKISH STYLE RULES - read before writing any `tr` value
 * ---------------------------------------------------------------------------
 * 1. FORMAL REGISTER ("siz"), consistently. This is a service platform and the
 *    audience includes people booking a stranger's salon. Warmth comes from
 *    tone, not from "sen".
 *
 * 2. NEVER ATTACH A CASE SUFFIX TO A PLACEHOLDER. Turkish suffixes obey vowel
 *    harmony and consonant buffering, so "{name}'nin" is wrong for roughly half
 *    of all names ("Ayşe'nin" but "Umut'un"). There is no correct single form.
 *    Restructure the sentence instead:
 *        BAD   "{name}'in randevuları"
 *        GOOD  "{name} - randevular"   or   "{name} için randevular"
 *              ("için" never inflects the noun before it)
 *    Where a suffix is genuinely needed, put it on a FIXED word:
 *        "Turkan Abla'ya hoş geldiniz, {name}."   <- suffix on the brand
 *        "{date} tarihinde"                        <- suffix on "tarih"
 *
 * 3. 24-HOUR TIME. "14:30", never "2:30 ös". See format.ts.
 *
 * 4. GLOSSARY, so the app does not drift between synonyms:
 *      appointment / booking .. randevu        cancel ......... iptal et
 *      business / salon ...... işletme         reschedule ..... ertele
 *      staff member .......... çalışan         offer / deal ... fırsat
 *      service ............... hizmet          voucher ........ kupon
 *      customer .............. müşteri         review ......... değerlendirme
 *      sign in ............... giriş yap       sign up ........ kayıt ol
 *
 *    Extensions, settled by a cross-namespace pass over all thirteen files:
 *      product ....... ürün          order ......... sipariş
 *      discount ...... indirim       payment ....... ödeme
 *      time off ...... izin          dashboard ..... panel
 *      availability .. müsaitlik     saving ........ tasarruf
 *      deposit ....... kapora        commission .... komisyon
 *      gift card ..... hediye kartı  campaign ...... kampanya
 *      details ....... ayrıntılar    public holiday  resmi tatil
 *      billing ....... faturalandırma (never "faturalama"; "fatura" is an
 *                      invoice, not the billing screen)
 *      online ........ çevrimiçi (one word - never "çevrim içi" or "online")
 *      venue ......... işletme; the adverb "in person / on the premises" is
 *                      "yerinde". "iş yeri" and "mekân" are retired.
 *      create an account .... hesap oluştur (never "hesap aç")
 *
 *    Settled by the one-voice pass that followed:
 *      plan .......... plan. A SUBSCRIPTION is never "paket". "Paket" survives
 *                      only for a thing that really is a package - a service
 *                      bundle (hizmet paketi), a session package (seans
 *                      paketi) and an SMS credit pack (kredi paketi).
 *      included ...... dahil, no circumflex. "dâhil" is retired; TDK spells it
 *                      dahil and it was the minority spelling here anyway.
 *      text/SMS ...... the FEATURE is "SMS reminders" / "SMS hatırlatmaları"
 *                      in both languages; a single message counted in an
 *                      allowance is a "text" / "mesaj". Never "Text reminders"
 *                      and never "mesajla hatırlatmalar".
 *      member ........ there is no membership. A person has a hesap, and signs
 *                      up (kayıt ol). "üye ol" is retired.
 *
 *    Two words for one English noun, on purpose - do not "fix" these:
 *      "professional" is uzman on customer-facing screens; "staff member" is
 *      çalışan on business-facing ones. "Role" is rol for an account role
 *      (admin) and görev for a job title (staff). "Verified" is the badge
 *      Doğrulanmış but the state Doğrulandı.
 *      "Active" is Yayında for a published service, Geçerli for a live code or
 *      gift card, Etkin for a running paid promotion, and Aktif only for a
 *      person's account. The deactivate verbs follow from that split, which is
 *      why one button says "Yayından kaldır" and the other "Devre dışı bırak".
 *
 * 5. REGISTER PER CONTROL. Prose is formal ("siz"). A short button label takes
 *    the BARE imperative - "Kaydet", "Tekrar dene", "Giriş yap", "Randevu al",
 *    "Fırsatları keşfet" - so the same action reads the same word in the app,
 *    on the marketing pages and in an email CTA. The one exception: a label
 *    that already carries a "siz" possessive must stay formal, because
 *    "İşletmenizi ekle" mixes the two registers in three words. Headings and
 *    step titles are prose, so they keep the formal imperative
 *    ("Hemen başlayın") even when a button next to them says "Hemen başla".
 *
 * 6. CASING. Navigation and primary tab bars are Title Case ("Genel Bakış",
 *    "Ayarlar ve Faturalandırma"). Body copy, in-page sub-tabs, field labels
 *    and error messages are sentence case. Every error message ends in a full
 *    stop. Apostrophes are typographic (’). The percent sign goes BEFORE the
 *    number: "%15", never "15%".
 *
 * 7. DO NOT TRANSLATE: the brand "Turkan Abla", city and district names, plan
 *    names as they appear in Stripe, or any value that is stored/compared as
 *    data (booking status, order status, plan ids, English weekday names used
 *    as availability lookup keys).
 */

import type { Locale } from "./config.ts";
import { DEFAULT_LOCALE } from "./config.ts";
// plans.ts is dependency-free (no React, no Next), so the runtime may read it.
import { planNameVars } from "../plans.ts";

/** A message is a plain string, or a pair chosen by `count`. */
export type Msg = string | { one: string; other: string };

export type Dict = Record<string, Msg>;

/** The Turkish half of a dictionary: every English key, nothing optional. */
export type TrOf<D extends Dict> = { [K in keyof D]: Msg };

export interface Messages<D extends Dict = Dict> {
  en: D;
  tr: TrOf<D>;
}

export type Vars = Record<string, string | number>;

/**
 * Values are substituted with String(), NOT Number.toLocaleString().
 *
 * Grouping separators are a trap here: `{count}` is usually small ("3 gün"),
 * but the same mechanism would render a year as "2.026" in Turkish. Callers
 * that want a grouped number pass a pre-formatted string from format.ts.
 */
function interpolate(template: string, vars?: Vars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (whole, token: string) =>
    token in vars ? String(vars[token]) : whole
  );
}

function pick(msg: Msg, vars?: Vars): string {
  if (typeof msg === "string") return msg;
  // Turkish takes no plural after a numeral ("3 gün"), so both forms are often
  // identical - the shape still exists so English can say "1 day's notice"
  // instead of the "1 day' notice" that string concatenation used to produce.
  const count = vars && typeof vars.count === "number" ? vars.count : undefined;
  return count === 1 ? msg.one : msg.other;
}

/**
 * Plan display names, available to EVERY message as `{freePlan}`, `{smallPlan}`
 * and `{bigPlan}` in the reader's language (Bronze/Silver/Gold, Bronz/Gümüş/
 * Altın - src/lib/plans.ts PLAN_NAMES). Copy names a plan with a token, never
 * by typing it, so a rename is one edit. A caller's own vars still win.
 */
const PLAN_NAME_TOKENS: Record<Locale, Vars> = {
  en: planNameVars("en"),
  tr: planNameVars("tr"),
};

/**
 * Look up one key. Falls back to English when a Turkish value is missing at
 * runtime (an `as any` escape, or a dictionary loaded from JSON), then to the
 * key itself - a visible key beats a blank screen.
 */
export function translate<D extends Dict>(
  messages: Messages<D>,
  locale: Locale,
  key: keyof D & string,
  vars?: Vars
): string {
  const table = locale === "en" ? messages.en : messages.tr;
  const msg = (table as Dict)[key] ?? (messages.en as Dict)[key];
  if (msg === undefined) return key;
  const tokens = PLAN_NAME_TOKENS[locale === "tr" ? "tr" : "en"];
  return interpolate(pick(msg, vars), vars ? { ...tokens, ...vars } : tokens);
}

export type TFunction<D extends Dict> = (key: keyof D & string, vars?: Vars) => string;

/** Bind a dictionary and a locale into the `t(...)` used at call sites. */
export function makeT<D extends Dict>(messages: Messages<D>, locale: Locale): TFunction<D> {
  const resolved: Locale = locale === "tr" ? "tr" : DEFAULT_LOCALE;
  return (key, vars) => translate(messages, resolved, key, vars);
}

/** Merge namespaces so one component can pull from two dictionaries. */
export function mergeMessages<A extends Dict, B extends Dict>(
  a: Messages<A>,
  b: Messages<B>
): Messages<A & B> {
  return {
    en: { ...a.en, ...b.en } as A & B,
    tr: { ...a.tr, ...b.tr } as TrOf<A & B>,
  };
}
