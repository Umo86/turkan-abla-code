"use client";

import React, { createContext, useCallback, useContext, useRef, useState, useEffect, ReactNode } from "react";
import { chosenPrimaryCategory } from "@/lib/businessCategory";
import { ownerTakesAppointments as ownerBookableFrom } from "@/lib/bookableTeam";
import { fetchSubcollection } from "@/lib/businessData";
import { shouldLoadBusinessData } from "@/lib/businessDataLoad";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { createClient } from "@/utils/supabase/client";
import type { OffPeakDiscountRule } from "@/lib/offPeakDiscounts";
import { giftCardHistoryLines } from "@/lib/giftCards";
import { sanitizeDepositConfig } from "@/lib/deposits";
import { resolveOwnerName } from "@/lib/ownerName";
import { observeAccount, onAccountReset } from "@/lib/accountScope";
import { canonicalServiceCategories, canonicalServiceCategory, serviceCategories } from "@/lib/constants";
import { currencyForCountry, currencySymbol as symbolFor, normalizeCountry, normalizeCurrency, type CurrencySymbol, type SupportedCurrency } from "@/lib/markets";

export type StaffHours = { day: string; open: string; close: string; isWorking: boolean };
export type StaffService = {
  id: string;
  name: string;
  price: number;
  duration: number;
  category?: string;
  depositType?: 'none' | 'fixed' | 'percentage';
  depositAmount?: number;
  depositTerms?: string;
};

export interface Staff {
  id: number | string;
  name: string;
  email?: string;
  phone?: string;
  role: string;
  status?: string;
  avatar?: string;
  bio?: string;
  hideFromProfile?: boolean;
  dob?: string;
  address?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  services: StaffService[];
  hours: StaffHours[];
  /** "business": follows the business's opening hours (default for new staff);
   * "custom": the hours above are their own (QA H1). */
  hoursMode?: "business" | "custom";
  /** Seat created (invite sent) - ISO timestamp from business_seats. */
  invitedAt?: string | null;
  /** Did the invitation email go out? null when unknown (older invites). */
  inviteEmailStatus?: "sent" | "failed" | null;
  /** Invite accepted / account activated - ISO timestamp. */
  joinedAt?: string | null;
  /** Last Supabase sign-in - ISO timestamp, null when never logged in. */
  lastSignInAt?: string | null;
}

export interface Product {
  id: string | number;
  name: string;
  description?: string;
  sku?: string;
  /** Units on hand (the raw stock column, not availability). */
  quantity?: number | string;
  /** Units held by in-flight checkouts; available = quantity - stockReserved. */
  stockReserved?: number;
  price: number;
  isOnOffer: boolean;
  offerPrice: number;
  image: string;
  isGiftCard?: boolean;
  active?: boolean;
}

export interface DiscountUsage {
  id: string;
  date: string;
  clientName: string;
  purchaseDescription: string;
  amountSaved: number;
}

export interface DiscountCode {
  id: string | number;
  code: string;
  type: "percentage" | "fixed";
  /** Percent (0-100) for percentage codes; POUNDS (major units) for fixed. */
  value: number;
  status?: "Active" | "Paused" | "Cancelled";
  usageHistory?: DiscountUsage[];
  /** Major units; 0 = no minimum. */
  minimumSpend?: number;
  expiresAt?: number | null;
  maximumUses?: number | null;
  perCustomerLimit?: number | null;
  /** Empty arrays = applies to every product / every service. */
  eligibleProductIds?: string[];
  eligibleServiceIds?: string[];
  /** Exclude list: staff who don't accept this code. */
  excludedStaffIds?: string[];
  usedCount?: number;
}

export interface Transaction {
  id: string;
  date: string;
  description: string;
  amount: number;
}

export interface GiftCard {
  id: string | number;
  code: string;
  initialValue: number;
  balance: number;
  ownerEmail: string | null;
  assignedToClientId?: string | null;
  status?: "Active" | "Paused" | "Cancelled";
  history: Transaction[];
  /** Currency of the card itself. */
  currency?: string;
  /** Bought in the shop (has an order): suspending it needs a refund first. */
  paidOrderId?: string | null;
  /** Stored status: active | suspended | redeemed | expired. */
  rawStatus?: string;
  recipientName?: string;
}

export interface LoyaltyCard {
  id: string | number;
  cardNumber: string;         // the card number customers enter
  ownerEmail: string | null;
  ownerName?: string | null;
  pointsBalance: number;      // current points
  pointsEarned: number;       // lifetime total earned
  status?: 'Active' | 'Suspended';
  history: Transaction[];     // reuse Transaction type
}

