/**
 * The menus of the three signed-in areas, as data: which tabs exist, how the
 * business sidebar is grouped, what the phone bar shows first, and which tabs
 * a business's plan and market open, lock or hide.
 *
 * Pure and copy-free (relative .ts imports only) so `node --test` can load it.
 * Labels are dictionary keys; the components translate them.
 *
 * THE TAB IDS ARE DATA. They seed the dashboards' active tab and arrive in
 * `?tab=` links from Stripe returns, emails, the set-up checklist and other
 * screens. Grouping and order are presentation only: never rename an id.
 */

import { canCreateOffers, type PlanId } from "./plans.ts";
import { jobBidTier, canSeeJobs } from "./jobs.ts";
import { storeAccess, type PricingModel } from "./pricingModel.ts";

// ---------------------------------------------------------------------------
// Business dashboard
// ---------------------------------------------------------------------------

export const BUSINESS_TAB_IDS = [
  "overview", "calendar", "growth", "jobs", "business-services", "services", "products", "discounts",
  "offers", "clients", "staff", "timeoff", "orders", "vouchers", "profile", "payouts", "settings",
  // r57: the owner's reviews and replies (finding E10). Every plan, every country.
  "reviews",
] as const;
export type BusinessTabId = (typeof BUSINESS_TAB_IDS)[number];

export type BusinessNavGroupId = "bookings" | "business" | "grow" | "sell" | "money";

/**
 * The sidebar, most-used first. Every id in BUSINESS_TAB_IDS appears exactly
 * once (tests/r29-menus.test.mjs checks it). Group titles are
 * `shell.nav.group.<id>`; item labels are `shell.tab.<id>`.
 */
export const BUSINESS_NAV: readonly { group: BusinessNavGroupId; items: readonly BusinessTabId[] }[] = [
  { group: "bookings", items: ["overview", "calendar"] },
  { group: "business", items: ["services", "staff", "timeoff", "profile"] },
  { group: "grow", items: ["clients", "reviews", "offers", "discounts", "jobs", "growth", "business-services"] },
  { group: "sell", items: ["products", "orders", "vouchers"] },
  { group: "money", items: ["payouts", "settings"] },
];

/** On phones: these four sit in the bar; everything (these included) is in "More". */
export const BUSINESS_PHONE_TABS: readonly BusinessTabId[] = ["overview", "calendar", "clients", "services"];

/** An unknown or missing ?tab= value opens Overview. */
export function resolveBusinessTab(raw: string | null | undefined): BusinessTabId {
  return (BUSINESS_TAB_IDS as readonly string[]).includes(raw ?? "") ? (raw as BusinessTabId) : "overview";
}

/**
 * "open"   - in the menu, usable.
 * "locked" - in the menu ONCE, marked as needing an upgrade; opening it shows
 *            the tab's own lock card (ShopLockedCard, the offers lock panel,
 *            the jobs lock card), which explains and offers the upgrade.
 * "hidden" - not in the menu: the market cannot have it (Turkey: no online
 *            payments, so no shop, orders, voucher redemption or payouts; no
 *            plan upsell), or the plan/country it depends on has not loaded
 *            yet (so nothing appears and then disappears). A direct
 *            ?tab= link still opens the tab, whose content says why.
 */
export type TabState = "open" | "locked" | "hidden";

export interface BusinessNavContext {
  /** The business's plan; meaningful only once `planLoaded`. */
  plan: PlanId;
  planLoaded: boolean;
  /** From the registered country; null while the country loads. */
  pricing: PricingModel | null;
  /** payoutsTabVisible(...) - owner role and a market that takes online payments. */
  showPayouts: boolean;
  /** jobsTabVisible(...) - owner role. */
  ownerRole: boolean;
  /** The business has orders from before (a plan without the shop still lists them). */
  hasPastOrders?: boolean;
}

export function businessTabState(id: BusinessTabId, ctx: BusinessNavContext): TabState {
  const { pricing, plan, planLoaded } = ctx;
  switch (id) {
    case "products": {
      if (pricing === null || !planLoaded) return "hidden";
      const shop = storeAccess(pricing, plan);
      return shop === "open" ? "open" : shop === "upgrade" ? "locked" : "hidden";
    }
    case "offers": {
      if (pricing === null || !planLoaded) return "hidden";
      return canCreateOffers(plan) ? "open" : "locked";
    }
    case "jobs": {
      if (!ctx.ownerRole || pricing === null) return "hidden";
      if (!planLoaded) return "hidden";
      const tier = jobBidTier({ plan });
      return canSeeJobs(tier) ? "open" : "locked";
    }
    case "payouts":
      return ctx.showPayouts ? "open" : "hidden";
    case "orders":
      // r51: a plan without the shop has no orders to manage, so the tab is
      // hidden - unless there are orders from before a downgrade.
      if (pricing === null || !pricing.onlinePayments) return "hidden";
      if (!planLoaded) return "hidden";
      return storeAccess(pricing, plan) === "open" || ctx.hasPastOrders === true ? "open" : "hidden";
    case "vouchers":
      // Not every market has them (Turkey: no online payments), so they wait
      // for the country like the shop does - shown and then removed, the
      // whole Sales group used to flash up for a Turkey business.
      if (pricing === null) return "hidden";
      return pricing.onlinePayments ? "open" : "hidden";
    default:
      return "open";
  }
}

export interface VisibleNavGroup {
  group: BusinessNavGroupId;
  items: { id: BusinessTabId; state: Exclude<TabState, "hidden"> }[];
}

/** The sidebar as this business sees it: hidden items dropped, empty groups dropped. */
export function visibleBusinessNav(ctx: BusinessNavContext): VisibleNavGroup[] {
  return BUSINESS_NAV.map(({ group, items }) => ({
    group,
    items: items
      .map((id) => ({ id, state: businessTabState(id, ctx) }))
      .filter((item): item is { id: BusinessTabId; state: "open" | "locked" } => item.state !== "hidden"),
  })).filter((group) => group.items.length > 0);
}

// ---------------------------------------------------------------------------
// Customer and staff dashboards
// ---------------------------------------------------------------------------

export const CUSTOMER_TAB_IDS = ["overview", "bookings", "vouchers", "purchases", "jobs", "reviews", "settings"] as const;
export type CustomerTabId = (typeof CUSTOMER_TAB_IDS)[number];
export const CUSTOMER_PHONE_TABS: readonly CustomerTabId[] = ["overview", "bookings", "vouchers", "purchases"];

/** "profile" is what people type for the settings tab (QA L3); unknown values open Overview. */
export function resolveCustomerTab(raw: string | null | undefined): CustomerTabId {
  const requested = raw === "profile" ? "settings" : raw ?? "";
  return (CUSTOMER_TAB_IDS as readonly string[]).includes(requested) ? (requested as CustomerTabId) : "overview";
}

export const STAFF_TAB_IDS = ["calendar", "timeoff", "redeem", "profile", "settings"] as const;
export type StaffTabId = (typeof STAFF_TAB_IDS)[number];

// ---------------------------------------------------------------------------
// Public navbar: where "my dashboard" is for each role
// ---------------------------------------------------------------------------

export function dashboardHrefForRole(role: string | null | undefined): string | null {
  if (role === "business") return "/dashboard";
  if (role === "staff") return "/staff/dashboard";
  if (role === "customer") return "/customer/dashboard";
  // Role still loading (useSupabaseUser reports the user before the profile
  // row): no link yet, so a team member or an owner who taps at once is
  // never sent to the customer dashboard. A missing profile row reads as
  // "customer" in the hook, so this is only the loading moment.
  return null;
}
