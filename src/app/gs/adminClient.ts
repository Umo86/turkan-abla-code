"use client";

import { getAppCheckHeader } from "@/lib/appCheck";

/** Shared header builder for every /api/admin/* fetch from the admin panel. */
export async function adminHeaders(idToken: string): Promise<Record<string, string>> {
  return {
    Authorization: `Bearer ${idToken}`,
    "Content-Type": "application/json",
    ...(await getAppCheckHeader().catch(() => ({}))),
  };
}

export interface AdminUserRow {
  uid: string;
  id: string;
  email: string;
  displayName: string;
  businessName: string;
  role: "customer" | "business" | "staff" | null;
  plan: string | null;
  listingStatus: string | null;
  trustState: string | null;
  isBanned: boolean;
  isAdmin: boolean;
  /** Businesses only: ISO country and market (GB / EU / TR) from businesses.matching_profile. */
  country?: string;
  market?: "GB" | "EU" | "TR";
  /** Businesses only (sign-up v2): higher-risk categories offered, and the licence review state. */
  regulatedCategories?: string[];
  licenceSubmitted?: boolean;
  licenceReviewedAt?: number | null;
  createdAt: number | null;
  onboardingCompleted: boolean;
}

export interface AdminBooking {
  id: string;
  businessId: string;
  customerId: string;
  customerName: string;
  serviceName: string;
  staffName: string;
  price: number;
  start: number;
  status: string;
  channel: string;
  staffId?: string;
  dateStr?: string;
  time?: string;
  priceMinor?: number;
  durationMins?: number;
  customerEmail?: string;
  customerPhone?: string;
  end?: number;
  businessName?: string;
  /** GBP / EUR / TRY - from the payment, else the business's market. */
  currency?: string;
  payment?: { paymentId: string; status: string; currency: string; grossMinor: number; refundedMinor: number } | null;
}

export interface AdminGiftCard {
  id: string;
  businessId: string;
  maskedCode: string;
  balanceMinor: number;
  initialBalanceMinor: number;
  status: string;
  currency: string;
  expiresAt?: string;
  recipientName?: string;
  recipientEmail?: string;
}

export interface AdminPromotion {
  id: string;
  businessId: string;
  code: string;
  type: string;
  value: number;
  status: string;
  minimumSpendMinor?: number;
  expiresAt?: string;
  maximumUses?: number;
  perCustomerLimit?: number;
  usedCount?: number;
}

export interface AdminOffer {
  id: string;
  businessId: string;
  businessName: string;
  title: string;
  discountedPrice: number;
  expiresAt: string;
  sold: number;
  originalPrice?: number;
  quantity?: number;
  description?: string;
}

export interface AdminAuditEntry {
  id: string;
  adminUid: string;
  adminEmail?: string;
  action: string;
  targetPath: string;
  diff?: Record<string, unknown>;
  at: number;
}

export interface AdminPlatformPricing {
  offerBoost7dMinor: number;
  searchBoostWeeklyMinor: number;
  searchBoostMonthlyMinor: number;
  currency: string;
}

export type AdminStatsRange = "7d" | "30d" | "90d" | "12m";

export interface AdminStatsTotals {
  customers: number;
  businesses: number;
  staff: number;
  publishedBusinesses: number;
  bookings: number;
  activeGiftCards: number;
  offers: number;
}

export interface AdminPlanRevenueBreakdown {
  grossMinor: number;
  commissionMinor: number;
  refundedMinor: number;
  payments: number;
}

/** Shape of GET /api/admin/stats?range=… — bucket keys are Europe/London. */
export interface AdminStats {
  totals: AdminStatsTotals;
  planDistribution: { free: number; small: number; big: number };
  /** Proxy summed from code-defined plan prices — an ESTIMATE, not Stripe. */
  mrrProxyMinor: number;
  /** Retired Turkey memberships still billing (GBP 40/month each, already inside mrrProxyMinor). */
  trMembers?: number;
  range: { key: AdminStatsRange; buckets: "day" | "month"; startMs: number; endMs: number };
  series: {
    bookings: { key: string; count: number; completed: number; cancelled: number; noShow: number }[];
    revenue: { key: string; grossMinor: number; commissionMinor: number; refundedMinor: number }[];
    signups: { key: string; customers: number; businesses: number }[];
    smsSent: { key: string; allowance: number; credit: number }[];
  };
  breakdowns: {
    /** GBP only. EUR is in revenueByCurrency - the two are never summed. */
    revenueByPlan: { free: AdminPlanRevenueBreakdown; small: AdminPlanRevenueBreakdown; big: AdminPlanRevenueBreakdown };
    revenueByCurrency?: Record<
      "GBP" | "EUR",
      {
        series: { key: string; grossMinor: number; commissionMinor: number; refundedMinor: number }[];
        byPlan: { free: AdminPlanRevenueBreakdown; small: AdminPlanRevenueBreakdown; big: AdminPlanRevenueBreakdown };
      }
    >;
    bookingsByChannel: { marketplace: number; widget: number; direct: number };
  };
  topBusinesses: { businessId: string; name: string; bookings: number; grossMinor: number; currency?: string }[];
}

export interface AdminPartnerOffer {
  id: string;
  title: string;
  description: string;
  category: string;
  url: string;
  imageUrl: string;
  priceLabel: string;
  sortOrder: number;
  isActive: boolean;
  clickCount: number;
}
