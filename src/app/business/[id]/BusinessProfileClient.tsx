"use client";

import { formatServicePrice } from "@/lib/i18n/format";
import { useState, useMemo, useEffect, useRef } from "react";
import { ANY_AVAILABLE_ID, findProviderFromQuery, withAnyAvailable } from "@/lib/bookableTeam";
import { cancellationPolicyText } from "@/lib/bookingRules";
import { useConfirmEmailGate } from "@/components/verify/useConfirmEmailGate";
import { verifyMessages } from "@/lib/i18n/messages/verify";
import Image from "next/image";
import PersonAvatar from "@/components/profile/PersonAvatar";
import { optimizerCanFetch } from "@/lib/businessImages";
import { Star, MapPin, Clock, Calendar, ShoppingBag, CheckCircle2, X, Gift, Zap, MessageCircle, Info, Users } from "lucide-react";
import { businessChecklistMessages } from "@/lib/i18n/messages/businessChecklist";
import Link from "next/link";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { mockBusinesses, mockStaff, mockSpecialOffers } from "@/lib/mockData";
import { useBusinessContext } from "@/context/BusinessContext";
import { useEmailVerification } from "@/hooks/useEmailVerification";
import ReviewsSection from "@/components/ReviewsSection";
import BookingModal from "@/components/BookingModal";
import { ratingAverage } from "@/lib/reviews";
import { getAppCheckHeader } from "@/lib/appCheck";
import { trackViewBusiness } from "@/lib/analytics";
import { useLocale, useT } from "@/context/LocaleContext";
import { bookingMessages } from "@/lib/i18n/messages/booking";
import { commonMessages } from "@/lib/i18n/messages/common";
import { mergeMessages } from "@/lib/i18n/t";
import { formatMoney, formatTime } from "@/lib/i18n/format";
import { safeHttpUrl } from "@/lib/validation";
import { publicWebsiteUrl } from "@/lib/websiteLinks";
import { whatsappChatUrl } from "@/lib/whatsapp";
import { applyPercentOff, bestOffPeakPercent, validOffPeakRules } from "@/lib/offPeakDiscounts";
import { timezoneForCountry, currencyForCountry, takesOnlinePayments } from "@/lib/markets";
import { useCategoryLabel } from "@/hooks/useCategoryLabel";
import { cityDisplayName } from "@/lib/locations";
import { isPostcodeFor, normalisePostcode, normalisePostcodesInText, postcodeExample } from "@/lib/postcode";
import { peopleMessages } from "@/lib/i18n/messages/people";
import FieldError from "@/components/FieldError";
import { profilesMessages } from "@/lib/i18n/messages/profiles";
import { languageDisplayName } from "@/lib/languageNames";
import { publicServiceArea, type PublicServiceArea } from "@/lib/publicServiceArea";

const messages = mergeMessages(commonMessages, bookingMessages);

/**
 * Catalogue prices are held in major units on this page; the formatter wants
 * minor units. Bound to the BUSINESS's currency (£, € or ₺) inside the
 * component - a Berlin salon's prices must never render as pounds.
 */
const moneyIn = (currency: unknown) => (amount: number) => formatMoney(Math.round(Number(amount) * 100), currency);
/** Basket lines: pence only when not whole, like every price (r56 R11). */
const moneyExactIn = (currency: unknown) => (amount: number) =>
  formatMoney(Math.round(Number(amount) * 100), currency);

/**
 * The opening-hours rows are STORED under English weekday names. This maps the
 * stored key to a display label; the key itself is never translated.
 */
const WEEKDAY_LABEL_KEYS: Record<string, "weekday.long.monday" | "weekday.long.tuesday" | "weekday.long.wednesday" | "weekday.long.thursday" | "weekday.long.friday" | "weekday.long.saturday" | "weekday.long.sunday"> = {
  Monday: "weekday.long.monday",
  Tuesday: "weekday.long.tuesday",
  Wednesday: "weekday.long.wednesday",
  Thursday: "weekday.long.thursday",
  Friday: "weekday.long.friday",
  Saturday: "weekday.long.saturday",
  Sunday: "weekday.long.sunday",
};

/** Address + postcode for a maps search, without repeating the postcode. */
function mapQuery(address: string | undefined, postcode: string | undefined): string {
  const addr = normalisePostcodesInText(String(address || "").trim());
  const code = normalisePostcodesInText(String(postcode || "").trim()).toUpperCase();
  if (!code) return addr;
  const squash = (value: string) => value.replace(/\s+/g, "").toUpperCase();
  return squash(addr).includes(squash(code)) ? addr : [addr, code].filter(Boolean).join(" ");
}

/** The GET /api/businesses?id= body, as the route returns it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type BusinessPayload = { business: any; preview?: boolean; previewReason?: string };

/** Venue weekday (0 = Sunday): the same on the server and in the browser's
 *  first render, so the "Open today" line hydrates without a mismatch. */
function venueWeekday(country: unknown): number {
  const name = new Intl.DateTimeFormat("en-GB", { timeZone: timezoneForCountry(country), weekday: "short" }).format(new Date());
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(name);
}

/**
 * r34 (B3): the public profile. page.tsx (a server component) loads a
 * PUBLISHED business with the very same code the API route runs and passes
 * it in as `initialPayload`, so the cover image and the content are in the
 * HTML. Everything else is unchanged: with no initial payload (unpublished,
 * unknown link, test listing, server error) the page fetches
 * /api/businesses?id= exactly as before, with the owner's token, so the
 * owner preview, "not found" and error states work as they did.
 */