export interface Client {
  id: string | number;
  name: string;
  email: string;
  phone: string;
  avatar: string;
  status: string;
  lastVisit: string;
  totalSpent: number;
  /** Exact lifetime spend in minor units; null on legacy rows (QA C4). */
  totalSpentMinor?: number | null;
  history: Transaction[];
  // Added properties for ClientsManager
  source?: string;
  createdAt?: string;
  birthday?: string | null;
  loyaltyPoints?: number;
  vipTier?: string;
  noShowRate?: string;
  notes?: string;
  appointments?: any[];
  products?: any[];
  reviews?: any[];
  // Real outcome counters, written by recordClientOutcome() (src/lib/bookings.ts)
  // when the business marks a booking completed/cancelled/no-show.
  visitCount?: number;
  cancelCount?: number;
  noShowCount?: number;
  // Phase 4 CRM depth
  tags?: string[];
  referredBy?: string;
  marketingConsent?: boolean;
  marketingConsentAt?: string | null;
  allergies?: string;
  patchTestDate?: string | null;
}

export type CatalogueService = {
  id: string;
  category: string;
  name: string;
  durationMinutes: number;
  priceMinor: number;
  currency: SupportedCurrency;
  deliveryModes: string[];
  leadTimeHours: number;
  active: boolean;
  staffIds: string[];
  deposit: import("@/lib/deposits").DepositConfig;
  /** "This service is free" (QA H5). */
  free?: boolean;
};

export interface BusinessPublicProfile {
  primaryCategory: string;
  /** The owner's own words for what they do, when the type is "Other". */
  otherCategory?: string;
  secondaryCategories: string[];
  address: string;
  phone: string;
  website: string;
  description: string;
  headerImage: string;
  logo?: string;
  hours: { day: string; open: string; close: string; isClosed: boolean }[];
  socials: { platform: string; url: string; isCustom: boolean; customName: string }[];
  offPeakDiscounts?: OffPeakDiscountRule[];
}

export interface BusinessOwnerInfo {
  firstName: string;
  lastName: string;
  email: string;
  mobile: string;
}

export interface OfferLineItem {
  name: string;
  price: number;
}

export interface SpecialOffer {
  id: string;
  businessId: string;
  businessName: string;
  title: string;
  description: string;
  originalPrice: number;
  discountedPrice: number;
  expiresAt: string; // ISO String
  quantity?: number | null; // null/undefined = unlimited
  sold?: number;
  offerType?: "services" | "giftcard" | "package"; // defaults to "services" for offers created before this field existed
  services?: OfferLineItem[]; // bundled services when offerType === "services" - originalPrice is their sum
  giftCardValue?: number | null; // face value when offerType === "giftcard" - originalPrice equals this
  isFlashSale?: boolean; // business-flagged as a short-window, urgency-driven deal
  sessionCount?: number | null; // number of sessions in the package when offerType === "package"
  imageUrl?: string; // Supabase Storage URL for the offer photo shown on /offers
  // Lifecycle: created 'active' for the plan's run length. Server-written only.
  // 'pending_payment' is LEGACY - offers left unpublished by the abolished £7
  // listing fee - and the offers tab publishes those free of charge.
  status?: "pending_payment" | "active" | "archived" | "expired";
  // Paid promotion. Granted only by the Stripe webhook / confirm fallback via
  // the service role - RLS blocks the owning business from writing these.
  boostedAt?: number;
  boostedUntil?: number;
  boostSessionId?: string;
}

