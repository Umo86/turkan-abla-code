import "server-only";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import type { MatchingService } from "@/lib/onboarding";
import type { DeliveryMode } from "@/lib/commerceTypes";
import { normalizeCurrency } from "./markets.ts";
import { keptSignupCategories } from "./businessSetup.ts";

/**
 * Keeps `businesses.matching_profile.services` in step with the real service
 * catalogue in `public.services`.
 *
 * WHY THIS EXISTS
 *
 * Two stores hold service data and they answer different questions:
 *
 *   public.services                      - the bookable catalogue. /api/bookings
 *                                          and the payment intent read price,
 *                                          duration and staff from here, and
 *                                          refuse a booking without a row.
 *   businesses.matching_profile.services - the SEARCHABLE copy. It is the only
 *                                          thing recommendations.ts filters on
 *                                          (rankBusinesses returns [] when no
 *                                          category matches) and the only source
 *                                          for the public card's category chips
 *                                          and "from £X" price.
 *
 * Onboarding used to write both. Now it writes only category placeholders into
 * the jsonb, because pricing moved into the dashboard - so without this sync a
 * business would show "0 services" and no starting price forever, no matter how
 * many services it actually added.
 *
 * Called after every create/update in /api/services. Best-effort by design: a
 * failure here must not fail the service write the business just made, so
 * callers ignore the return value. The next save re-syncs.
 */
export async function syncMatchingProfileServices(businessId: string): Promise<void> {
  const admin = getSupabaseAdmin();

  const [{ data: serviceRows, error: servicesError }, { data: business, error: businessError }] = await Promise.all([
    admin
      .from("services")
      .select("category,name,duration_minutes,price_minor,currency,delivery_modes,lead_time_hours,active")
      .eq("business_id", businessId)
      .eq("active", true)
      .order("price_minor", { ascending: true }),
    admin.from("businesses").select("matching_profile,extra").eq("id", businessId).maybeSingle(),
  ]);
  if (servicesError) throw new Error(servicesError.message);
  if (businessError) throw new Error(businessError.message);
  // Nothing to sync into - the business row is created by onboarding.
  if (!business) return;

  const rows = serviceRows ?? [];
  // An empty catalogue must NOT wipe the placeholders: that would delist the
  // business from recommendations the moment it deactivated its last service.
  if (rows.length === 0) return;

  const matchingProfile = (business.matching_profile && typeof business.matching_profile === "object"
    ? business.matching_profile
    : {}) as Record<string, unknown>;
  const extra = (business.extra && typeof business.extra === "object" ? business.extra : {}) as Record<string, unknown>;

  const services: MatchingService[] = rows
    .filter((row) => row.category && row.name)
    .slice(0, 50)
    .map((row) => ({
      category: String(row.category),
      name: String(row.name),
      durationMinutes: Number(row.duration_minutes) || 60,
      // matching_profile carries MAJOR units (the ranker compares against
      // budgetByCategory, which the customer enters in pounds); public.services
      // stores minor units.
      price: Math.round(Number(row.price_minor) || 0) / 100,
      currency: normalizeCurrency(row.currency),
      deliveryModes: Array.isArray(row.delivery_modes) ? (row.delivery_modes as DeliveryMode[]) : ["physical"],
      leadTimeHours: Number(row.lead_time_hours) || 24,
    }));
  if (services.length === 0) return;

  // The categories the owner picked at sign-up stay searchable even before
  // each has a priced service: one placeholder per missing category (the
  // ranker skips placeholders for the price signal). Without this, adding a
  // first "Hair Styling" service made the owner vanish from every other
  // category they had chosen.
  const keptCategories = keptSignupCategories(extra);
  const realCategories = new Set(services.map((service) => service.category));
  const currency = services[0].currency;
  const placeholders: MatchingService[] = keptCategories
    .filter((category) => !realCategories.has(category))
    .map((category) => ({
      category,
      name: category,
      durationMinutes: 60,
      price: 0,
      currency,
      deliveryModes: services[0].deliveryModes,
      leadTimeHours: 24,
      placeholder: true as const,
    }));

  // Ordered by price, so services[0] is also the "from £X" the public card
  // shows. Categories keep first-seen order for primary/secondary.
  const categories = [...new Set([...services.map((service) => service.category), ...placeholders.map((entry) => entry.category)])];

  const { error } = await admin
    .from("businesses")
    .update({
      matching_profile: { ...matchingProfile, services: [...services, ...placeholders].slice(0, 60) },
      extra: {
        ...extra,
        primaryCategory: categories[0] ?? extra.primaryCategory ?? "",
        secondaryCategories: categories.slice(1, 4),
      },
    })
    .eq("id", businessId);
  if (error) throw new Error(error.message);
}

