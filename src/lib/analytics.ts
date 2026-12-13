"use client";

// GA4 + Meta Pixel scaffolding (roadmap Phase 6). Both are fully inactive -
// no script loads, no network calls - until the corresponding env var is set:
//   NEXT_PUBLIC_GA_MEASUREMENT_ID   (GA4 "G-XXXXXXX" measurement ID)
//   NEXT_PUBLIC_META_PIXEL_ID       (Meta Pixel numeric ID)
// Once set, <AnalyticsScripts /> (rendered in the root layout) loads the
// respective loader script ONLY AFTER the visitor consents to analytics
// cookies (PECR reg. 6 - see src/lib/cookieConsent.ts), and trackEvent()
// below forwards events to whichever of gtag/fbq are present.

import { isAnalyticsConsented } from "@/lib/cookieConsent";

export const GA_MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || "";
export const META_PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID || "";

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    fbq?: (...args: unknown[]) => void;
  }
}

interface AnalyticsEvent {
  name: string;
  gaParams?: Record<string, unknown>;
  metaEvent?: string; // Meta standard event name, e.g. "Schedule", "Purchase", "ViewContent"
  metaParams?: Record<string, unknown>;
}

/**
 * Best-effort: never throws, never blocks the caller if a provider isn't
 * configured/loaded yet. Consent-gated (PECR): without a positive analytics
 * opt-in the providers never load, but this guard also stops any event from
 * being forwarded to a provider that loaded earlier in the session and whose
 * consent was since withdrawn.
 */
export function trackEvent(event: AnalyticsEvent): void {
  try {
    if (!isAnalyticsConsented()) return;
    if (GA_MEASUREMENT_ID && typeof window !== "undefined" && window.gtag) {
      window.gtag("event", event.name, event.gaParams || {});
    }
    if (META_PIXEL_ID && typeof window !== "undefined" && window.fbq && event.metaEvent) {
      window.fbq("track", event.metaEvent, event.metaParams || {});
    }
  } catch {
    // Analytics must never break the user-facing action it's attached to.
  }
}

// Convenience wrappers for the acquisition-relevant events called out in the
// roadmap (booking + purchase attribution). Add more here as needed - keep
// the GA4/Meta event-name mapping in one place rather than scattered inline.
export function trackViewBusiness(business: { id: string; businessName: string; primaryCategory?: string }) {
  trackEvent({
    name: "view_item",
    gaParams: { item_id: business.id, item_name: business.businessName, item_category: business.primaryCategory },
    metaEvent: "ViewContent",
    metaParams: { content_ids: [business.id], content_name: business.businessName, content_type: "product" },
  });
}

export function trackSearchStarted(search: { category: string; hasLocation: boolean }) {
  trackEvent({
    name: "homepage_search",
    gaParams: { category: search.category, has_location: search.hasLocation },
    metaEvent: "Search",
    metaParams: { search_string: search.category },
  });
}

export function trackSearchResultsViewed(result: { resultCount: number; category: string; hasLocation: boolean; recommended: boolean }) {
  trackEvent({
    name: "search_results_viewed",
    gaParams: {
      result_count: result.resultCount,
      category: result.category,
      has_location: result.hasLocation,
      recommended: result.recommended,
    },
  });
}

export function trackSlotSelected(selection: { businessId: string; serviceId?: string; date: string; time: string }) {
  trackEvent({
    name: "booking_slot_selected",
    gaParams: {
      business_id: selection.businessId,
      service_id: selection.serviceId || "legacy-service",
      appointment_date: selection.date,
      appointment_time: selection.time,
    },
    metaEvent: "InitiateCheckout",
  });
}

export function trackBookingConfirmed(booking: { id: string; businessId: string; serviceName: string; price: number; currency?: string }) {
  // The booking's own currency: EU bookings are in EUR, and reporting them as
  // GBP overstated or understated revenue in GA/Meta.
  const currency = (booking.currency || "GBP").toUpperCase();
  trackEvent({
    name: "schedule",
    gaParams: { transaction_id: booking.id, item_id: booking.businessId, value: booking.price, currency },
    metaEvent: "Schedule",
    metaParams: { content_name: booking.serviceName, value: booking.price, currency },
  });
}

export function trackPurchase(purchase: { id: string; value: number; currency?: string; itemName?: string }) {
  trackEvent({
    name: "purchase",
    gaParams: { transaction_id: purchase.id, value: purchase.value, currency: purchase.currency || "GBP" },
    metaEvent: "Purchase",
    metaParams: { value: purchase.value, currency: purchase.currency || "GBP", content_name: purchase.itemName },
  });
}