export default function BusinessProfile({ id, initialPayload = null }: { id: string; initialPayload?: BusinessPayload | null }) {
  const contextData = useBusinessContext();
  const { isRestricted } = useEmailVerification();
  const t = useT(messages);
  const tc = useT(businessChecklistMessages);
  const tp = useT(profilesMessages);
  const { locale } = useLocale();

  // The API payload -> this page's state. Used for the server-provided
  // payload and for the browser fetch alike, so both read the same way.
  const fromPayload = (payload: BusinessPayload) => {
    const data = payload.business;
    const preview: null | "onboarding" | "testRecord" = payload.preview === true ? (payload.previewReason === "testRecord" ? "testRecord" : "onboarding") : null;
    const trustNotes = {
      licence: Array.isArray(data.licenceNotCheckedCategories) ? (data.licenceNotCheckedCategories as unknown[]).map(String) : [],
      audience: typeof data.audience === "string" ? data.audience : "",
    };
    const dbBusiness = {
      // The URL segment may be a SLUG; every data operation (booking,
      // availability, reviews, checkout) needs the real uuid the API
      // resolved. Passing the slug through breaks them all.
      businessId: data.id,
      businessName: data.businessName || "Business",
      staff: data.staff,
      products: data.products || [],
      shippingSettings: data.shippingSettings || null,
      ratingSum: data.ratingSum || 0,
      ratingCount: data.ratingCount || 0,
      // The BUSINESS's currency (GBP, EUR or TRY). Left out, every
      // price on this page fell back to the viewer's own default (GBP).
      currency: data.currency || currencyForCountry(data.country),
      // Server-gated: present only while the business has no platform
      // reviews and the linked Google snapshot is fresh.
      googleRating: data.googleRating || null,
      verified: data.verified === true,
      // How customers can pay right now (src/lib/paymentMethods.ts).
      paymentMethods: {
        cash: data.paymentMethods?.cash !== false,
        card: data.paymentMethods?.card === true,
      },
      // Shown in "Good to know" and, for the cancellation policy, in
      // the booking dialog where the customer agrees to it (QA M3).
      goodToKnow: {
        // Custom text, or the checklist preset worded for customers.
        // N1: worded from noticeDays - the rule the server ENFORCES (set-up
        // preset or profile setting, the stricter) - so the page never says
        // "cancel any time" while the server refuses a late cancel.
        cancellation: cancellationPolicyText(String(data.policies?.cancellation || ""), Math.max(0, Number(data.noticeDays) || 0), String(data.policies?.cancellationPreset || ""), t),
        // The parts on their own, for the booking dialog (r54 E6).
        cancellationCustom: String(data.policies?.cancellation || ""),
        noticeDays: Math.max(0, Number(data.noticeDays) || 0),
        cancellationPreset: String(data.policies?.cancellationPreset || ""),
        deposit: String(data.policies?.deposit || ""),
        qualifications: String(data.qualificationsSummary || ""),
        languages: Array.isArray(data.matchingProfile?.languages) ? data.matchingProfile.languages.map(String) : [],
        accessibility: Array.isArray(data.matchingProfile?.accessibility) ? data.matchingProfile.accessibility.map(String) : [],
        email: String(data.email || ""),
        // r39: where they work, from sign-up step 4 (public fields only).
        serviceArea: publicServiceArea(data.matchingProfile, String(data.country || "GB")),
      },
      publicProfile: {
        primaryCategory: data.primaryCategory || "Beauty",
        otherCategory: typeof data.otherCategory === "string" ? data.otherCategory : "",
        secondaryCategories: data.secondaryCategories || [],
        // Left empty rather than defaulted to a sentence: the value is
        // also fed into the Google Maps query below, and the "service
        // area on request" wording is display-only (see render site).
        address: data.businessAddress || data.serviceLocation || cityDisplayName(String(data.city || data.borough || ""), locale),
        postcode: data.postcode || "",
        headerImage: data.headerImage || "",
        logo: data.logo || "",
        description: data.description || "",
        phone: data.phone || "",
        country: data.country || "GB",
        website: data.website || "",
        hours: Array.isArray(data.hours) ? data.hours : [],
        socials: Array.isArray(data.socials) ? data.socials : [],
        offPeakDiscounts: Array.isArray(data.offPeakDiscounts) ? data.offPeakDiscounts : [],
      },
    };
    return { preview, trustNotes, dbBusiness };
  };
  // Read once, for the first render (server and browser alike).
  const [initial] = useState(() => (initialPayload ? fromPayload(initialPayload) : null));

  const [dbBusiness, setDbBusiness] = useState<any>(initial ? initial.dbBusiness : null);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "missing" | "error">(initial ? "ready" : "loading");
  // Set when the signed-in OWNER is looking at their own page before it is
  // live: the API serves it to them (and only them) instead of a 404.
  const [preview, setPreview] = useState<null | "onboarding" | "testRecord">(initial ? initial.preview : null);
  // Neutral notes from sign-up v2: higher-risk treatments whose licence
  // details are not reviewed yet, and a women-only / men-only business.
  const [trustNotes, setTrustNotes] = useState<{ licence: string[]; audience: string }>(initial ? initial.trustNotes : { licence: [], audience: "" });

  const categoryLabel = useCategoryLabel();
  // The API's default "team" entry for a solo salon carries English
  // placeholder strings; show them in the reader's language.
  const staffName = (name: string) => (name === "Any available professional" ? t("profile.anyProfessional") : name);
  const staffRole = (role: string) => (role === "Business team" ? t("profile.businessTeam") : role === "Owner" ? t("profile.ownerRole") : role);

  useEffect(() => {
    const fetchBusiness = async () => {
      try {
        if (id.startsWith("dummy-") && process.env.NODE_ENV !== "production") {
          const dummy = mockBusinesses.find(b => b.id === id);
          if (dummy) {
            setDbBusiness({
              businessName: dummy.name,
              publicProfile: { ...contextData.publicProfile, description: dummy.about, primaryCategory: dummy.primaryCategory, address: dummy.borough, headerImage: dummy.profileImage },
              staff: mockStaff,
              specialOffers: mockSpecialOffers,
            });
            setLoadState("ready");
          } else {
            setLoadState("missing");
          }
        } else if (initialPayload) {
          // Rendered on the server already (a published business). Re-read it
          // here only so a language switch re-words it, as the fetch did.
          const next = fromPayload(initialPayload);
          setPreview(next.preview);
          setTrustNotes(next.trustNotes);
          setDbBusiness(next.dbBusiness);
          const data = initialPayload.business;
          if (initialPayload.preview !== true) trackViewBusiness({ id: data.id, businessName: data.businessName || "Business", primaryCategory: data.primaryCategory });
          setLoadState("ready");
        } else {
          // Signed in: send the token, so the owner gets a preview of an
          // unpublished page instead of "business not found".
          const token = await getSupabaseAccessToken().catch(() => null);
          const response = await fetch(`/api/businesses?id=${encodeURIComponent(id)}`, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined);
          if (response.ok) {
            const payload = await response.json();
            const next = fromPayload(payload);
            setPreview(next.preview);
            setTrustNotes(next.trustNotes);
            setDbBusiness(next.dbBusiness);
            const data = payload.business;
            if (payload.preview !== true) trackViewBusiness({ id: data.id, businessName: data.businessName || "Business", primaryCategory: data.primaryCategory });
            setLoadState("ready");
          } else {
            // 404 = unpublished or unknown link; anything else is a server fault.
            setLoadState(response.status === 404 ? "missing" : "error");
          }
        }
      } catch (err) {
        console.error(err);
        setLoadState((state) => (state === "ready" ? state : "error"));
      }
    };
    fetchBusiness();
  }, [contextData.publicProfile, id, locale, initialPayload]);

  const activeData = dbBusiness ? { ...contextData, ...dbBusiness } : contextData;
  const money = moneyIn(activeData.currency);
  // Read once here, not inside the service list: passed straight into the
  // list's JSX they made the React Compiler skip this whole page (six
  // react-hooks/preserve-manual-memoization warnings, r28).
  const pageCurrency = String(activeData.currency || "");
  const freePriceLabel = t("price.free");
  const moneyExact = moneyExactIn(activeData.currency);
  // Outside the Stripe Connect countries there are no online payments: the
  // shop and gift cards are browse-only (checkout would be refused
  // server-side), so nothing here offers a basket.
  const canPayOnline = takesOnlinePayments(dbBusiness?.publicProfile?.country);
  // uuid resolved by /api/businesses; falls back to the URL segment only until
  // the fetch lands (or for the dev-only mock listings).
  const businessId = String(dbBusiness?.businessId || id);
  const { businessName, staff, products, discountCodes, setDiscountCodes, giftCards, setGiftCards, clients, setClients, publicProfile, specialOffers, ratingSum, ratingCount } = activeData;
  const realRatingAvg = ratingAverage(ratingSum, ratingCount);
  const goodToKnow = (dbBusiness?.goodToKnow ?? null) as null | { cancellation: string; cancellationCustom?: string; noticeDays?: number; cancellationPreset?: string; deposit: string; qualifications: string; languages: string[]; accessibility: string[]; email: string; serviceArea: PublicServiceArea | null };
  // r39: what the business entered at registration, worded for customers.
  const payMethods = (dbBusiness?.paymentMethods ?? null) as null | { cash: boolean; card: boolean };
  const payLines = payMethods ? [payMethods.cash ? tp("public.pay.salon") : "", payMethods.card ? tp("public.pay.card") : ""].filter(Boolean) : [];
  const area = goodToKnow?.serviceArea ?? null;
  const distance = area?.radius ? (area.radius.unit === "miles" ? tp("public.distance.miles", { count: area.radius.value }) : tp("public.distance.km", { count: area.radius.value })) : "";
  const whereLines = area
    ? [
        area.atSalon ? tp("public.where.salon") : "",
        area.travels
          ? distance && area.baseTown
            ? tp("public.where.mobileWithin", { distance, place: cityDisplayName(area.baseTown, locale) })
            : area.areas.length > 0
              ? tp("public.where.mobileAreas", { areas: area.areas.join(", ") })
              : tp("public.where.mobile")
          : "",
      ].filter(Boolean)
    : [];
  // Never send visitors to another booking platform; tracking params stripped.
  const websiteHref = publicWebsiteUrl(publicProfile?.website);
  // Click-to-chat; the phone is only in the payload when the business published it.
  const whatsappHref = publicProfile?.phone ? whatsappChatUrl(publicProfile.phone, t("profile.whatsappText", { business: businessName }), publicProfile.country) : "";
  // Only ever set from the API payload - mock/context data never carries it.
  const googleRating = (dbBusiness?.googleRating ?? null) as { rating: number; ratingCount: number; mapsUri: string } | null;
  const giftCardProducts = useMemo(() => (products as any[]).filter((product: any) => product.isGiftCard || product.kind === "gift_card"), [products]);
  const storeProducts = useMemo(() => (products as any[]).filter((product: any) => !product.isGiftCard && product.kind !== "gift_card"), [products]);
  const [selectedBooking, setSelectedBooking] = useState<{staff: any, service: any, initialDate?: string, initialTime?: string} | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<any | null>(null);
  const [basket, setBasket] = useState<any[]>([]);
  const [isBasketOpen, setIsBasketOpen] = useState(false);
  
  const [discountCodeInput, setDiscountCodeInput] = useState("");
  const [appliedDiscount, setAppliedDiscount] = useState<{type: 'percentage' | 'fixed', value: number, code: string} | null>(null);
  
  const [giftCardInput, setGiftCardInput] = useState("");
  const [appliedGiftCard, setAppliedGiftCard] = useState<{value: number, code: string} | null>(null);

  const [loyaltyCardInput, setLoyaltyCardInput] = useState('');
  const [appliedLoyalty, setAppliedLoyalty] = useState<{points: number; cardNumber: string} | null>(null);

  const [depositTermsAccepted, setDepositTermsAccepted] = useState(false);
  const [depositTermsExpanded, setDepositTermsExpanded] = useState(false);

  // Checkout flow state
  const [isCheckoutSuccess, setIsCheckoutSuccess] = useState(false);
  const [generatedGiftCodes] = useState<string[]>([]);
  const [recipientEmail, setRecipientEmail] = useState("");
  const [profileName, setProfileName] = useState("");
  const [profileEmail, setProfileEmail] = useState("");
  const [assignedProfile, setAssignedProfile] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const [fulfillmentChoice, setFulfillmentChoice] = useState<"collection" | "shipping">("collection");
  const [shippingAddress, setShippingAddress] = useState({ name: "", line1: "", city: "", postcode: "", country: "GB" });
  // Field message under the shipping postcode, in the page language.
  const [shippingPostcodeError, setShippingPostcodeError] = useState("");
  // Basket messages. These were native alert() calls: suppressed outright in
  // some in-app browsers, and English browser chrome over a Turkish page.
  // Inline instead - one under the code boxes, one above Checkout.
  const [benefitError, setBenefitError] = useState("");
  const [checkoutError, setCheckoutError] = useState("");
  const tPeople = useT(peopleMessages);

  const isMock = useMemo(() => id.startsWith("dummy-") && process.env.NODE_ENV !== "production", [id]);

  const weekday = venueWeekday(publicProfile?.country);
  const todayHoursText = useMemo(() => {
    if (!publicProfile?.hours) return t("profile.hoursUnknown");
    // ENGLISH weekday names: these are the keys the hours rows are stored
    // under, never display copy.
    const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const todayName = dayNames[weekday];
    const todayHours = publicProfile.hours.find((h: any) => h.day === todayName);
    if (!todayHours || todayHours.isClosed) return t("profile.closedToday");
    return t("profile.openToday", {
      open: formatTime(locale, todayHours.open),
      close: formatTime(locale, todayHours.close),
    });
  }, [publicProfile.hours, locale, t, weekday]);

  // Verify later: buying gift cards/products and redeeming codes need a
  // confirmed email - asked for in place, then the same action carries on.
  const emailGate = useConfirmEmailGate();
  const tVerifyGate = useT(verifyMessages);

  const basketKey = "ta:shop:" + businessId;
  const restored = useRef("");
  const checkoutAttempt = useRef({ body: "", key: "" });
  const checkoutLock = useRef(false);
  const [checkingOut, setCheckingOut] = useState(false);
  const [retryQuote, setRetryQuote] = useState(0);
  const [notice, setNotice] = useState("");
  const [quoteState, setQuoteState] = useState<{ input: string; guest?: boolean; quote?: import("@/lib/commerceTypes").CheckoutQuote; error?: string } | null>(null);
  const digital = basket.every(item => item.isGiftCard || item.kind === "gift_card");
  const fulfillment = digital ? "digital" : fulfillmentChoice;
  const benefit = appliedDiscount ? { type: "promotion", code: appliedDiscount.code }
    : appliedGiftCard ? { type: "gift_card", code: appliedGiftCard.code }
    : appliedLoyalty ? { type: "loyalty", points: appliedLoyalty.points } : undefined;
  const counts = new Map<string, number>();
  for (const item of basket) counts.set(String(item.id), (counts.get(String(item.id)) || 0) + 1);
  const items = Array.from(counts, ([productId, quantity]) => ({productId, quantity}));
  const quoteInput = JSON.stringify({businessId, items, fulfillment, shippingAddress: fulfillment === "shipping" ? shippingAddress : undefined, benefit});
  const current = quoteState?.input === quoteInput ? quoteState : null;

  // Keep only product identifiers and quantities, never contact or card data.
  const rememberBasket = () => {
    try {
      sessionStorage.setItem(basketKey, JSON.stringify({items, fulfillment, saved: Date.now()}));
    } catch { /* Private browsing can disable storage. */ }
  };
  useEffect(() => {
    if (!dbBusiness || restored.current === basketKey) return;
    restored.current = basketKey;
    const settings = activeData.shippingSettings;
    if (settings?.shippingEnabled && !settings.collectionEnabled) setFulfillmentChoice("shipping");
    const params = new URLSearchParams(window.location.search);
    if (!["resume", "cancelled"].includes(params.get("checkout") || "")) return;
    try {
      const draft = JSON.parse(sessionStorage.getItem(basketKey) || "null");
      if (draft?.saved > Date.now() - 86400000 && Array.isArray(draft.items)) {
        const restoredItems = draft.items.flatMap(({productId, quantity}: {productId: string; quantity: number}) => {
          const product = products.find((item: {id: string | number}) => String(item.id) === productId);
          if (!product || !Number.isSafeInteger(quantity) || quantity < 1) return [];
          const available = product.isGiftCard || product.kind === "gift_card" ? quantity : Math.max(0, Number(product.quantity) || 0);
          return Array(Math.min(quantity, available, 99)).fill(product);
        });
        if (draft.fulfillment === "shipping" && settings?.shippingEnabled) setFulfillmentChoice("shipping");
        setBasket(restoredItems);
      }
    } catch { /* Discard unreadable drafts. */ }
    setNotice(params.get("checkout") === "cancelled"
      ? (locale === "tr" ? "Ödeme iptal edildi. Lütfen sepetinizi kontrol edin." : "Checkout cancelled. Review your basket before trying again.")
      : (locale === "tr" ? "Stok ve fiyatları tekrar kontrol edin." : "Review current stock and prices before checkout."));
    setIsBasketOpen(true);
    params.delete("checkout"); params.delete("order_id");
    window.history.replaceState(null, "", window.location.pathname + (params.size ? "?" + params : "") + window.location.hash);
  }, [basketKey, products, activeData.shippingSettings, dbBusiness, locale]);

  useEffect(() => {
    if (!isBasketOpen || !basket.length) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const token = await getSupabaseAccessToken();
        if (controller.signal.aborted) return;
        if (!token) { setQuoteState({input: quoteInput, guest: true}); return; }
        const response = await fetch("/api/checkout/quote", {
          method: "POST", signal: controller.signal, body: quoteInput,
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, ...(await getAppCheckHeader()) },
        });
        const result = await response.json();
        if (!response.ok || !result.quote) throw new Error(result.error || t("profile.error.checkoutFailed"));
        if (!controller.signal.aborted) setQuoteState({input: quoteInput, quote: result.quote});
      } catch (err) {
        if (!controller.signal.aborted) setQuoteState({input: quoteInput, error: err instanceof Error ? err.message : t("profile.error.checkoutFailed")});
      }
    }, 450);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [quoteInput, isBasketOpen, basket.length, retryQuote, t]);

  const quoteBenefit = async (benefit: Record<string, unknown>) => {
    if (!(await emailGate.ensureVerified())) throw new Error(tVerifyGate("api.emailUnverified"));
    const token = await getSupabaseAccessToken();
    if (!token) throw new Error(t("profile.error.signInForBenefits"));
    const response = await fetch("/api/checkout/quote", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, ...(await getAppCheckHeader()) }, body: JSON.stringify({...JSON.parse(quoteInput), benefit}) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || t("profile.error.benefitRejected"));
    return Number(result.quote.benefitMinor || 0) / 100;
  };

  const handleApplyDiscount = async () => {
    const code = discountCodeInput.toUpperCase().trim();
    setBenefitError("");
    try {
      const value = await quoteBenefit({ type: "promotion", code });
      setAppliedDiscount({ type: "fixed", value, code }); setAppliedGiftCard(null); setAppliedLoyalty(null);
    } catch (err) {
      setBenefitError(err instanceof Error ? err.message : t("profile.error.discountFailed"));
    }
  };

  const handleApplyLoyalty = async () => {
    setBenefitError("");
    try {
      const token = await getSupabaseAccessToken(); if (!token) throw new Error(t("profile.error.signInForLoyalty"));
      const response = await fetch("/api/loyalty", { headers: { Authorization: `Bearer ${token}` } }); const result = await response.json();
      const account = (result.loyaltyAccounts || []).find((item: any) => item.businessId === businessId && item.status === "active"); const points = Math.floor(Number(account?.points || 0) / 100) * 100;
      if (points < 100) throw new Error(t("profile.error.loyaltyMinimum"));
      await quoteBenefit({ type: "loyalty", points }); setAppliedLoyalty({ points, cardNumber: t("basket.accountBalance") }); setAppliedDiscount(null); setAppliedGiftCard(null);
    } catch (err) {
      setBenefitError(err instanceof Error ? err.message : t("profile.error.loyaltyFailed"));
    }
  };

  const handleApplyGiftCard = async () => {
    const code = giftCardInput.toUpperCase();
    setBenefitError("");
    try { const value = await quoteBenefit({ type: "gift_card", code }); setAppliedGiftCard({ value, code }); setAppliedDiscount(null); setAppliedLoyalty(null); }
    catch (err) { setBenefitError(err instanceof Error ? err.message : t("profile.error.giftCardFailed")); }
  };

  const quote = current?.quote;
  const basketSubtotal = quote ? quote.subtotalMinor / 100 : basket.reduce((sum, item) => sum + (item.isOnOffer ? item.offerPrice : item.price), 0);
  const deduction = (quote?.benefitMinor || 0) / 100;
  const discountValue = appliedDiscount ? deduction : 0;
  const giftCardDeduction = appliedGiftCard ? deduction : 0;
  const loyaltyDeduction = appliedLoyalty ? deduction : 0;
  const basketTotal = quote ? quote.totalMinor / 100 : basketSubtotal;
  const basketGrandTotal = basketTotal;

  // Deposit T&C detection
  const servicesWithDeposit = basket.filter(item => item.depositType && item.depositType !== 'none' && item.depositTerms);
  const requiresDepositAcceptance = servicesWithDeposit.length > 0;

  const handleCheckout = async () => {
    if (checkoutLock.current || (!current?.guest && !quote)) return;
    checkoutLock.current = true;
    setCheckingOut(true);
    try { await submitBasket(); }
    catch { setCheckoutError(t("profile.error.checkoutFailed")); }
    finally { checkoutLock.current = false; setCheckingOut(false); }
  };
  const submitBasket = async () => {
    setCheckoutError("");
    if (!(await emailGate.ensureVerified())) return;
    if (isRestricted) {
      setCheckoutError(t("profile.error.restricted"));
      return;
    }
    if (requiresDepositAcceptance && !depositTermsAccepted) {
      setCheckoutError(t("profile.error.depositTerms"));
      return;
    }
    const token = await getSupabaseAccessToken();
    if (!token) {
      rememberBasket();
      window.location.href = "/customer?redirect=" + encodeURIComponent("/business/" + id + "?checkout=resume");
      return;
    }
    // Shipping postcode: the same rule as the server (src/lib/postcode.ts),
    // sent in its normal form ("e8 3dl" -> "E8 3DL").
    let sendAddress = shippingAddress;
    if (fulfillmentChoice === "shipping" && shippingAddress.postcode.trim()) {
      if (!isPostcodeFor(shippingAddress.country, shippingAddress.postcode)) {
        setShippingPostcodeError(tPeople("location.postcodeInvalidOther", { example: postcodeExample(shippingAddress.country) }));
        return;
      }
      sendAddress = { ...shippingAddress, postcode: normalisePostcode(shippingAddress.country, shippingAddress.postcode) };
      setShippingAddress(sendAddress);
    }
    const benefitCount = [appliedDiscount, appliedGiftCard, appliedLoyalty].filter(Boolean).length;
    if (benefitCount > 1) {
      setCheckoutError(t("profile.error.oneBenefit"));
      return;
    }
    try {
      if (!quote) { setRetryQuote(n => n + 1); return; }
      const body = JSON.stringify({
        ...JSON.parse(quoteInput), expectedTotalMinor: quote.totalMinor,
        shippingAddress: fulfillment === "shipping" ? sendAddress : undefined,
        recipient: { name: profileName, email: recipientEmail || profileEmail },
      });
      if (checkoutAttempt.current.body !== body) checkoutAttempt.current = {body, key: crypto.randomUUID()};
      const response = await fetch("/api/checkout/session", {
        method: "POST", body,
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, "Idempotency-Key": checkoutAttempt.current.key, ...(await getAppCheckHeader()) },
      });
      const result = await response.json();
      if (response.status === 409) { setQuoteState(null); setRetryQuote(n => n + 1); }
      if (!response.ok) throw new Error(result.error || t("profile.error.checkoutFailed"));
      if (!result.url) throw new Error(t("profile.error.checkoutFailed"));
      rememberBasket();
      window.location.href = result.url;
    } catch (error) {
      setCheckoutError(error instanceof Error ? error.message : t("profile.error.checkoutFailed"));
    }
  };

  // Derive unique services from visible staff
  const uniqueServices = useMemo(() => {
    const servicesMap = new Map();
    (staff as any[]).filter((s: any) => !s.hideFromProfile).forEach((staffMember: any) => {
      ((staffMember.services || []) as any[]).forEach((svc: any) => {
        if (!servicesMap.has(svc.name)) {
          servicesMap.set(svc.name, {
            name: svc.name,
            providers: []
          });
        }
        servicesMap.get(svc.name).providers.push({
          staff: staffMember,
          serviceDetails: svc
        });
      });
    });
    // "Any available professional" in front whenever two or more people
    // offer the same service (QA H1).
    type Provider = { staff: { id: string | number; name: string }; serviceDetails: { id?: string; name?: string; price?: number; duration?: number } };
    return (Array.from(servicesMap.values()) as { name: string; providers: Provider[] }[]).map((group) => ({ ...group, providers: withAnyAvailable(group.providers) }));
  }, [staff]);

  useEffect(() => {
    if (!dbBusiness || selectedBooking) return;
    const search = new URLSearchParams(window.location.search);
    if (search.get("book") !== "1") return;
    const staffId = search.get("staffId");
    const serviceId = search.get("serviceId");
    // "Any available professional" is not a person: find it among the
    // service's providers (back from sign-in with that choice, QA H1). The
    // /<slug> booking page uses the same helper (r56 R1).
    const found = findProviderFromQuery(staff as any[], uniqueServices, staffId, serviceId);
    if (found) {
      const url = new URL(window.location.href);
      for (const key of ["book", "staffId", "serviceId", "date", "time"]) url.searchParams.delete(key);
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
      setSelectedBooking({ staff: found.staff as any, service: found.service as any, initialDate: search.get("date") || undefined, initialTime: search.get("time") || undefined });
    }
  }, [dbBusiness, selectedBooking, staff, uniqueServices]);


  if (loadState === "loading" || loadState === "missing" || loadState === "error") {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-background px-6 text-center">
        {loadState === "loading" ? (
          <div role="status" aria-live="polite">
            <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-t-2 border-accent" />
            <p className="text-gray-600">{t("profile.loading")}</p>
          </div>
        ) : (
          <>
            <h1 className="font-playfair text-3xl font-bold text-gray-900">{loadState === "missing" ? t("profile.notFound.title") : t("state.error")}</h1>
            {loadState === "missing" ? <p className="mt-3 max-w-md text-gray-600">{t("profile.notFound.body")}</p> : null}
            <Link href="/discover" className="btn-rose mt-6">{t("profile.notFound.cta")}</Link>
          </>
        )}
      </main>
    );
  }

  const quoteRules = validOffPeakRules(publicProfile?.offPeakDiscounts);
  const quotePercent = bestOffPeakPercent(quoteRules);

  return (
    <main className="min-h-screen bg-background relative pb-24 md:pb-0">
      {emailGate.dialog}
      {preview && (
        <div id="preview-notice" role="status" className="sticky top-[60px] lg:top-[72px] z-40 border-b border-accent bg-black px-4 py-3 text-center text-sm text-white">
          <strong className="text-accent">{t("profile.preview.title")}</strong>{" "}
          {t(preview === "testRecord" ? "profile.preview.testRecord" : "profile.preview.onboarding")}{" "}
          <Link href={preview === "testRecord" ? "/dashboard?tab=profile" : "/dashboard"} className="inline-flex min-h-11 items-center font-bold text-accent underline underline-offset-2">
            {t(preview === "testRecord" ? "profile.preview.testRecordCta" : "profile.preview.onboardingCta")}
          </Link>
        </div>
      )}


      {/* Premium Header / Cover */}
      <div className="w-full min-h-[500px] lg:h-[60vh] relative flex items-center justify-center pt-24 md:pt-0">
        <Image src={publicProfile.headerImage || "/hero.jpg"} alt={t("profile.coverAlt")} fill sizes="100vw" className="object-cover object-center" preload fetchPriority="high" unoptimized={!optimizerCanFetch(publicProfile.headerImage || "/hero.jpg")} />
        
        {/* Dark overlay for better text contrast */}
        <div className="absolute inset-0 bg-black/50"></div>
        
        {/* Beautiful radial gradient to draw focus to center */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-transparent via-black/20 to-black/70"></div>

        <div className="relative z-10 w-full px-4 md:px-8 max-w-[1000px] mx-auto text-center flex flex-col items-center mt-8 md:mt-16">
          {/* The uploaded logo. It was saved but never shown here. */}
          {publicProfile.logo && (
            <div className="relative mb-5 h-20 w-20 overflow-hidden rounded-full border-2 border-accent bg-white shadow-xl md:h-24 md:w-24">
              <Image src={publicProfile.logo} alt={t("profile.logoAlt", { business: businessName })} fill sizes="96px" className="object-cover" unoptimized={!optimizerCanFetch(publicProfile.logo)} />
            </div>
          )}
          <span className="bg-accent/90 backdrop-blur-md px-4 py-1.5 rounded text-xs font-bold tracking-widest uppercase text-black shadow-lg mb-6 border border-accent-light/50">
            {publicProfile.otherCategory || categoryLabel(publicProfile.primaryCategory)}
          </span>
          
          <h1 className="t-h1 mx-auto mb-6 text-white break-words">{businessName}</h1>
          

          <div className="flex flex-wrap items-center justify-center gap-6 text-sm text-white mb-8 bg-black/30 backdrop-blur-md px-8 py-4 rounded-2xl border border-white/10 shadow-2xl">
            <div className="flex items-center gap-2">
              <Star size={18} className="text-yellow-400 fill-current" />
              {isMock ? (
                <>
                  <span className="font-bold">4.8</span>
                  <span className="text-gray-300">{t("profile.reviewCount", { count: 342 })}</span>
                </>
              ) : realRatingAvg !== null ? (
                <>
                  <span className="font-bold">{realRatingAvg.toFixed(1)}</span>
                  <span className="text-gray-300">{t("profile.reviewCount", { count: ratingCount })}</span>
                </>
              ) : googleRating ? (
                // Until the first platform review lands, the linked Google
                // listing's rating fills the slot - always attributed, and
                // linking out only when the business publishes its address
                // (the maps link would reveal it).
                googleRating.mapsUri ? (
                  <a
                    href={googleRating.mapsUri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2 hover:underline underline-offset-4 decoration-accent"
                  >
                    <span className="font-bold">{t("profile.googleRating", { rating: googleRating.rating.toFixed(1) })}</span>
                    <span className="text-gray-300">{t("profile.reviewCount", { count: googleRating.ratingCount })}</span>
                  </a>
                ) : (
                  <>
                    <span className="font-bold">{t("profile.googleRating", { rating: googleRating.rating.toFixed(1) })}</span>
                    <span className="text-gray-300">{t("profile.reviewCount", { count: googleRating.ratingCount })}</span>
                  </>
                )
              ) : (
                <>
                  <span className="font-bold">{t("profile.newPartner")}</span>
                  <span className="text-gray-300">{t("profile.reviewCount", { count: 0 })}</span>
                </>
              )}
            </div>
            <div className="hidden sm:block w-px h-4 bg-white/20"></div>
            <div className="flex items-center gap-2">
              <MapPin size={18} className="text-accent" />
              <a
                // The postcode is added only when the address does not already
                // contain it (QA L8: "E8 3DL E8 3DL").
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery(publicProfile.address, publicProfile.postcode))}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center hover:underline underline-offset-4 decoration-accent"
                title={t("profile.openInMaps")}
              >
                {normalisePostcodesInText(publicProfile.address) || t("profile.addressOnRequest")}
              </a>
            </div>
            <div className="hidden sm:block w-px h-4 bg-white/20"></div>
            <div className="flex items-center gap-2 text-accent font-medium">
              <Clock size={18} />
              <span>{todayHoursText}</span>
            </div>
          </div>
          
          <div className="flex gap-4">
            {/* safeHttpUrl at RENDER as well as at write: rows saved before
                the write-side scheme check may still hold javascript: URLs. */}
            {(publicProfile.socials || []).filter((social: any) => safeHttpUrl(social.url)).map((social: any, idx: number) => (
              <a
                key={idx}
                href={safeHttpUrl(social.url)}
                target="_blank"
                rel="noopener noreferrer"
                className="bg-white/10 border border-white/20 text-white px-6 py-2.5 rounded text-xs font-bold uppercase tracking-wider transition-all duration-300 flex items-center gap-2 hover:-translate-y-1 btn-hover"
              >
                {social.isCustom && <CheckCircle2 size={14} className="text-white" />}
                {social.platform}
              </a>
            ))}
          </div>
        </div>
      </div>

      <div className="max-w-[1200px] mx-auto px-6 py-12 flex flex-col md:flex-row gap-12">
        {/* Main Content */}
        <div className="md:w-2/3">
          {(trustNotes.audience === "women_only" || trustNotes.audience === "men_only") && (
            <p className="mb-4 inline-flex rounded bg-gray-100 px-3 py-1 text-sm font-semibold text-gray-800">{tc(`public.audience.${trustNotes.audience}` as "public.audience.women_only")}</p>
          )}
          <p className="text-gray-700 text-lg leading-relaxed mb-12">
            {publicProfile.description}
          </p>
          {trustNotes.licence.length > 0 && (
            <p role="note" data-licence-note className="-mt-8 mb-12 flex gap-2 rounded-xl border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700">
              <Info size={16} className="mt-0.5 shrink-0 text-gray-500" aria-hidden="true" />
              <span>{tc("public.licenceNote", { categories: trustNotes.licence.map(categoryLabel).join(", ") })}</span>
            </p>
          )}

          <div className="mb-12">
            {specialOffers && specialOffers.length > 0 && (
              <>
                <h2 className="text-3xl font-playfair font-bold border-b pb-4 mb-6">{t("profile.specialOffers")}</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-12">
                  {specialOffers.map((offer: any) => (
                    <div key={offer.id} className="bg-accent/10 border border-accent/30 rounded-2xl p-6 relative overflow-hidden group hover:bg-accent/20 transition">
                      <div className="absolute -right-6 -top-6 w-24 h-24 bg-accent/20 rounded-full blur-xl group-hover:scale-150 transition duration-700"></div>
                      <div className="flex items-center justify-between mb-4 relative z-10">
                        <span className="bg-accent text-black px-3 py-1 rounded text-xs font-bold uppercase tracking-wider">{offer.discount}</span>
                        <span className="text-sm font-medium text-gray-500">{t("profile.validUntil", { date: offer.validUntil })}</span>
                      </div>
                      <h3 className="text-xl font-bold mb-2 relative z-10">{offer.title}</h3>
                      <p className="text-gray-600 text-sm relative z-10">{offer.description}</p>
                    </div>
                  ))}
                </div>
              </>
            )}

            <h2 className="text-3xl font-playfair font-bold border-b pb-4 mb-6">{t("profile.ourTeam")}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              {(staff as any[]).filter((s: any) => !s.hideFromProfile).map((member: any) => (
                <div key={member.id} className="border rounded-2xl p-6 flex gap-4 items-start hover:border-accent transition hover:shadow-sm">
                  {/* r43: no photo = initials, never a stranger's stock photo. */}
                  <PersonAvatar value={member.avatar} name={staffName(member.name)} size={64} />
                  <div>
                    <h3 className="font-bold text-lg mb-1">{staffName(member.name)}</h3>
                    <p className="text-accent-ink text-sm font-medium mb-3">{staffRole(member.role)}</p>
                    <div className="flex flex-wrap gap-2">
                      {((member.services || []) as any[]).map((svc: any, i: number) => (
                        <span key={i} className="text-xs bg-gray-100 text-gray-600 px-2.5 py-1 rounded font-medium">
                          {svc.name}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mb-12">
            {quoteRules.length > 0 && (
              <div className="mb-8 rounded-2xl border border-accent/30 bg-accent/10 p-6">
                <h2 className="flex items-center gap-2 text-2xl font-playfair font-bold"><Zap size={20} className="text-accent-ink" /> {t("profile.quietTimes.title")}</h2>
                <p className="mt-1 text-sm text-gray-600">{t("profile.quietTimes.body")}</p>
                <ul className="mt-4 space-y-2">
                  {quoteRules.map((rule, ruleIndex) => (
                    <li key={rule.id || ruleIndex} className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="rounded bg-black px-2.5 py-1 text-xs font-bold text-accent">-{Math.round(rule.discountPercent)}%</span>
                      <span className="font-semibold text-gray-800">{String(rule.id || "").startsWith("quiet-") ? t("profile.quietTimes.ruleLabel") : rule.label}</span>
                      <span className="text-gray-600">
                        {(rule.days.length === 7 ? t("profile.quietTimes.allWeek") : rule.days.map((day) => (WEEKDAY_LABEL_KEYS[day] ? t(WEEKDAY_LABEL_KEYS[day]) : day)).join(", "))}, {formatTime(locale, rule.startTime)} – {formatTime(locale, rule.endTime)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <h2 id="services" className="scroll-mt-24 text-3xl font-playfair font-bold border-b pb-4 mb-6">{t("profile.servicesAndBooking")}</h2>
            <div className="space-y-6">
              {(uniqueServices as any[]).map((serviceGroup: any, idx: number) => (
                <div key={idx} className="border rounded-2xl overflow-hidden shadow-sm">
                  <div className="bg-gray-50 p-6 border-b">
                    <h3 className="font-bold text-xl">{serviceGroup.name}</h3>
                    <p className="text-sm text-gray-500 mt-1">{t("profile.pickProvider")}</p>
                  </div>
                  <div className="divide-y divide-gray-100">
                    {serviceGroup.providers.map((provider: any, pIdx: number) => (
                      <div key={pIdx} className="p-6 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 hover:bg-gray-50/50 transition">
                        <div className="flex items-center gap-4">
                          <PersonAvatar value={provider.staff.avatar} name={staffName(provider.staff.name)} size={48} icon={String(provider.staff.id) === ANY_AVAILABLE_ID ? <Users size={24} aria-hidden="true" /> : undefined} />
                          <div>
                            <h4 className="font-bold">{staffName(provider.staff.name)}</h4>
                            {provider.staff.role && (
                              <p className="text-accent-ink text-xs font-medium">{staffRole(provider.staff.role)}</p>
                            )}
                            <div className="flex items-center gap-3 text-sm text-gray-500 mt-1">
                              <span className="flex items-center gap-1"><Clock size={14} /> {t("profile.durationMins", { count: provider.serviceDetails.duration })}</span>
                              {quotePercent > 0 ? (
                                <span className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-gray-500 line-through">{money(provider.serviceDetails.price)}</span>
                                  <span className="font-bold text-accent-ink">{money(applyPercentOff(provider.serviceDetails.price, quotePercent))}</span>
                                  <span className="flex items-center gap-0.5 rounded bg-black px-1.5 py-0.5 text-xs font-bold uppercase text-accent"><Zap size={9} /> {t("profile.quietTimes.badge")}</span>
                                </span>
                              ) : (
                                <span className="font-semibold text-gray-800">{formatServicePrice(Math.round(Number(provider.serviceDetails.price) * 100), pageCurrency, freePriceLabel)}</span>
                              )}
                            </div>
                          </div>
                        </div>
                        <button 
                          type="button"
                          onClick={() => (preview ? document.getElementById("preview-notice")?.scrollIntoView({ behavior: "smooth", block: "center" }) : setSelectedBooking({ staff: provider.staff, service: provider.serviceDetails, initialDate: new URLSearchParams(window.location.search).get("date") || undefined }))}
                          className="btn-rose w-full sm:w-auto"
                        >
                          {t("profile.bookNow")}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {!isMock && (
            <div id="reviews" className="mb-12 scroll-mt-24">
              <ReviewsSection businessId={businessId} businessName={businessName} />
            </div>
          )}

          {canPayOnline && giftCardProducts.length > 0 && (
            <div className="mb-12">
              <h2 className="mb-8 flex items-center gap-2 font-playfair text-2xl font-bold"><Gift className="text-accent-ink" size={24} /> {t("profile.giftCards")}</h2>
              <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
                {giftCardProducts.map((product: any) => (
                  <div key={product.id} className="group cursor-pointer overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm transition hover:shadow-md" onClick={() => setSelectedProduct(product)}>
                    <div className="relative h-48 overflow-hidden bg-gray-100">
                      <Image src={product.image || "/cat_spa_1783603359098.jpg"} alt={product.name} fill sizes="(max-width: 768px) 100vw, 33vw" className="object-cover transition duration-500 group-hover:scale-105" unoptimized={!optimizerCanFetch(product.image || "/cat_spa_1783603359098.jpg")} />
                      <span className="absolute left-4 top-4 flex items-center gap-1 rounded bg-accent px-3 py-1 text-xs font-bold uppercase tracking-wider text-black shadow-sm"><Gift size={12} /> {t("profile.giftCardBadge")}</span>
                    </div>
                    <div className="p-6 text-center">
                      <h3 className="mb-2 font-bold text-gray-900">{product.name}</h3>
                      <span className="text-lg font-bold text-gray-900">{money(product.price)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {storeProducts.length > 0 && (
            <div className="mb-12">
              <h2 className="text-2xl font-bold font-playfair mb-8">{t("profile.store")}</h2>
              {!canPayOnline && <p className="-mt-4 mb-6 text-sm text-gray-600">{t("profile.store.payAtSalon")}</p>}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {storeProducts.map((product: any) => {
                  // `quantity` from /api/businesses is already stock minus
                  // in-flight reservations; gift cards are never stock-limited.
                  const soldOut = !product.isGiftCard && Number(product.quantity) === 0;
                  const lowStock = !product.isGiftCard && Number(product.quantity) > 0 && Number(product.quantity) <= 5;
                  return (
                  <div
                    key={product.id}
                    className={`bg-white rounded-2xl overflow-hidden shadow-sm border border-gray-100 transition group ${soldOut ? "opacity-60" : canPayOnline ? "hover:shadow-md cursor-pointer" : ""}`}
                    onClick={() => !soldOut && canPayOnline && setSelectedProduct(product)}
                  >
                    <div className="h-48 relative overflow-hidden bg-gray-100">
                      <Image src={product.image || "/cat_spa_1783603359098.jpg"} alt={product.name} fill sizes="(max-width: 768px) 100vw, 33vw" className={`object-cover transition duration-500 ${soldOut ? "grayscale" : "group-hover:scale-105"}`} unoptimized={!optimizerCanFetch(product.image || "/cat_spa_1783603359098.jpg")} />
                      {soldOut ? (
                        <span className="absolute top-4 left-4 bg-gray-800 text-white px-3 py-1 text-xs font-bold uppercase tracking-wider rounded shadow-sm">{t("profile.soldOut")}</span>
                      ) : product.isOnOffer ? (
                        <span className="absolute top-4 left-4 bg-black text-accent px-3 py-1 text-xs font-bold uppercase tracking-wider rounded shadow-sm">{t("profile.sale")}</span>
                      ) : null}
                      {lowStock && (
                        <span className="absolute top-4 right-4 bg-amber-500 text-white px-3 py-1 text-xs font-bold uppercase tracking-wider rounded shadow-sm">{t("profile.onlyLeft", { count: Number(product.quantity) })}</span>
                      )}
                    </div>
                    <div className="p-6 text-center">
                      <h3 className="font-bold text-gray-900 mb-2">{product.name}</h3>
                      <div className="flex justify-center gap-3 items-center">
                        {product.isOnOffer ? (
                          <>
                            <span className="text-gray-500 line-through text-sm">{money(product.price)}</span>
                            <span className="text-accent-ink font-bold text-lg">{money(product.offerPrice)}</span>
                          </>
                        ) : (
                          <span className="text-gray-900 font-bold text-lg">{money(product.price)}</span>
                        )}
                      </div>
                    </div>
                  </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Sidebar / Info */}
        <div className="md:w-1/3">
          <div className="bg-cream p-8 rounded-2xl sticky top-24">
            <h3 className="text-2xl font-playfair font-bold mb-6">{t("profile.bookingDetails")}</h3>

            <div className="space-y-6 mb-8">
              <div className="flex gap-4 items-start">
                <Calendar className="text-accent-ink" />
                <div>
                  <h4 className="card-title text-base mb-1">{t("profile.clearConfirmation")}</h4>
                  <p className="text-sm text-gray-500">{t("profile.clearConfirmationBody")}</p>
                </div>
              </div>
              <div className="flex gap-4 items-start">
                <Star className="text-accent-ink" />
                <div>
                  <h4 className="card-title text-base mb-1">{t("profile.publishedProfile")}</h4>
                  <p className="text-sm text-gray-500">{t("profile.publishedProfileBody")}</p>
                </div>
              </div>
            </div>

            <div className="bg-white p-6 rounded-2xl shadow-sm mb-6">
              <h4 className="card-title text-base mb-4 border-b pb-2 flex items-center gap-2"><Clock size={18} className="text-gray-500"/> {t("profile.openingHours")}</h4>
                <ul className="space-y-3">
                  {(publicProfile.hours || []).map((h: any, i: number) => (
                    <li key={i} className="flex justify-between text-sm">
                      {/* h.day is the stored ENGLISH weekday key; the label is
                          looked up, the value itself is never translated. */}
                      <span className="font-semibold text-gray-600">{WEEKDAY_LABEL_KEYS[h.day] ? t(WEEKDAY_LABEL_KEYS[h.day]) : h.day}</span>
                      <span className={h.isClosed ? "text-red-500 font-medium" : "text-gray-900"}>{h.isClosed ? t("profile.closed") : `${formatTime(locale, h.open)} – ${formatTime(locale, h.close)}`}</span>
                    </li>
                  ))}
                </ul>
              </div>

            <div className="bg-white p-6 rounded-2xl shadow-sm mb-6">
              <h4 className="card-title text-base mb-4 border-b pb-2">{t("profile.contactAndInfo")}</h4>
              <div className="space-y-3 text-sm text-gray-600">
                {publicProfile.phone ? <p><strong>{t("profile.phoneLabel")}</strong> {publicProfile.phone}</p> : null}
                {goodToKnow?.email ? <p><strong>{t("profile.emailLabel")}</strong> <a href={`mailto:${goodToKnow.email}`} className="inline-flex min-h-[44px] max-w-full items-center [overflow-wrap:anywhere] text-accent-ink hover:underline">{goodToKnow.email}</a></p> : null}
                {whatsappHref ? <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#1FAF5A] px-4 py-2.5 text-sm font-bold text-white transition btn-hover"><MessageCircle size={18} aria-hidden="true" /> {t("profile.whatsapp")}</a> : null}
                {websiteHref ? <p><strong>{t("profile.websiteLabel")}</strong> <a href={websiteHref} target="_blank" rel="noopener noreferrer" className="text-accent-ink hover:underline">{websiteHref.replace(/^https?:\/\//, "")}</a></p> : null}
                {/* Nothing published: say so rather than an empty box. */}
                {!publicProfile.phone && !goodToKnow?.email && !whatsappHref && !websiteHref && !(publicProfile.socials || []).some((social: any) => safeHttpUrl(social.url)) ? (
                  <p>{t("profile.contactAfterBooking")}</p>
                ) : null}
                
                {publicProfile.socials.length > 0 && (
                  <div className="pt-2 flex flex-wrap gap-2">
                    {(publicProfile.socials || []).filter((s: any) => safeHttpUrl(s.url)).map((s: any, i: number) => (
                      <a key={i} href={safeHttpUrl(s.url)} target="_blank" rel="noopener noreferrer" className="bg-gray-100 px-3 py-1.5 rounded-lg font-semibold text-xs transition flex items-center gap-1.5 btn-hover">
                        {s.isCustom && <CheckCircle2 size={12} className="text-green-500 fill-green-100" />}
                        {s.platform}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {goodToKnow && (goodToKnow.cancellation || goodToKnow.deposit || goodToKnow.qualifications || goodToKnow.languages.length > 0 || goodToKnow.accessibility.length > 0 || payLines.length > 0 || whereLines.length > 0) && (
              <div id="good-to-know" className="bg-white p-6 rounded-2xl shadow-sm mb-6">
                <h4 className="card-title text-base mb-4 border-b pb-2">{t("profile.goodToKnow")}</h4>
                <dl className="space-y-3 text-sm text-gray-600">
                  {whereLines.length > 0 && (<div data-public-where><dt className="font-semibold text-gray-800">{tp("public.where.title")}</dt><dd className="mt-0.5">{whereLines.join(" · ")}</dd></div>)}
                  {payLines.length > 0 && (<div data-public-pay><dt className="font-semibold text-gray-800">{tp("public.pay.title")}</dt><dd className="mt-0.5">{payLines.join(" · ")}</dd></div>)}
                  {goodToKnow.cancellation && (<div><dt className="font-semibold text-gray-800">{t("profile.cancellationPolicy")}</dt><dd className="mt-0.5 whitespace-pre-line break-words">{goodToKnow.cancellation}</dd></div>)}
                  {goodToKnow.deposit && (<div><dt className="font-semibold text-gray-800">{t("profile.depositPolicy")}</dt><dd className="mt-0.5 whitespace-pre-line break-words">{goodToKnow.deposit}</dd></div>)}
                  {goodToKnow.languages.length > 0 && (<div><dt className="font-semibold text-gray-800">{t("profile.languages")}</dt><dd className="mt-0.5">{goodToKnow.languages.map((language) => languageDisplayName(language, locale)).join(", ")}</dd></div>)}
                  {goodToKnow.accessibility.length > 0 && (<div><dt className="font-semibold text-gray-800">{t("profile.accessibility")}</dt><dd className="mt-0.5">{goodToKnow.accessibility.join(", ")}</dd></div>)}
                  {goodToKnow.qualifications && (<div><dt className="font-semibold text-gray-800">{t("profile.qualifications")}</dt><dd className="mt-0.5 whitespace-pre-line break-words">{goodToKnow.qualifications}</dd></div>)}
                </dl>
              </div>
            )}

            <div className="bg-white p-6 rounded-2xl shadow-sm text-center">
              <p className="text-sm text-gray-500 mb-2">{t("profile.listYourBusiness")}</p>
              <Link href="/business" className="text-accent-ink font-bold hover:underline">{t("profile.partnerProgramme")}</Link>
            </div>
          </div>
        </div>
      </div>

      {/* Sticky mobile CTA: the services list sits far below the hero on a phone. */}
      {!selectedBooking && (staff as any[]).length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-gray-200 bg-white/95 px-4 py-3 backdrop-blur md:hidden">
          <a href="#services" className="btn-rose w-full">
            {quotePercent > 0 ? `${t("profile.mobileBookCta")} - ${t("profile.quietTimes.upTo", { percent: quotePercent })}` : t("profile.mobileBookCta")}
          </a>
        </div>
      )}

      {/* Booking Modal - real availability from business hours minus existing bookings */}
      {selectedBooking && (
        <BookingModal
          country={publicProfile?.country}
          businessId={businessId}
          businessName={businessName}
          businessHours={publicProfile.hours}
          offPeakDiscounts={publicProfile.offPeakDiscounts}
          staff={selectedBooking.staff}
          service={{ currency: activeData.currency, ...selectedBooking.service }}
          cancellationPolicy={goodToKnow?.cancellationCustom ?? goodToKnow?.cancellation ?? ""}
          noticeDays={goodToKnow?.noticeDays ?? 0}
          cancellationPreset={goodToKnow?.cancellationPreset ?? ""}
          paymentMethods={dbBusiness?.paymentMethods}
          initialDate={selectedBooking.initialDate}
          initialTime={selectedBooking.initialTime}
          onClose={() => setSelectedBooking(null)}
        />
      )}

      {/* Product Details Modal */}
      {selectedProduct && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-3xl w-full max-w-2xl overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200 flex flex-col md:flex-row">
            <div className="w-full md:w-1/2 aspect-square md:aspect-auto relative bg-secondary">
              <Image src={selectedProduct.image || "/cat_spa_1783603359098.jpg"} alt={selectedProduct.name} fill sizes="(max-width: 768px) 100vw, 50vw" className="object-cover" unoptimized={!optimizerCanFetch(selectedProduct.image || "/cat_spa_1783603359098.jpg")} />
            </div>
            <div className="w-full md:w-1/2 p-8 flex flex-col justify-between">
              <div>
                <div className="flex justify-between items-start mb-4">
                  <h3 className="text-2xl font-bold font-playfair leading-tight">{selectedProduct.name}</h3>
                  <button onClick={() => setSelectedProduct(null)} aria-label={t("action.close")} className="p-3 rounded transition text-gray-500 btn-hover">
                    <X size={20} />
                  </button>
                </div>
                {selectedProduct.isOnOffer ? (
                  <div className="flex items-center gap-2 mb-6 border-b pb-6">
                    <span className="font-playfair text-3xl text-red-600">{money(selectedProduct.offerPrice)}</span>
                    <span className="font-playfair text-lg text-gray-500 line-through">{money(selectedProduct.price)}</span>
                    <span className="ml-2 bg-red-100 text-red-700 text-xs font-bold uppercase px-2 py-1 rounded">{t("profile.sale")}</span>
                  </div>
                ) : (
                  <div className="font-playfair text-3xl mb-6 border-b pb-6">{money(selectedProduct.price)}</div>
                )}
                <p className="text-gray-600 text-sm leading-relaxed mb-6">
                  {/* The product name is NOT lowercased: "İpek" lowercases to a
                      dotted i that reads as a typo in Turkish. */}
                  {t("profile.productBlurb", { name: selectedProduct.name })}{" "}
                  {selectedProduct.isGiftCard ? t("profile.giftCardBlurb") : t("profile.productBlurbExtra")}
                </p>
                {!selectedProduct.isGiftCard && (
                  <p className={`text-xs font-bold uppercase tracking-wider mb-4 ${Number(selectedProduct.quantity) === 0 ? "text-red-600" : Number(selectedProduct.quantity) <= 5 ? "text-amber-600" : "text-green-600"}`}>
                    {Number(selectedProduct.quantity) === 0 ? t("profile.soldOut") : t("profile.inStock", { count: Number(selectedProduct.quantity) })}
                  </p>
                )}
              </div>
              {(() => {
                // Cap additions at the units actually available (already net of
                // other customers' reservations); gift cards are uncapped.
                const inBasket = basket.filter((item) => item.id === selectedProduct.id).length;
                const maxUnits = selectedProduct.isGiftCard ? Number.POSITIVE_INFINITY : Math.max(0, Number(selectedProduct.quantity) || 0);
                const canAdd = inBasket < maxUnits;
                return (
                  <button
                    onClick={() => {
                      if (!canAdd) return;
                      setBasket([...basket, selectedProduct]);
                      setSelectedProduct(null);
                      setIsBasketOpen(true);
                    }}
                    disabled={!canAdd}
                    className="w-full bg-ink text-white py-4 rounded font-semibold transition flex justify-center items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed btn-hover"
                  >
                    <ShoppingBag size={18} /> {maxUnits === 0 ? t("profile.soldOut") : canAdd ? t("profile.addToBasket") : t("profile.allUnitsInBasket")}
                  </button>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Floating Basket Icon */}
      {basket.length > 0 && !isBasketOpen && (
        <button 
          onClick={() => setIsBasketOpen(true)}
          aria-label={t("profile.addToBasket")}
          className="fixed bottom-24 md:bottom-8 right-6 md:right-8 bg-ink text-white p-4 rounded shadow-2xl transition flex items-center justify-center z-40 btn-hover"
        >
          <ShoppingBag size={24} />
          <span className="absolute -top-2 -right-2 bg-foreground text-white text-xs font-bold w-6 h-6 flex items-center justify-center rounded-full">
            {basket.length}
          </span>
        </button>
      )}

      {/* Slide-out Cart */}
      {isBasketOpen && (
        <>
          <div className="fixed inset-0 bg-black/20 z-50 transition-opacity" onClick={() => setIsBasketOpen(false)} />
          <div className="fixed top-0 right-0 h-full w-full max-w-md bg-white shadow-2xl z-50 flex flex-col animate-in slide-in-from-right duration-300">
            <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50">
              <h3 className="text-xl font-bold font-playfair flex items-center gap-2">
                <ShoppingBag size={20} /> {t("basket.title")}
              </h3>
              <button onClick={() => setIsBasketOpen(false)} aria-label={t("action.close")} className="p-3 rounded transition text-gray-500 btn-hover">
                <X size={20} />
              </button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-6 space-y-4 bg-white">
              {notice && <p role="status">{notice}</p>}
              {basket.length === 0 ? (
                <div className="text-center text-gray-500 mt-20">{t("basket.empty")}</div>
              ) : (
                // Grouped by product with a quantity stepper. The underlying
                // basket stays a flat array (one entry per unit) so the
                // checkout itemCounts aggregation is untouched; "+" clamps at
                // the available stock the API reported for that product.
                [...(basket as any[]).reduce((map: Map<string, { item: any; count: number }>, item: any) => {
                  const key = String(item.id);
                  const entry = map.get(key);
                  if (entry) entry.count += 1; else map.set(key, { item, count: 1 });
                  return map;
                }, new Map()).values()].map(({ item, count }: { item: any; count: number }) => {
                  const unitPrice = item.isOnOffer ? item.offerPrice : item.price;
                  const maxUnits = item.isGiftCard ? Number.POSITIVE_INFINITY : Math.max(0, Number(item.quantity) || 0);
                  const removeOne = () => {
                    const lastIdx = (basket as any[]).map((b: any) => b.id).lastIndexOf(item.id);
                    setBasket(basket.filter((_, i) => i !== lastIdx));
                  };
                  return (
                  <div key={item.id} className="flex items-center gap-4 border-b border-gray-100 pb-4">
                    <div className="w-16 h-16 relative rounded-lg overflow-hidden bg-secondary flex-shrink-0">
                      <Image src={item.image || "/cat_spa_1783603359098.jpg"} alt={item.name} fill sizes="64px" className="object-cover" unoptimized={!optimizerCanFetch(item.image || "/cat_spa_1783603359098.jpg")} />
                    </div>
                    <div className="flex-1">
                      <h4 className="font-bold text-sm leading-tight mb-1">{item.name}</h4>
                      <div className="text-accent-ink font-semibold text-sm">{moneyExact(unitPrice * count)}{count > 1 && <span className="text-gray-500 font-normal"> · {t("basket.eachPrice", { price: money(unitPrice) })}</span>}</div>
                      <div className="mt-2 flex items-center gap-2">
                        <button onClick={removeOne} aria-label={t("action.remove")} className="w-11 h-11 rounded-full border border-gray-200 text-gray-600 text-sm font-bold leading-none transition btn-hover">−</button>
                        <span className="text-sm font-bold w-6 text-center">{count}</span>
                        <button
                          onClick={() => count < maxUnits && setBasket([...basket, item])}
                          disabled={count >= maxUnits}
                          aria-label={t("profile.addToBasket")}
                          className="w-11 h-11 rounded-full border border-gray-200 text-gray-600 text-sm font-bold leading-none transition disabled:opacity-30 disabled:cursor-not-allowed btn-hover"
                        >
                          +
                        </button>
                        {count >= maxUnits && !item.isGiftCard && <span className="text-xs font-bold uppercase text-amber-600">{t("basket.maxStock")}</span>}
                      </div>
                    </div>
                    <button
                      onClick={() => setBasket(basket.filter((b: any) => b.id !== item.id))}
                      aria-label={t("action.remove")}
                      className="text-gray-500 hover:text-red-500 transition p-3"
                    >
                      <X size={16} />
                    </button>
                  </div>
                  );
                })
              )}
            </div>

            {basket.length > 0 && (
              <div className="border-t border-gray-100 p-6 bg-gray-50 space-y-4">
                {!basket.every((item) => item.isGiftCard || item.kind === "gift_card") && <div className="rounded-xl border bg-white p-4"><p className="mb-3 text-xs font-bold uppercase tracking-wider text-gray-500">{t("basket.fulfilment")}</p><div className="flex gap-2">{activeData.shippingSettings?.collectionEnabled && <button type="button" onClick={() => setFulfillmentChoice("collection")} className={`rounded-lg border px-3 py-2 text-sm font-bold ${fulfillmentChoice === "collection" ? "bg-black text-white" : "bg-white"}`}>{t("basket.collection")}</button>}{activeData.shippingSettings?.shippingEnabled && <button type="button" onClick={() => setFulfillmentChoice("shipping")} className={`rounded-lg border px-3 py-2 text-sm font-bold ${fulfillmentChoice === "shipping" ? "bg-black text-white" : "bg-white"}`}>{t("basket.shipping")}</button>}</div>{fulfillmentChoice === "shipping" && <div className="mt-4 grid gap-2"><input aria-label={t("basket.recipientName")} placeholder={t("basket.fullName")} value={shippingAddress.name} onChange={(event) => setShippingAddress({ ...shippingAddress, name: event.target.value })} className="control"/><input aria-label={t("basket.addressLine")} placeholder={t("basket.addressLine")} value={shippingAddress.line1} onChange={(event) => setShippingAddress({ ...shippingAddress, line1: event.target.value })} className="control"/><div className="grid grid-cols-2 gap-2"><input aria-label={t("basket.city")} placeholder={t("basket.city")} value={shippingAddress.city} onChange={(event) => setShippingAddress({ ...shippingAddress, city: event.target.value })} className="control"/><div><input aria-label={t("basket.postcode")} placeholder={t("basket.postcode")} autoComplete="postal-code" value={shippingAddress.postcode} onChange={(event) => { setShippingAddress({ ...shippingAddress, postcode: event.target.value }); setShippingPostcodeError(""); }} aria-invalid={Boolean(shippingPostcodeError) || undefined} aria-describedby={shippingPostcodeError ? "shipping-postcode-error" : undefined} className="control w-full"/><FieldError id="shipping-postcode-error" message={shippingPostcodeError} /></div></div><select aria-label={t("basket.shippingCountry")} value={shippingAddress.country} onChange={(event) => setShippingAddress({ ...shippingAddress, country: event.target.value })} className="control">{(activeData.shippingSettings?.supportedCountries || ["GB"]).map((country: string) => <option key={country} value={country}>{country === "TR" ? "Türkiye" : "United Kingdom"}</option>)}</select></div>}</div>}
                <div className="flex gap-2 mb-4">
                  <input 
                    type="text" 
                    placeholder={t("basket.discountCode")}
                    value={discountCodeInput}
                    onChange={e => setDiscountCodeInput(e.target.value)}
                    className="flex-1 px-4 py-3 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-accent"
                  />
                  <button
                    onClick={handleApplyDiscount}
                    className="bg-gray-200 text-gray-700 px-4 rounded-xl font-semibold text-sm transition btn-hover"
                  >
                    {t("basket.apply")}
                  </button>
                </div>

                <div className="flex gap-2 mb-4">
                  <input 
                    type="text" 
                    placeholder={t("basket.giftCardNumber")}
                    value={giftCardInput}
                    onChange={e => setGiftCardInput(e.target.value)}
                    className="flex-1 px-4 py-3 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-accent"
                  />
                  <button
                    onClick={handleApplyGiftCard}
                    className="bg-gray-200 text-gray-700 px-4 rounded-xl font-semibold text-sm transition btn-hover"
                  >
                    {t("basket.apply")}
                  </button>
                </div>

                {/* Loyalty Card */}
                <div className="mb-6">
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">{t("basket.loyaltyCard")}</p>
                  {appliedLoyalty ? (
                    <div className="flex items-center justify-between p-2 bg-accent/10 border border-accent/30 rounded-lg">
                      <span className="text-sm text-accent-ink font-medium">{t("basket.loyaltyRedeemed", { points: appliedLoyalty.points, amount: moneyExact(appliedLoyalty.points / 100) })}</span>
                      <button onClick={() => setAppliedLoyalty(null)} className="text-xs text-gray-500 hover:text-gray-700">{t("action.remove")}</button>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <input
                        value={loyaltyCardInput}
                        onChange={e => setLoyaltyCardInput(e.target.value.toUpperCase())}
                        placeholder={t("basket.loyaltyCardNumber")}
                        className="flex-1 px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-accent"
                      />
                      <button onClick={handleApplyLoyalty} className="px-3 py-2 bg-black text-white rounded-lg text-sm font-semibold transition btn-hover">{t("basket.apply")}</button>
                    </div>
                  )}
                </div>
                {benefitError && <p role="alert" className="-mt-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">{benefitError}</p>}

                <div className="space-y-2 text-sm text-gray-600">
                  <div className="flex justify-between">
                    <span>{t("basket.subtotal")}</span>
                    <span>{moneyExact(basketSubtotal)}</span>
                  </div>
                  {quote && fulfillment === "shipping" && <div className="flex justify-between"><span>{t("basket.shipping")}</span><span>{moneyExact(quote.shippingMinor / 100)}</span></div>}
                {benefit && <button className="underline" onClick={() => { setAppliedDiscount(null); setAppliedGiftCard(null); setAppliedLoyalty(null); setBenefitError(""); }}>{locale === "tr" ? "İndirimi kaldır" : "Remove applied benefit"}</button>}
                {appliedDiscount && (
                    <div className="flex justify-between text-green-600 font-medium">
                      <span>{t("basket.discountLine", { code: appliedDiscount.code })}</span>
                      <span>-{moneyExact(discountValue)}</span>
                    </div>
                  )}
                  {appliedGiftCard && (
                    <div className="flex justify-between text-accent-ink font-medium">
                      <span>{t("basket.giftCardLine", { code: appliedGiftCard.code })}</span>
                      <span>-{moneyExact(giftCardDeduction)}</span>
                    </div>
                  )}
                  {appliedLoyalty && (
                    <div className="flex justify-between text-accent-ink font-medium">
                      <span>{t("basket.loyaltyLine", { code: appliedLoyalty.cardNumber })}</span>
                      <span>-{moneyExact(loyaltyDeduction)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-lg text-gray-900 pt-2 border-t border-gray-200">
                    <span className="font-semibold">{t("basket.total")}</span>
                    <span>{quote ? moneyExact(basketGrandTotal) : "—"}</span>
                  </div>
                </div>

                {/* Deposit T&C */}
                {requiresDepositAcceptance && (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm">
                    <div className="flex items-start gap-3">
                      <input
                        id="deposit-terms"
                        type="checkbox"
                        checked={depositTermsAccepted}
                        onChange={e => setDepositTermsAccepted(e.target.checked)}
                        className="mt-0.5 w-4 h-4 accent-amber-600 cursor-pointer flex-shrink-0"
                      />
                      <label htmlFor="deposit-terms" className="text-amber-800 font-medium cursor-pointer leading-snug">
                        {t("basket.depositTerms")}
                        {' '}
                        <button
                          type="button"
                          onClick={() => setDepositTermsExpanded(v => !v)}
                          className="text-amber-600 underline text-xs font-semibold"
                        >
                          {depositTermsExpanded ? t("basket.hideTerms") : t("basket.viewTerms")}
                        </button>
                      </label>
                    </div>
                    {depositTermsExpanded && (
                      <div className="mt-3 pt-3 border-t border-amber-200 text-xs text-amber-700 space-y-1">
                        {servicesWithDeposit.map((svc: any, i: number) => (
                          <p key={i}><strong>{svc.name}:</strong> {svc.depositTerms}</p>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {current?.error && <p role="alert">{current.error} <button className="underline" onClick={() => {setQuoteState(null); setRetryQuote(n => n + 1);}}>{locale === "tr" ? "Tekrar dene" : "Retry"}</button></p>}
                {checkoutError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{checkoutError}</p>}
                <button 
                  onClick={handleCheckout}
                  disabled={checkingOut || (!quote && !current?.guest) || (requiresDepositAcceptance && !depositTermsAccepted)}
                  className="w-full bg-ink text-white py-4 rounded font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition flex justify-center items-center gap-2 btn-hover"
                >
                  {current?.guest ? (locale === "tr" ? "Ödeme için giriş yap" : "Sign in to check out") : t("basket.checkout")}
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {/* Checkout Success Modal (For Gift Cards and Regular Checkout) */}
      {isCheckoutSuccess && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="p-8 text-center bg-green-50 border-b border-green-100">
              <div className="w-16 h-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto mb-4">
                <CheckCircle2 size={32} />
              </div>
              <h3 className="text-2xl font-bold font-playfair text-green-800">{t("orderModal.title")}</h3>
              <p className="text-green-700 text-sm mt-2">{t("orderModal.thanks")}</p>
            </div>
            
            <div className="p-6 overflow-y-auto max-h-[60vh]">
              {generatedGiftCodes.length > 0 && (
                <div className="mb-8">
                  <h4 className="font-bold text-gray-800 mb-3 text-lg">{t("orderModal.giftCodes")}</h4>
                  <p className="text-sm text-gray-500 mb-4">{t("orderModal.giftCodesBody")}</p>
                  
                  <div className="space-y-4">
                    {generatedGiftCodes.map((code, idx) => (
                      <div key={idx} className="bg-gray-50 border border-gray-200 p-4 rounded-xl flex items-center justify-between">
                        <span className="font-mono text-2xl font-bold text-accent-ink tracking-[0.2em]">{code}</span>
                      </div>
                    ))}
                  </div>

                  <div className="mt-8 space-y-6">
                    <div className="border border-gray-200 rounded-2xl p-5">
                      <h5 className="font-bold text-sm mb-3 text-gray-700">{t("orderModal.giftToFriend")}</h5>
                      {emailSent ? (
                        <div className="text-green-600 text-sm font-semibold flex items-center gap-2">
                          <CheckCircle2 size={16} /> {t("orderModal.sent")}
                        </div>
                      ) : (
                        <div className="flex gap-2">
                          <input
                            type="email"
                            placeholder={t("orderModal.recipientEmail")}
                            value={recipientEmail}
                            onChange={(e) => setRecipientEmail(e.target.value)}
                            className="flex-1 px-3 py-2 border rounded-lg text-sm focus:border-accent focus:outline-none"
                          />
                          <button 
                            onClick={() => setEmailSent(true)}
                            className="bg-gray-800 text-white px-4 py-2 rounded-lg text-sm font-semibold transition btn-hover"
                          >
                            {t("orderModal.send")}
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="border border-gray-200 rounded-2xl p-5">
                      <h5 className="font-bold text-sm mb-3 text-gray-700">{t("orderModal.assignProfile")}</h5>
                      {assignedProfile ? (
                        <div className="text-green-600 text-sm font-semibold flex items-center gap-2">
                          <CheckCircle2 size={16} /> {t("orderModal.assigned")}
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <input
                            type="text"
                            placeholder={t("orderModal.yourName")}
                            value={profileName}
                            onChange={(e) => setProfileName(e.target.value)}
                            className="w-full px-3 py-2 border rounded-lg text-sm focus:border-accent focus:outline-none"
                          />
                          <input
                            type="email"
                            placeholder={t("orderModal.yourEmail")}
                            value={profileEmail}
                            onChange={(e) => setProfileEmail(e.target.value)}
                            className="w-full px-3 py-2 border rounded-lg text-sm focus:border-accent focus:outline-none"
                          />
                          <button 
                            onClick={() => {
                              // Register the user to context
                              const existingClient = (clients as any[]).find((c: any) => c.email === profileEmail);
                              let clientId = existingClient?.id;
                              
                              if (!existingClient && profileName && profileEmail) {
                                const newClient = {
                                  id: Math.random().toString(),
                                  name: profileName,
                                  email: profileEmail,
                                  phone: "",
                                  totalSpent: 0,
                                  lastVisit: "-",
                                  appointments: [],
                                  notes: "",
                                  status: "Active",
                                  avatar: "",
                                  history: []
                                };
                                setClients([...clients, newClient]);
                                clientId = newClient.id;
                              }

                              // Add purchase history to client if possible
                              if (clientId) {
                                const purchaseDesc = basket.map(b => b.name).join(", ");
                                
                                const updatedClients = (clients as any[]).map((c: any) => {
                                  if (c.id === clientId) {
                                    return {
                                      ...c,
                                      totalSpent: c.totalSpent + basketTotal,
                                      history: [
                                        { id: Math.random().toString(), date: new Date().toISOString().split('T')[0], description: `Online Order: ${purchaseDesc}`, amount: basketTotal },
                                        ...(c.history || [])
                                      ]
                                    };
                                  }
                                  return c;
                                });
                                setClients(updatedClients);
                                
                                // Update the gift card owner and assignedToClientId if any
                                if (generatedGiftCodes.length > 0) {
                                  setGiftCards(giftCards.map((gc: any) => {
                                    if (generatedGiftCodes.includes(gc.code)) {
                                      return { ...gc, ownerEmail: profileEmail, assignedToClientId: clientId?.toString() };
                                    }
                                    return gc;
                                  }));
                                }
                                
                                // Record discount code usage
                                if (appliedDiscount) {
                                  setDiscountCodes(discountCodes.map((dc: any) => {
                                    if (dc.code === appliedDiscount.code) {
                                      return {
                                        ...dc,
                                        usageHistory: [
                                          ...(dc.usageHistory || []),
                                          { 
                                            id: Math.random().toString(), 
                                            date: new Date().toISOString().split('T')[0], 
                                            clientName: profileName, 
                                            purchaseDescription: purchaseDesc, 
                                            amountSaved: discountValue 
                                          }
                                        ]
                                      };
                                    }
                                    return dc;
                                  }));
                                }
                              }
                              
                              setAssignedProfile(true);
                            }}
                            className="w-full min-h-[44px] bg-ink text-white py-2 rounded text-sm font-semibold transition btn-hover"
                          >
                            {t("orderModal.saveToProfile")}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
              
              {!generatedGiftCodes.length && (
                <div className="text-center py-6 text-gray-600">
                  {t("orderModal.physicalItems")}
                </div>
              )}
            </div>

            <div className="p-4 bg-gray-50 border-t border-gray-100 flex justify-center">
              <button 
                onClick={() => setIsCheckoutSuccess(false)}
                className="text-gray-500 font-semibold text-sm hover:text-gray-800 transition"
              >
                {t("orderModal.close")}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