export interface BusinessContextType {
  staff: Staff[];
  setStaff: React.Dispatch<React.SetStateAction<Staff[]>>;
  products: Product[];
  setProducts: React.Dispatch<React.SetStateAction<Product[]>>;
  discountCodes: DiscountCode[];
  setDiscountCodes: React.Dispatch<React.SetStateAction<DiscountCode[]>>;
  giftCards: GiftCard[];
  setGiftCards: React.Dispatch<React.SetStateAction<GiftCard[]>>;
  specialOffers: SpecialOffer[];
  setSpecialOffers: React.Dispatch<React.SetStateAction<SpecialOffer[]>>;
  clients: Client[];
  setClients: React.Dispatch<React.SetStateAction<Client[]>>;
  businessName: string;
  setBusinessName: (val: string) => void;
  publicProfile: BusinessPublicProfile;
  setPublicProfile: React.Dispatch<React.SetStateAction<BusinessPublicProfile>>;
  ownerInfo: BusinessOwnerInfo;
  setOwnerInfo: React.Dispatch<React.SetStateAction<BusinessOwnerInfo>>;
  globalCategories: string[];
  setGlobalCategories: React.Dispatch<React.SetStateAction<string[]>>;
  loyaltyCards: LoyaltyCard[];
  setLoyaltyCards: React.Dispatch<React.SetStateAction<LoyaltyCard[]>>;
  defaultDepositTerms: string;
  setDefaultDepositTerms: React.Dispatch<React.SetStateAction<string>>;
  rescheduleDaysAllowed: number;
  setRescheduleDaysAllowed: React.Dispatch<React.SetStateAction<number>>;
  services: CatalogueService[];
  setServices: React.Dispatch<React.SetStateAction<CatalogueService[]>>;
  /** ISO country - GB, TR or an EU/EEA code (src/lib/markets.ts). */
  country: string;
  currency: SupportedCurrency;
  currencySymbol: CurrencySymbol;
  /** The owner said they have no team - stops the setup checklist nagging. */
  soloOperator: boolean;
  setSoloOperator: React.Dispatch<React.SetStateAction<boolean>>;
  /** "I take appointments myself" (businesses.settings, default true, QA H1). */
  ownerTakesAppointments: boolean;
  setOwnerTakesAppointments: React.Dispatch<React.SetStateAction<boolean>>;
  /** Setup-checklist steps the owner dismissed with "Not now" (businesses.settings). */
  dismissedSetupSteps: string[];
  setDismissedSetupSteps: React.Dispatch<React.SetStateAction<string[]>>;
  /** False until the business row has been read, so nothing judges an empty
   * dashboard as "setup incomplete" while it is still loading. */
  businessDataLoaded: boolean;
  /** Is the public page live (published, not rejected/suspended)? */
  listingLive: boolean;
  /** Set by the Go live action so every card (Today, links) switches to the
   * live wording at once, without a reload (r54 E3). */
  setListingLive: (live: boolean) => void;
  /** Load this user's business data if it is not loaded yet (see provider). */
  ensureBusinessData: (userId: string, options?: { force?: boolean }) => void;
  /** Start a fresh load, superseding one that may be stuck. */
  reloadBusinessData: (userId: string) => void;
}

/** Street line plus town and postcode, without repeating what it already has. */
function fullAddress(street: string, city: unknown, postcode: unknown): string {
  const parts = [street.trim()];
  for (const value of [city, postcode]) {
    const text = typeof value === "string" ? value.trim() : "";
    if (text && !parts.join(" ").toLowerCase().includes(text.toLowerCase())) parts.push(text);
  }
  return parts.filter(Boolean).join(", ");
}

/** The account-free starting values: what the dashboard shows before (and
 * between) accounts. resetAccountState() puts every field back to these. */
export function emptyPublicProfile(): BusinessPublicProfile {
  return {
    primaryCategory: "",
    secondaryCategories: [],
    address: "",
    phone: "",
    website: "",
    description: "",
    headerImage: "",
    hours: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((day) => ({ day, open: "09:00", close: "17:00", isClosed: true })),
    socials: [],
    offPeakDiscounts: [],
  };
}

export function emptyOwnerInfo(): BusinessOwnerInfo {
  return { firstName: "", lastName: "", email: "", mobile: "" };
}

function defaultGlobalCategories(): string[] {
  return serviceCategories.filter((category) => category !== "Other");
}

const BusinessContext = createContext<BusinessContextType | undefined>(undefined);

export function BusinessProvider({ children }: { children: ReactNode }) {
  const [businessName, setBusinessName] = useState("");
  const [soloOperator, setSoloOperator] = useState(false);
  const [ownerTakesAppointments, setOwnerTakesAppointments] = useState(true);
  const [dismissedSetupSteps, setDismissedSetupSteps] = useState<string[]>([]);
  const [businessDataLoaded, setBusinessDataLoaded] = useState(false);
  const [country, setCountry] = useState<string>("GB");
  const [listingLive, setListingLive] = useState(false);
  const [services, setServices] = useState<CatalogueService[]>([]);

  // The SAME list onboarding and the service catalogue use (constants.ts),
  // minus "Other", which the profile editor offers as its own option. This
  // used to be a second, hand-typed list with different spellings ("Lashes
  // and Brows"), so a category picked in onboarding never showed as selected.
  const [globalCategories, setGlobalCategories] = useState<string[]>(defaultGlobalCategories);

  const [publicProfile, setPublicProfile] = useState<BusinessPublicProfile>(emptyPublicProfile);

  const [ownerInfo, setOwnerInfo] = useState<BusinessOwnerInfo>(emptyOwnerInfo);

  const [specialOffers, setSpecialOffers] = useState<SpecialOffer[]>([]);

  const [staff, setStaff] = useState<Staff[]>([]);

  const [products, setProducts] = useState<Product[]>([]);

  const [discountCodes, setDiscountCodes] = useState<DiscountCode[]>([]);

  const [giftCards, setGiftCards] = useState<GiftCard[]>([]);

  const [clients, setClients] = useState<Client[]>([]);

  const [loyaltyCards, setLoyaltyCards] = useState<LoyaltyCard[]>([]);
  const [defaultDepositTerms, setDefaultDepositTerms] = useState('');
  // No hidden default (r54 E8): the editor shows the enforced number it reads
  // from the row (cancellationNoticeDays) and sends it only when changed.
  const [rescheduleDaysAllowed, setRescheduleDaysAllowed] = useState(0);

  // Supabase access token. Every one of these routes verifies its bearer token
  // with requireServerUser/requireServerRole, which check a Supabase JWT - a
  // Firebase ID token is rejected, so this previously failed for every fetch.
  const apiGet = async (path: string) => {
    const token = await getSupabaseAccessToken();
    if (!token) throw new Error("Please sign in again.");
    const response = await fetch(path, { headers: { Authorization: `Bearer ${token}` } });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not load business data.");
    return result;
  };
  /**
   * Loads everything the business dashboard renders.
   *
   * WAS: gated on `onAuthStateChanged(auth, ...)` and a Firestore
   * `users/{uid}` document. There is no Firebase session on this branch, so the
   * callback never fired - which meant not just a missing business name, but an
   * entirely empty dashboard: no staff, no services, no offers, no products, no
   * discount codes, no gift cards. Every one of those fetches was nested inside
   * the Firestore branch even though they had already been ported to Supabase
   * API routes.
   *
   * NOW: Supabase auth drives it, and the identity/profile fields come from the
   * business's own `public.businesses` row (RLS "businesses owner read" covers
   * this; migration 0008 only revoked anon).
   */
  //
  // r27 (live test): this provider lives in the ROOT layout, so it is mounted
  // once per page load, usually before anyone has signed in (the sign-up
  // wizard, the sign-in page). It used to load only from getSession() at mount
  // and from onAuthStateChange - and Neon's auth adapter never reports a
  // sign-in made in the SAME tab to onAuthStateChange (its broadcast listener
  // skips messages from its own tab), so after the wizard or a sign-in by code
  // the client-side navigation to /dashboard found businessDataLoaded false
  // for ever. The dashboard now asks for the data itself
  // (ensureBusinessData), and every load carries a generation number so a
  // retry can take over from a request that never answered.
  const generationRef = useRef(0);
  const inFlightRef = useRef<{ userId: string; generation: number } | null>(null);
  const loadedForRef = useRef<{ userId: string; hadBusiness: boolean } | null>(null);
  // r28: the account whose data the state above holds (null: none). Signing
  // out of one business and into another in the same tab used to keep every
  // field the second account lacks - its name, logo, settings - from the
  // first. Now everything goes back to empty BEFORE another account's data
  // is applied, and on sign-out.
  const appliedAccountRef = useRef<string | null>(null);

  /** Every piece of account state back to its account-free start. */
  const resetAccountState = () => {
    // Answers still on their way for the previous account are ignored.
    generationRef.current += 1;
    inFlightRef.current = null;
    loadedForRef.current = null;
    appliedAccountRef.current = null;
    setBusinessName("");
    setSoloOperator(false);
    setOwnerTakesAppointments(true);
    setDismissedSetupSteps([]);
    setBusinessDataLoaded(false);
    setCountry("GB");
    setListingLive(false);
    setServices([]);
    setGlobalCategories(defaultGlobalCategories());
    setPublicProfile(emptyPublicProfile());
    setOwnerInfo(emptyOwnerInfo());
    setSpecialOffers([]);
    setStaff([]);
    setProducts([]);
    setDiscountCodes([]);
    setGiftCards([]);
    setClients([]);
    setLoyaltyCards([]);
    setDefaultDepositTerms("");
    setRescheduleDaysAllowed(0);
  };

  const load = async (userId: string) => {
        const supabase = createClient();
        observeAccount(userId);
        if (appliedAccountRef.current !== null && appliedAccountRef.current !== userId) resetAccountState();
        appliedAccountRef.current = userId;
        const generation = ++generationRef.current;
        // Only the newest load may write state; an older one still waiting on
        // a hung request is ignored when it finally answers.
        const live = () => generationRef.current === generation;
        inFlightRef.current = { userId, generation };
        if (loadedForRef.current?.userId !== userId) setBusinessDataLoaded(false);
        let hadBusiness = false;
        // r28: the dashboard waited ~6 s for eight requests made one after
        // another. Now the business row and the owner's profile are read
        // together, then every business request starts at once; each part is
        // applied as its answer arrives (still only by the newest load -
        // live()), and the dashboard counts as loaded once the business row,
        // owner, team and services are in.
        // A request is marked handled at once so one that fails before it is
        // awaited is not an unhandled rejection; awaiting it still throws.
        const early = <T,>(request: Promise<T>): Promise<T> => {
          request.catch(() => undefined);
          return request;
        };
        let markedLoaded = false;
        const markLoaded = () => {
          if (markedLoaded || !live()) return;
          markedLoaded = true;
          inFlightRef.current = null;
          loadedForRef.current = { userId, hadBusiness };
          setBusinessDataLoaded(true);
        };
        try {
          const businessRequest = early(Promise.resolve(supabase.from("businesses").select("*").eq("id", userId).maybeSingle()));
          const { data: business } = await businessRequest;
          if (!live()) return;
          hadBusiness = Boolean(business);
          if (business) {
            // Only a business owner's profile is read (final check r28: it
            // was read beside the business row, so every signed-in customer
            // paid a second request for data nothing used). It starts with
            // the team and services, which the dashboard waits for anyway.
            const profileRequest = early(Promise.resolve(supabase.from("profiles").select("display_name, email, phone_number, extra").eq("id", userId).maybeSingle()));
            // Only a business has these (a customer's tab never asks).
            const staffRequest = early(apiGet("/api/staff"));
            const servicesRequest = early(apiGet("/api/services"));
            const offersRequest = early(apiGet("/api/business/offers"));
            const clientsRequest = early(fetchSubcollection<Client>(userId, "clients"));
            const productsRequest = early(apiGet("/api/products"));
            const promotionsRequest = early(apiGet("/api/promotions"));
            const giftCardsRequest = early(apiGet("/api/gift-cards"));
            const extra = (business.extra && typeof business.extra === "object" ? business.extra : {}) as Record<string, unknown>;
            const settings = (business.settings && typeof business.settings === "object" ? business.settings : {}) as Record<string, unknown>;
            const matching = (business.matching_profile && typeof business.matching_profile === "object" ? business.matching_profile : {}) as Record<string, unknown>;
            {
              if (business.business_name) setBusinessName(String(business.business_name));
              setSoloOperator(settings.soloOperator === true);
              setOwnerTakesAppointments(ownerBookableFrom(settings));
              setListingLive(business.listing_status === "published" && !["rejected", "suspended"].includes(String(business.trust_state || "")));
              setDismissedSetupSteps(Array.isArray(settings.dismissedSetupSteps) ? (settings.dismissedSetupSteps as unknown[]).map(String) : []);
              // A custom category the owner typed earlier stays selectable.
              const storedCategories = canonicalServiceCategories([
                String(extra.primaryCategory || ""),
                chosenPrimaryCategory(extra),
                ...(Array.isArray(extra.secondaryCategories) ? (extra.secondaryCategories as unknown[]).map(String) : []),
              ]).filter((category) => category !== "Other");
              setGlobalCategories((prev) => [...prev, ...storedCategories.filter((category) => !prev.includes(category))]);
              // Presentation fields live in businesses.extra (written by
              // PATCH /api/account/business-profile); `settings` is kept as a
              // fallback for rows written before that route existed.
              setPublicProfile(prev => ({
                ...prev,
                ...(business.logo ? { logo: String(business.logo) } : {}),
                // The owner's choice, not the cheapest service's category (QA H4).
                ...(extra.primaryCategory || extra.ownerPrimaryCategory || Array.isArray(extra.signupCategories)
                  ? { primaryCategory: canonicalServiceCategory(chosenPrimaryCategory(extra)) }
                  : {}),
                otherCategory: typeof extra.otherCategory === "string" ? extra.otherCategory : "",
                ...(Array.isArray(extra.secondaryCategories)
                  ? { secondaryCategories: canonicalServiceCategories((extra.secondaryCategories as unknown[]).map(String)).slice(0, 3) }
                  : {}),
                // "Full address": onboarding stored the street line apart from
                // the town and postcode, so the editor showed only "1 Test
                // Street". Add the parts it lacks.
                ...(extra.businessAddress ? { address: fullAddress(String(extra.businessAddress), matching.city, matching.postcode) } : {}),
                ...(business.business_phone ? { phone: String(business.business_phone) } : {}),
                ...(extra.website || settings.website ? { website: String(extra.website || settings.website) } : {}),
                ...(extra.description || settings.description ? { description: String(extra.description || settings.description) } : {}),
                ...(business.header_image ? { headerImage: String(business.header_image) } : {}),
                ...(Array.isArray(business.hours) && business.hours.length > 0 ? { hours: business.hours } : {}),
                ...(Array.isArray(extra.socials) ? { socials: extra.socials as BusinessPublicProfile["socials"] }
                  : Array.isArray(settings.socials) ? { socials: settings.socials as BusinessPublicProfile["socials"] } : {}),
                ...(Array.isArray(extra.offPeakDiscounts) ? { offPeakDiscounts: extra.offPeakDiscounts as OffPeakDiscountRule[] }
                  : Array.isArray(settings.offPeakDiscounts) ? { offPeakDiscounts: settings.offPeakDiscounts as OffPeakDiscountRule[] } : {}),
              }));
              const { data: profile } = await profileRequest;
              if (!live()) return;
              if (profile) {
                const profileExtra = (profile.extra && typeof profile.extra === "object" ? profile.extra : {}) as Record<string, unknown>;
                const names = resolveOwnerName({
                  savedFirst: extra.ownerFirstName,
                  savedLast: extra.ownerLastName,
                  signupFirst: profileExtra.firstName,
                  signupLast: profileExtra.lastName,
                  displayName: profile.display_name,
                });
                // The mobile saved from the profile editor, else the one given
                // at signup. It used to be hard-coded "" here, so a saved
                // number vanished on every reload.
                setOwnerInfo({
                  ...names,
                  email: String(profile.email || ""),
                  mobile: String(extra.ownerMobile || profile.phone_number || ""),
                });
              }
              setCountry(normalizeCountry(matching.country));

              // Fetch staff belonging to this business, then merge in the real
              // service catalogue (via /api/services) so the business calendar's
              // manual-booking service picker matches what /api/bookings
              // actually validates against - mirrors the same
              // centralServices-with-legacy-fallback merge /api/businesses does
              // for the public-facing profile.
              // Staff and services load INDEPENDENTLY. These used to be one
              // nested try, which meant a failed /api/staff call (e.g. the
              // business_seats migration not applied yet) silently wiped the
              // service catalogue too - and everything that reads it: the
              // calendar's service picker, the setup checklist, the works.
              let staffMembers: Staff[] = [];
              try {
                // Driven by `business_seats` server-side, so the team list matches
                // the seats being billed. The old Firestore `users where
                // businessId` query could not see anyone who joined through the
                // Supabase invite flow, which is now every team member.
                const staffResult = await staffRequest;
                if (!live()) return;
                staffMembers = (staffResult.staff || []).map((s: Record<string, unknown>) => ({
                  id: String(s.id),
                  name: String(s.name || "Staff"),
                  email: String(s.email || ""),
                  role: String(s.role || "Staff"),
                  status: String(s.status || "Active"),
                  avatar: String(s.avatar || ""),
                  bio: String(s.bio || ""),
                  hideFromProfile: s.hideFromProfile === true,
                  services: Array.isArray(s.services) ? (s.services as Staff["services"]) : [],
                  hours: Array.isArray(s.hours) ? (s.hours as Staff["hours"]) : [],
                  hoursMode: s.hoursMode === "custom" ? "custom" : "business",
                  invitedAt: typeof s.invitedAt === "string" ? s.invitedAt : null,
                  inviteEmailStatus: s.inviteEmailStatus === "sent" || s.inviteEmailStatus === "failed" ? s.inviteEmailStatus : null,
                  joinedAt: typeof s.joinedAt === "string" ? s.joinedAt : null,
                  lastSignInAt: typeof s.lastSignInAt === "string" ? s.lastSignInAt : null,
                }));
              } catch (err) {
                console.error("Error fetching staff:", err);
              }

              try {
                const servicesResult = await servicesRequest;
                if (!live()) return;
                const rawServices: CatalogueService[] = (servicesResult.services || []).map((s: Record<string, unknown>) => ({
                  id: String(s.id),
                  category: String(s.category || ""),
                  name: String(s.name || ""),
                  durationMinutes: Number(s.durationMinutes || 0),
                  priceMinor: Number(s.priceMinor || 0),
                  currency: normalizeCurrency(s.currency),
                  deliveryModes: Array.isArray(s.deliveryModes) ? (s.deliveryModes as string[]) : [],
                  leadTimeHours: Number(s.leadTimeHours || 0),
                  active: s.active !== false,
                  staffIds: Array.isArray(s.staffIds) ? (s.staffIds as string[]) : [],
                  deposit: sanitizeDepositConfig(s.deposit),
                }));
                setServices(rawServices);

                const centralServices = rawServices
                  .filter((s) => s.active)
                  .map((s) => ({ id: s.id, name: s.name, price: s.priceMinor / 100, duration: s.durationMinutes, category: s.category || undefined, staffIds: s.staffIds }));
                if (centralServices.length > 0) {
                  staffMembers.forEach((member) => {
                    const assigned = centralServices.filter(
                      (svc: { staffIds: string[] }) => svc.staffIds.length === 0 || svc.staffIds.includes(String(member.id))
                    );
                    if (assigned.length > 0) {
                      member.services = assigned.map(({ staffIds: _staffIds, ...svc }) => svc);
                    }
                  });
                }
              } catch (err) {
                console.error("Error fetching service catalogue:", err);
              }

              setStaff(staffMembers);
              // The header, checklist and overview can show now; the parts
              // below fill in as their answers arrive.
              markLoaded();
              
              // Each part is applied the moment its own answer arrives.
              const sections: Promise<void>[] = [];
              // Fetch special offers - Supabase now, the same store the public
              // offers page reads.
              sections.push((async () => {
                try {
                  const result = await offersRequest;
                  if (!live()) return;
                  setSpecialOffers((result.offers || []) as SpecialOffer[]);
                } catch (err) {
                  console.error("Error fetching special offers:", err);
                }
              })());

              // Owner-scoped CRM rows in public.clients, read via RLS.
              sections.push((async () => {
                try {
                  const loadedClients = await clientsRequest;
                  if (!live()) return;
                  setClients(loadedClients);
                } catch (err) {
                  console.error("Error fetching clients:", err);
                }
              })());
              sections.push((async () => {
                try {
                  const result = await productsRequest;
                  if (!live()) return;
                  setProducts((result.products || []).map((product: Record<string, unknown>) => ({
                    id: String(product.id),
                    name: String(product.name || ""),
                    description: String(product.description || ""),
                    sku: String(product.sku || ""),
                    quantity: Number(product.stock || 0),
                    stockReserved: Number(product.stockReserved || 0),
                    price: Number(product.priceMinor || 0) / 100,
                    // Offer fields are real now (persisted in products.extra) -
                    // this used to hardcode isOnOffer:false, so SALE state
                    // vanished on every reload.
                    isOnOffer: product.isOnOffer === true,
                    offerPrice: Number(product.offerPriceMinor || 0) / 100 || Number(product.priceMinor || 0) / 100,
                    image: Array.isArray(product.images) ? String(product.images[0] || "") : "",
                    isGiftCard: product.kind === "gift_card",
                    active: product.active !== false,
                  })));
                } catch (err) {
                  console.error("Error fetching products:", err);
                }
              })());
              sections.push((async () => {
                try {
                  const result = await promotionsRequest;
                  if (!live()) return;
                  setDiscountCodes((result.promotions || []).map((promotion: Record<string, unknown>) => ({
                    id: String(promotion.id),
                    code: String(promotion.code || ""),
                    type: promotion.type === "fixed" ? "fixed" : "percentage",
                    // The API stores fixed values in MINOR units; the UI speaks
                    // pounds. Converting here (and multiplying exactly once on
                    // save) is what fixed the old £5-shows-as-£500 bug.
                    value: promotion.type === "fixed" ? Number(promotion.value || 0) / 100 : Number(promotion.value || 0),
                    status: promotion.status === "active" ? "Active" : promotion.status === "paused" ? "Paused" : "Cancelled",
                    usageHistory: [],
                    minimumSpend: Number(promotion.minimumSpendMinor || 0) / 100,
                    expiresAt: promotion.expiresAt ? Number(promotion.expiresAt) : null,
                    maximumUses: promotion.maximumUses ? Number(promotion.maximumUses) : null,
                    perCustomerLimit: promotion.perCustomerLimit ? Number(promotion.perCustomerLimit) : null,
                    eligibleProductIds: Array.isArray(promotion.eligibleProductIds) ? (promotion.eligibleProductIds as string[]) : [],
                    eligibleServiceIds: Array.isArray(promotion.eligibleServiceIds) ? (promotion.eligibleServiceIds as string[]) : [],
                    excludedStaffIds: Array.isArray(promotion.excludedStaffIds) ? (promotion.excludedStaffIds as string[]) : [],
                    usedCount: Number(promotion.usedCount || 0),
                  })));
                } catch (err) {
                  console.error("Error fetching discount codes:", err);
                }
              })());
              sections.push((async () => {
                try {
                  const result = await giftCardsRequest;
                  if (!live()) return;
                  setGiftCards((result.giftCards || []).map((card: Record<string, unknown>) => giftCardFromApi(card)));
                } catch (err) {
                  console.error("Error fetching gift cards:", err);
                }
              })());
              await Promise.all(sections);
            }
          }
        } catch (error) {
          console.error("Error fetching business user data:", error);
        } finally {
          markLoaded();
        }
  };

  /**
   * Loads this user's business data unless it is already loaded (or loading)
   * for them. `force` reloads even then - the dashboard passes it on arrival
   * from the wizard (?welcome=1), whose last steps changed the data. A load
   * that found no business row yet (signed in on wizard step 1) never counts
   * as loaded.
   */
  // `load` only touches refs and state setters, so the first one is enough.
  const ensureBusinessData = useCallback((userId: string, options?: { force?: boolean }) => {
    const state = { inFlight: inFlightRef.current, currentGeneration: generationRef.current, loadedFor: loadedForRef.current };
    if (shouldLoadBusinessData(state, userId, options?.force === true)) void load(userId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Starts a fresh load whatever is in flight (the dashboard's retry). */
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reloadBusinessData = useCallback((userId: string) => { void load(userId); }, []);

  const subscribeToBusinessData = () => {
    const supabase = createClient();
    // getSession() covers the already-signed-in page load; onAuthStateChange
    // covers another tab signing in. Both funnel into the same loader, which
    // skips a load already done or running for that user.
    let cancelled = false;
    void supabase.auth.getSession().then(({ data }) => {
      if (!cancelled && data.session?.user) ensureBusinessData(data.session.user.id);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (cancelled) return;
      if (session?.user) ensureBusinessData(session.user.id);
      else if (event === "SIGNED_OUT") observeAccount(null);
    });
    // Sign-out, or another account signed in in this tab: empty everything
    // now, so nothing of the previous account is on screen while (or after)
    // the next one loads.
    const stopReset = onAccountReset(() => {
      if (!cancelled) resetAccountState();
    });
    return () => { cancelled = true; listener.subscription.unsubscribe(); stopReset(); };
  };



  useEffect(() => subscribeToBusinessData(), []);

  const currency = currencyForCountry(country);
  const currencySymbol = symbolFor(currency);

  return (
    <BusinessContext.Provider value={{
      staff, setStaff,
      products, setProducts,
      discountCodes, setDiscountCodes,
      giftCards, setGiftCards,
      specialOffers, setSpecialOffers,
      clients, setClients,
      businessName, setBusinessName,
      publicProfile, setPublicProfile,
      ownerInfo, setOwnerInfo,
      globalCategories, setGlobalCategories,
      loyaltyCards, setLoyaltyCards,
      defaultDepositTerms, setDefaultDepositTerms,
      rescheduleDaysAllowed, setRescheduleDaysAllowed,
      services, setServices,
      country, currency, currencySymbol,
      soloOperator, setSoloOperator,
      ownerTakesAppointments, setOwnerTakesAppointments,
      dismissedSetupSteps, setDismissedSetupSteps,
      businessDataLoaded,
      listingLive,
      setListingLive,
      ensureBusinessData,
      reloadBusinessData,
    }}>
      {children}
    </BusinessContext.Provider>
  );
}

/** /api/gift-cards row -> the dashboard's GiftCard (history keeps the entry type in `description`). */
export function giftCardFromApi(card: Record<string, unknown>): GiftCard {
  return {
    id: String(card.id),
    code: String(card.maskedCode || ""),
    initialValue: Number(card.initialBalanceMinor || 0) / 100,
    balance: Number(card.balanceMinor || 0) / 100,
    ownerEmail: card.recipientEmail ? String(card.recipientEmail) : null,
    recipientName: String(card.recipientName || ""),
    status: card.status === "active" ? "Active" : card.status === "suspended" ? "Paused" : "Cancelled",
    rawStatus: String(card.status || ""),
    currency: String(card.currency || ""),
    paidOrderId: card.orderId ? String(card.orderId) : null,
    history: giftCardHistoryLines(card.history).map((line) => ({
      id: line.id,
      date: line.at ? new Date(line.at).toISOString() : "",
      description: line.type,
      amount: line.amountMinor / 100,
    })),
  };
}

export function useBusinessContext() {
  const context = useContext(BusinessContext);
  if (context === undefined) {
    throw new Error("useBusinessContext must be used within a BusinessProvider");
  }
  return context;
}
