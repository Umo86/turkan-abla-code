"use client";

import { Suspense, useCallback, useState, useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { useSupabaseUser } from "@/hooks/useSupabaseUser";
import { getSupabaseAccessToken, signOutWithSupabase } from "@/lib/supabaseAuth";
import Link from "next/link";
import type { ComponentType } from "react";
import type { DiaryRequest } from "@/components/BookingCalendar";
import { CalendarPlus, UserPlus, Settings, Package, Calendar, CalendarOff, User, Upload, Users, Contact, LayoutDashboard, Tag, LogOut, ShoppingBag, Rocket, Briefcase, Percent, Banknote, ClipboardList, X, ExternalLink, Lock, Sparkles, Ticket, ChevronDown, CircleUser, Star } from "lucide-react";
import { downscaleImage } from "@/lib/imageResize";
import MobileTabBar from "@/components/MobileTabBar";
import DashboardHelpLinks, { useDashboardHelpLinks } from "@/components/DashboardHelpLinks";
import DashboardLoading from "@/components/DashboardLoading";
import { useLoadWatchdog } from "@/hooks/useLoadWatchdog";
import dynamic from "next/dynamic";
import TabSkeleton from "@/components/TabSkeleton";
const BookingCalendar = dynamic(() => import("@/components/BookingCalendar"), { loading: () => <TabSkeleton /> });
import DashboardOverview from "@/components/DashboardOverview";
const GrowthChannels = dynamic(() => import("@/components/GrowthChannels"), { loading: () => <TabSkeleton /> });
const PartnerOffers = dynamic(() => import("@/components/PartnerOffers"), { loading: () => <TabSkeleton /> });
const DiscountsManager = dynamic(() => import("@/components/DiscountsManager"), { loading: () => <TabSkeleton /> });
const CrmTab = dynamic(() => import("@/components/crm/CrmTab"), { loading: () => <TabSkeleton /> });
const ReviewsManager = dynamic(() => import("@/components/ReviewsManager"), { loading: () => <TabSkeleton /> });
const StaffManager = dynamic(() => import("@/components/StaffManager"), { loading: () => <TabSkeleton /> });
const BusinessProfileEditor = dynamic(() => import("@/components/BusinessProfileEditor"), { loading: () => <TabSkeleton /> });
const OffersManager = dynamic(() => import("@/components/OffersManager"), { loading: () => <TabSkeleton /> });
const VoucherRedemption = dynamic(() => import("@/components/VoucherRedemption"), { loading: () => <TabSkeleton /> });
const GiftCardRedemption = dynamic(() => import("@/components/GiftCardRedemption"), { loading: () => <TabSkeleton /> });
import { useBusinessCountry } from "@/hooks/useBusinessCountry";
import PaymentSettingsPanel from "@/components/payments/PaymentSettingsPanel";
const PayoutsTab = dynamic(() => import("@/components/PayoutsTab"), { loading: () => <TabSkeleton /> });
const BusinessJobsTab = dynamic(() => import("@/components/jobs/BusinessJobsTab"), { loading: () => <TabSkeleton /> });
import { jobsTabVisible } from "@/lib/jobs";
import PayoutsNudge from "@/components/PayoutsNudge";
import { payoutsTabVisible } from "@/lib/payouts";
import { takesOnlinePayments } from "@/lib/markets";
import { pricingModelForCountry, storeAccess } from "@/lib/pricingModel";
const ShopLockedCard = dynamic(() => import("@/components/ShopLockedCard"), { loading: () => <TabSkeleton /> });
const ProfilePage = dynamic(() => import("@/components/ProfilePage"), { loading: () => <TabSkeleton className="mb-6 h-48" /> });
import EmailVerificationBanner from "@/components/EmailVerificationBanner";
import ProfileCompletionBanner from "@/components/ProfileCompletionBanner";
import SetupChecklist from "@/components/business-onboarding/SetupChecklist";
import { useBusinessContext } from "@/context/BusinessContext";
const BusinessOrders = dynamic(() => import("@/components/BusinessOrders"), { loading: () => <TabSkeleton /> });
const StoreManager = dynamic(() => import("@/components/StoreManager"), { loading: () => <TabSkeleton /> });
const TimeOffManager = dynamic(() => import("@/components/TimeOffManager"), { loading: () => <TabSkeleton /> });
import UpgradeBanner from "@/components/UpgradeBanner";
import SetupReturnBar from "@/components/SetupReturnBar";
import { type PlanId } from "@/lib/plans";
import { BUSINESS_NAV, BUSINESS_PHONE_TABS, resolveBusinessTab, visibleBusinessNav, type BusinessTabId } from "@/lib/dashboardNav";
const ServiceCatalogue = dynamic(() => import("@/components/ServiceCatalogue"), { loading: () => <TabSkeleton /> });
const ShippingSettingsPanel = dynamic(() => import("@/components/ShippingSettingsPanel"), { loading: () => <TabSkeleton className="mb-6 h-48" /> });
const BillingPanel = dynamic(() => import("@/components/BillingPanel"), { loading: () => <TabSkeleton className="mb-6 h-48" /> });
const SearchPlacementPanel = dynamic(() => import("@/components/SearchPlacementPanel"), { loading: () => <TabSkeleton className="mb-6 h-48" /> });
import BoostConfirmer from "@/components/BoostConfirmer";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { useLocale, useT } from "@/context/LocaleContext";
import Monogram from "@/components/Monogram";
import { commonMessages } from "@/lib/i18n/messages/common";
import { dashboardMessages } from "@/lib/i18n/messages/dashboard";
import { mergeMessages } from "@/lib/i18n/t";
import { toCalendarHours } from "@/lib/availability";

const messages = mergeMessages(commonMessages, dashboardMessages);

type TabId = BusinessTabId;

// The IDS are data: they seed `activeTab`, appear in ?tab= links from six other
// screens, and are compared byte for byte. r29: the grouping, order and the
// open/locked/hidden rules live in src/lib/dashboardNav.ts (one place for the
// sidebar, the phone bar and the tests); only the icons are here. Labels are
// `shell.tab.<id>` - and because the page heading is derived from the same
// key, translating a label translates the sidebar entry and the h1 together.
const TAB_ICONS: Record<TabId, ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean | "true" | "false" }>> = {
  overview: LayoutDashboard,
  calendar: Calendar,
  services: Tag,
  staff: Users,
  timeoff: CalendarOff,
  profile: User,
  // The CRM: Clients, Campaigns, Automations, Branding, Credits (owner only -
  // this page never renders for staff). Every plan, every country.
  clients: Contact,
  // r57: the owner reads reviews and replies to them (owner only, like this page).
  reviews: Star,
  offers: Sparkles,
  discounts: Percent,
  // Customer job requests. Every OWNER sees the tab (this page only renders
  // for role "business"; staff use /staff/dashboard). The content is
  // plan-gated on the server: only Small/Big get job data (canSeeJobs).
  jobs: ClipboardList,
  growth: Rocket,
  // "Partner Offers", not "Business Services" - deals from third parties
  // (printing, SEO) for the business itself; last in Grow.
  "business-services": Briefcase,
  products: Package,
  orders: ShoppingBag,
  vouchers: Ticket,
  // Owner only, UK/EU only - see payoutsTabVisible (src/lib/payouts.ts).
  payouts: Banknote,
  settings: Settings,
};

const tabTitleKey = (id: TabId) => `shell.tab.${id}` as const;

export default function BusinessDashboard() {
  // useSearchParams needs a Suspense boundary or the whole route is forced out
  // of static rendering at build time - same wrapper the customer dashboard uses.
  return (
    <Suspense fallback={null}>
      <BusinessDashboardContent />
    </Suspense>
  );
}

function BusinessDashboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const t = useT(messages);
  const { locale } = useLocale();
  // r30: Help and Contact at the bottom of the phone "More" sheet (the sidebar has its own).
  const helpLinks = useDashboardHelpLinks();
  const { user, loading: authLoading } = useSupabaseUser();
  const isLoaded = !authLoading;
  const isSignedIn = Boolean(user);
  const [, setIsAuthChecking] = useState(true);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [profile, setProfile] = useState<Record<string, any> | null>(null);
  // Bumped by the loading watchdog: re-runs the role check below.
  const [roleAttempt, setRoleAttempt] = useState(0);
  const { ensureBusinessData, reloadBusinessData } = useBusinessContext();
  const arrivedFromWizard = searchParams.get("welcome") === "1";

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn || !user) {
      const choice = searchParams.get("plan");
      router.push(choice === "small" || choice === "big" ? "/business/login?plan=" + choice : "/business/login");
      return;
    }
    // A retry supersedes a check still waiting on a request that never answered.
    let cancelled = false;
    const checkRole = async () => {
      try {
        const supabase = createClient();
        // r28: the business data starts loading NOW, alongside the role check
        // (it used to wait for it), and the two role-check reads go together.
        // The provider loads nothing for an account with no business row.
        ensureBusinessData(user.id, { force: arrivedFromWizard });
        const [{ data: row }, { data: business }] = await Promise.all([
          supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
          supabase.from("businesses").select("id, matching_profile, extra").eq("id", user.id).maybeSingle(),
        ]);
        if (cancelled) return;
        if (!row || row.role !== "business") {
          const role = row ? row.role : null;
          if (role === "staff") {
            router.push("/staff/dashboard");
          } else if (role === "customer") {
            router.push("/customer/dashboard");
          } else {
            await signOutWithSupabase();
            router.push("/business/login");
          }
          return;
        }
        if (row.onboarding_completed !== true) {
          router.push("/business/start");
          return;
        }
        // A business flagged complete but with no `businesses` row cannot use
        // any of this dashboard. That state was produced by the old write
        // order in /api/account/onboarding, which committed the completion flag
        // before the business upsert could fail. Send them back to finish
        // rather than rendering a dashboard with nothing behind it.
        if (!business) {
          router.push("/business/start");
          return;
        }
        // The personal-details banner reads the camelCase profile shape, with
        // the business's onboarding answers (country, town, postcode, street
        // address) counting as given. Handing it the raw snake_case row made
        // even the name look "missing", so the banner never cleared.
        const rowExtra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Record<string, unknown>;
        const businessExtra = (business.extra && typeof business.extra === "object" ? business.extra : {}) as Record<string, unknown>;
        setProfile({
          ...rowExtra,
          ...row,
          displayName: row.display_name,
          dateOfBirth: row.date_of_birth,
          recommendationPreferences: row.recommendation_preferences,
          matchingProfile: business.matching_profile,
          businessAddress: businessExtra.businessAddress,
        });
        setIsAuthChecking(false);
        // The business data lives in the root-layout BusinessProvider, which
        // cannot tell that this tab has just signed in (r27: the dashboard
        // hung after the wizard and after a sign-in by code). Asked for above;
        // asking again is a no-op while that load runs or once it is done.
        ensureBusinessData(user.id);
      } catch (err) {
        if (cancelled) return;
        console.error("Error checking user role:", err);
        router.push("/business/login");
      }
    };
    void checkRole();
    return () => { cancelled = true; };
  }, [isLoaded, isSignedIn, user, router, ensureBusinessData, arrivedFromWizard, roleAttempt]);

  // Seeded from ?tab= like the customer dashboard already does. Six places
  // already link here with a tab - Stripe seat checkout returns, boost confirm,
  // the offer listing redirect, SMS credits, the TR subscription return, and now
  // the end of onboarding - and every one of them used to land on Overview.
  const initialTab = searchParams.get("tab");
  const [activeTab, setActiveTab] = useState<TabId>(() => resolveBusinessTab(initialTab));

  const [expanded, setExpanded] = useState<string[]>(() => BUSINESS_NAV.filter(g => g.items.includes(activeTab)).map(g => g.group));
  const [diary, setDiary] = useState<DiaryRequest>();
  const [addClient, setAddClient] = useState(false);
  const openDiary = (request: DiaryRequest) => {
    setDiary(request);
    setActiveTab("calendar");
  };
  const tr = locale === "tr";
  const newLabel = tr ? "Yeni randevu" : "New appointment";
  useEffect(() => {
    if (activeTab !== "calendar") setDiary(undefined);
    if (activeTab !== "clients") setAddClient(false);
  }, [activeTab]);

  // Which plan this business is on - decides whether paid-only tabs (the
  // online shop) appear at all. Server still enforces it; hiding the tab just
  // avoids showing someone a door that will not open.
  const [plan, setPlan] = useState<PlanId>("free");
  // False until /api/account/plan has answered, so a Silver/Gold business is
  // never shown the Bronze "shop locked" card while its plan is still loading.
  const [planLoaded, setPlanLoaded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const token = await getSupabaseAccessToken();
        if (!token) return;
        const response = await fetch("/api/account/plan", { headers: { Authorization: `Bearer ${token}` } });
        if (!response.ok) return;
        const result = await response.json();
        if (!cancelled && result?.plan) setPlan(result.plan as PlanId);
      } catch {
        // Falls back to "free", which only ever hides features - never grants.
      } finally {
        if (!cancelled) setPlanLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Whether the country is a Stripe Connect country decides whether the Payouts tab exists. This page only
  // renders for role "business" (staff are sent to /staff/dashboard above),
  // and payoutsTabVisible re-checks the role so the rule lives in one place.
  const { country } = useBusinessCountry();
  const showPayouts = payoutsTabVisible({ role: profile?.role ?? null, country });
  // The registered country, through the one shared helper
  // (src/lib/pricingModel.ts): the plans are the same everywhere; the country
  // decides the currency and whether card payments exist. null while loading.
  const pricing = country === null ? null : pricingModelForCountry(country);
  const showJobs = jobsTabVisible({ role: profile?.role ?? null }) && pricing !== null;
  // The online shop: open on Silver and Gold (PLANS[plan].store), locked with
  // an upgrade prompt on Bronze, absent where card payments are not possible. null = not known yet.
  const shop = pricing === null || !planLoaded ? null : storeAccess(pricing, plan);
  // Outside the Stripe Connect countries there are no online payments, so the
  // online shop, its orders and voucher redemption of online purchases do
  // not exist there. Unknown country (still loading) hides nothing.
  const onlineCommerce = country === null || takesOnlinePayments(country);
  // r29: what the menu shows, by the rules in src/lib/dashboardNav.ts. A
  // locked item (Bronze: shop, special offers, customer jobs) is listed once
  // with a lock and opens its own upgrade card; a cash-only country hides what it cannot
  // have. Plan- and country-dependent items wait for both to load.
  // Orders on a plan without the shop: the tab stays only while there are
  // past orders to look at (from before a downgrade). Asked once.
  const [hasPastOrders, setHasPastOrders] = useState<boolean | null>(null);
  const shopOnPlan = shop === "open";
  useEffect(() => {
    if (!planLoaded || shopOnPlan || hasPastOrders !== null) return;
    let cancelled = false;
    void (async () => {
      try {
        const token = await getSupabaseAccessToken();
        if (!token) return;
        const res = await fetch("/api/orders", { headers: { Authorization: `Bearer ${token}` } });
        const data = res.ok ? await res.json() : null;
        if (!cancelled) setHasPastOrders(Array.isArray(data?.orders) && data.orders.length > 0);
      } catch {
        if (!cancelled) setHasPastOrders(false);
      }
    })();
    return () => { cancelled = true; };
  }, [planLoaded, shopOnPlan, hasPastOrders]);
  const navGroups = visibleBusinessNav({
    plan,
    planLoaded,
    pricing,
    showPayouts,
    ownerRole: jobsTabVisible({ role: profile?.role ?? null }),
    hasPastOrders: hasPastOrders === true,
  });
  const navItemCount = navGroups.reduce((count, group) => count + group.items.length, 0);


  // "Complete now" opens Settings AT the personal details form (it sits far
  // below billing). The form renders after its own async load, so wait for it.
  const [scrollTarget, setScrollTarget] = useState<string | null>(null);
  useEffect(() => {
    if (!scrollTarget) return;
    let tries = 0;
    const id = window.setInterval(() => {
      tries += 1;
      const element = document.getElementById(scrollTarget);
      if (element || tries > 40) {
        window.clearInterval(id);
        setScrollTarget(null);
        element?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [scrollTarget]);

  // Store/gift-card state and handlers live in StoreManager now.
  const {
    publicProfile,
    setPublicProfile,
    businessName,
    staff,
    businessDataLoaded,
    listingLive,
  } = useBusinessContext();

  // Never a silent endless spinner: retry once, then say so with "Try again".
  const dashboardLoading = !businessDataLoaded || !profile;

  // r30: the desktop sidebar list scrolls on laptops (17 items on Silver do
  // not fit 900px). Track whether there is more below, for the fade and
  // arrow at its bottom, and keep the open tab in view (a ?tab=payouts link
  // used to open with its highlighted item out of sight). The list's
  // scroll-pb-14 (the fade's 56px) makes scrollIntoView and keyboard focus
  // stop above the fade: without it ?tab=settings opened with "Plan and
  // Settings" under the fade and arrow (r30 check).
  const sidebarNavRef = useRef<HTMLElement | null>(null);
  const [sidebarMoreBelow, setSidebarMoreBelow] = useState(false);
  useEffect(() => {
    const nav = sidebarNavRef.current;
    if (!nav) return;
    const update = () => setSidebarMoreBelow(nav.scrollTop + nav.clientHeight < nav.scrollHeight - 2);
    update();
    nav.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(nav);
    return () => {
      nav.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [dashboardLoading, navItemCount]);
  useEffect(() => {
    sidebarNavRef.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [activeTab, dashboardLoading, navItemCount, expanded]);
  const userId = user?.id ?? null;
  const retryLoad = useCallback(() => {
    if (!profile) setRoleAttempt((value) => value + 1);
    else if (userId) reloadBusinessData(userId);
  }, [profile, userId, reloadBusinessData]);
  const loadWatch = useLoadWatchdog(dashboardLoading, retryLoad);

  // r34 (CLS): the set-up checklist, plan banner and payouts nudge sit ABOVE
  // the overview and each fills in when its own request answers - which used
  // to push "Welcome back" and everything under it down by up to 1,400px.
  // The overview stack stays hidden (still mounted, so every request starts
  // at once) behind one skeleton until all three know their size, then
  // appears in one go. A slow request never blocks it for more than 6s.
  const [overviewParts, setOverviewParts] = useState({ checklist: false, plan: false, payouts: false });
  const [overviewWaitedOut, setOverviewWaitedOut] = useState(false);
  // A28: the checklist already lists "Set up payouts" - no second card for it.
  const [checklistShowsPayouts, setChecklistShowsPayouts] = useState(false);
  const checklistReady = useCallback((info: { showsPayouts: boolean }) => {
    setChecklistShowsPayouts(info.showsPayouts);
    setOverviewParts((p) => (p.checklist ? p : { ...p, checklist: true }));
  }, []);
  const planReady = useCallback(() => setOverviewParts((p) => (p.plan ? p : { ...p, plan: true })), []);
  const payoutsReady = useCallback(() => setOverviewParts((p) => (p.payouts ? p : { ...p, payouts: true })), []);
  const overviewSettled = overviewWaitedOut || (overviewParts.checklist && overviewParts.plan && overviewParts.payouts);
  useEffect(() => {
    if (overviewSettled || dashboardLoading) return;
    const id = window.setTimeout(() => setOverviewWaitedOut(true), 6000);
    return () => window.clearTimeout(id);
  }, [overviewSettled, dashboardLoading]);
  const overviewPending = activeTab === "overview" && !overviewSettled;
  // r52: where the set-up block sits, decided once per visit: on top while
  // the page is not live yet, below the day's figures once it is (it then
  // holds at most the optional ideas). Fixed so going live never remounts it.
  const [setupBelow, setSetupBelow] = useState<boolean | null>(null);
  useEffect(() => {
    if (businessDataLoaded && setupBelow === null) setSetupBelow(listingLive);
  }, [businessDataLoaded, listingLive, setupBelow]);
  // r52: a set-up task opened on another tab shows a "Back to set-up" bar there.
  const [setupReturn, setSetupReturn] = useState(false);
  const openFromSetup = useCallback((tab: string) => {
    setActiveTab(tab as TabId);
    setSetupReturn(true);
  }, []);
  useEffect(() => {
    if (activeTab === "overview") setSetupReturn(false);
  }, [activeTab]);

  const handleLogout = async () => {
    await signOutWithSupabase();
    router.push("/");
  };

  
  // Through the validated profile route, not a direct table write: the direct
  // write ignored its error (the new logo showed, then vanished on reload)
  // and accepted any size of photo. A refusal now reverts and says why.
  // A failed logo upload. Was a native alert(): suppressed in some in-app
  // browsers and English browser chrome over a Turkish page. Inline instead.
  const [logoError, setLogoError] = useState("");

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !user) return;
    const previousLogo = publicProfile?.logo;
    void (async () => {
      setLogoError("");
      // r39: resized in the browser first (512px JPEG, ~30-80 KB) - a raw
      // photo used to be stored inline and copied into every page.
      let base64String = "";
      try {
        base64String = await downscaleImage(file, 512);
      } catch {
        setLogoError(t("shell.logoFailed"));
        return;
      }
      setPublicProfile((prev) => ({ ...prev, logo: base64String }));
      try {
        const token = await getSupabaseAccessToken();
        if (!token) throw new Error(t("shell.logoFailed"));
        const response = await fetch("/api/account/business-profile", {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ logo: base64String }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(typeof result.error === "string" && result.error ? result.error : t("shell.logoFailed"));
      } catch (error) {
        setPublicProfile((prev) => ({ ...prev, logo: previousLogo }));
        setLogoError(error instanceof Error ? error.message : t("shell.logoFailed"));
      }
    })();
  };

  // The old full-screen "Get started" gate is gone (business sign-up v2): the
  // dashboard opens straight after sign-up, and the set-up checklist
  // (SetupChecklist) is the first card on Overview, with "Go live".
  // Until the business row and profile are in, nothing can say whether this
  // is the gate or the dashboard - rendering the Overview meanwhile made it
  // flash before the Get Started screen on a first visit.
  if (dashboardLoading) {
    return <DashboardLoading label={t("shell.loading")} stalled={loadWatch.stalled} onTryAgain={loadWatch.tryAgain} />;
  }

  // The owner's real opening hours drive the calendar's closed days. Without
  // this the calendar used a hard-coded Mon-Sat 9-5ish week, so a salon open
  // on Sunday could not add a booking there. The context's placeholder (all
  // days closed, used until hours are saved) falls back to that default.
  const calendarHours = toCalendarHours(publicProfile?.hours);

  return (
    <div className="studio-dashboard min-h-screen md:h-screen bg-cream flex flex-col md:flex-row md:overflow-hidden">
      {/* Phone: slim header + sticky scrollable tab bar (the sidebar is desktop only) */}
      {/* r28: at 320-400px (Turkish especially) the label wrapped one word or
          letter group per line, because the "View public profile" link took
          the room. One line each now: the label and the name truncate with an
          ellipsis (full text in the tooltip), and the link is an icon until
          400px, its words kept in the accessible name and tooltip. */}
      {/* r43 phone header: 56px, black, the logo (or a monogram) and the
          business name; the page title is the one H1 below. Sign out and the
          language switch live at the end of "More". */}
      <div data-on-dark className="sticky top-0 z-30 flex h-14 items-center gap-3 bg-black px-4 text-white md:hidden" data-dashboard-header="business">
        {publicProfile?.logo ? (
          <img src={publicProfile.logo} alt={t("shell.logoAlt")} className="h-9 w-9 shrink-0 rounded-full object-cover" />
        ) : (
          <Monogram name={businessName || t("shell.defaultBusinessName")} size={36} locale={locale} />
        )}
        <p className="min-w-0 flex-1 truncate whitespace-nowrap font-playfair text-[17px]" title={businessName || t("shell.defaultBusinessName")}>{businessName || t("shell.defaultBusinessName")}</p>
        {user && (
          <Link
            href={`/business/${user.id}`}
            aria-label={t("shell.viewPublicProfile")}
            title={t("shell.viewPublicProfile")}
            className="-mr-2 flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded text-white/80 hover:text-white"
          >
            <ExternalLink size={18} aria-hidden="true" />
          </Link>
        )}
      </div>
      <MobileTabBar
        label={t("shell.nav.aria")}
        active={activeTab}
        onSelect={(id) => setActiveTab(id as TabId)}
        primaryIds={[...BUSINESS_PHONE_TABS]}
        quickAction={{ label: newLabel, run: () => openDiary({}) }}
        moreLabel={t("shell.nav.more")}
        moreTitle={t("shell.nav.moreTitle")}
        closeLabel={t("action.close")}
        lockedLabel={t("shell.nav.locked")}
        links={helpLinks}
        footer={
          <div className="flex items-center justify-between gap-3">
            <LanguageSwitcher className="text-gray-700" />
            <button type="button" onClick={handleLogout} className="btn-outline h-11 min-h-[44px] px-4">
              <LogOut size={16} aria-hidden="true" /> {t("nav.signOut")}
            </button>
          </div>
        }
        groups={navGroups.map(({ group, items }) => ({
          label: t(`shell.nav.group.${group}`),
          tabs: items.map(({ id, state }) => ({ id, label: t(tabTitleKey(id)), icon: TAB_ICONS[id], locked: state === "locked" })),
        }))}
      />

      {/* Sidebar (desktop). r30: at 1280x900 Payouts and Plan and Settings sat
          below the bottom with no scrollbar. The header is one compact row
          now (the public-profile link is its icon, as on phones), items are
          44px with no gaps, and the list shows a thin scrollbar plus a fade
          and an arrow at the bottom while there is more below. */}
      <aside data-on-dark className="hidden md:flex w-64 bg-black text-white flex-col flex-shrink-0">
        <div className="flex shrink-0 items-center gap-3 px-4 py-4">
          <div className="relative group shrink-0">
            <input type="file" id="logoUpload" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleLogoUpload} />
            <label htmlFor="logoUpload" className="relative block h-10 w-10 cursor-pointer overflow-hidden rounded-full bg-black" title={t("shell.logoGuide")}>
              {publicProfile?.logo ? (
                <img src={publicProfile.logo} alt={t("shell.logoAlt")} className="h-full w-full object-cover" />
              ) : (
                <Monogram name={businessName || t("shell.defaultBusinessName")} size={40} locale={locale} />
              )}
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 opacity-0 transition group-hover:opacity-100">
                <Upload size={14} className="text-white" />
                <span className="sr-only">{t("shell.changeLogo")} {t("shell.logoGuide")}</span>
              </div>
            </label>
          </div>
          <p className="min-w-0 flex-1 line-clamp-2 font-playfair text-[17px] leading-tight text-white" title={businessName || t("shell.defaultBusinessName")}>{businessName || t("shell.defaultBusinessName")}</p>
          {user && (
            <Link
              href={`/business/${user.id}`}
              aria-label={t("shell.viewPublicProfile")}
              title={t("shell.viewPublicProfile")}
              className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded text-white/75 hover:bg-white/10 hover:text-white"
            >
              <ExternalLink size={18} aria-hidden="true" />
            </Link>
          )}
        </div>

        {/* A hairline under the header so items scrolling up read as clipped, not as sliding under the logo. */}
        <div className="relative flex min-h-0 flex-1 flex-col border-t border-white/10">
          <nav
            ref={sidebarNavRef}
            aria-label={t("shell.nav.aria")}
            className="sidebar-scroll relative min-h-0 flex-1 overflow-y-auto scroll-pb-14 px-3 py-2"
          >
            {navGroups.map(({ group, items }, gi) => (
              <div key={group} className={gi === 0 ? "" : "mt-2"}>
                {group === "grow" || group === "sell" ? (
                  <button type="button" aria-expanded={expanded.includes(group)}
                    onClick={() => setExpanded(old => old.includes(group) ? old.filter(g => g !== group) : [...old,group])}
                    className="flex min-h-11 w-full items-center justify-between px-3 text-sm text-white">
                    {t(`shell.nav.group.${group}`)} <ChevronDown size={16} />
                  </button>
                ) : <p className="px-3 pb-0.5 pt-2 text-xs font-medium uppercase tracking-[0.2em] text-white/55">{t(`shell.nav.group.${group}`)}</p>}
                <ul hidden={(group === "grow" || group === "sell") && !expanded.includes(group)}>
                  {items.map(({ id, state }) => {
                    const Icon = TAB_ICONS[id];
                    const isActive = activeTab === id;
                    return (
                      <li key={id}>
                        <button
                          type="button"
                          onClick={() => setActiveTab(id)}
                          aria-current={isActive ? "page" : undefined}
                          className={`w-full min-h-[44px] text-left px-3 py-1.5 rounded flex items-center gap-3 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${isActive ? "bg-white/[.12] text-white font-semibold shadow-[inset_2px_0_0_#F2BE71]" : "hover:bg-white/5 text-white/80"}`}
                        >
                          <Icon size={17} aria-hidden="true" />
                          <span className="min-w-0 flex-1">{t(tabTitleKey(id))}</span>
                          {state === "locked" && (
                            <>
                              <Lock size={13} aria-hidden="true" className="text-white/55" />
                              <span className="sr-only">({t("shell.nav.locked")})</span>
                            </>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>
          {/* More below: a fade and an arrow over the last visible rows. Not a
              control (the list scrolls with the wheel, the scrollbar or Tab);
              it disappears at the end of the list. */}
          <div
            aria-hidden="true"
            data-scroll-fade
            className={`pointer-events-none absolute inset-x-0 bottom-0 flex h-14 items-end justify-center bg-gradient-to-t from-black via-black/85 to-transparent pb-1 transition-opacity duration-200 ${sidebarMoreBelow ? "opacity-100" : "opacity-0"}`}
          >
            <ChevronDown size={18} className="text-white/70" />
          </div>
        </div>

        {/* r43: Help, Contact, language and Sign out in one account menu. */}
        <details className="group flex-shrink-0 border-t border-white/10 px-3 py-2">
          <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-3 rounded px-3 text-sm text-white/80 hover:bg-white/5 [&::-webkit-details-marker]:hidden">
            <CircleUser size={17} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{t("account.menu")}</span>
            <ChevronDown size={16} aria-hidden="true" className="transition group-open:rotate-180" />
          </summary>
          <div className="pb-1 pt-1">
            <DashboardHelpLinks variant="sidebar" />
            <div className="mt-1 flex items-center justify-between gap-2 px-3">
              <span className="text-xs uppercase tracking-[0.2em] text-white/55">{t("account.language")}</span>
              <LanguageSwitcher className="text-white/85" />
            </div>
            <button onClick={handleLogout} className="mt-1 flex min-h-[44px] w-full items-center gap-3 rounded px-3 text-sm text-white/80 transition hover:bg-white/5 hover:text-white">
              <LogOut size={16} aria-hidden="true" /> {t("nav.signOut")}
            </button>
          </div>
        </details>
      </aside>

      {/* Main Content */}
      {/* Phones: room at the end for the bottom tab bar (64px + safe area). */}
      <main className="flex-1 min-w-0 md:overflow-y-auto px-4 pt-5 pb-[calc(88px+env(safe-area-inset-bottom))] md:px-10 md:py-10">
        <BoostConfirmer />
        {/* r43: one title per screen - the tab's name, nothing else. */}
        <header className="mb-5 md:mb-8">
          <h1 className="font-playfair text-[1.75rem] leading-tight md:text-[2.25rem]">{t(tabTitleKey(activeTab))}</h1>
        </header>

        {activeTab === "overview" && (
          <section className="mb-5 flex flex-wrap gap-2 rounded-2xl bg-[#171512] p-3 sm:p-4">
            <button type="button" className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#e1bc76] px-5 text-sm font-semibold text-black hover:bg-[#f0d69e] sm:w-auto" onClick={() => openDiary({})}>
              <CalendarPlus size={18} />{newLabel}
            </button>
            <button type="button" className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-white/30 px-2 text-sm text-white hover:bg-white/10 sm:flex-none sm:px-5" onClick={() => { setAddClient(true); setActiveTab("clients"); }}>
              <UserPlus size={16} />{tr ? "Müşteri ekle" : "Add client"}
            </button>
            <button type="button" className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-white/30 px-2 text-sm text-white hover:bg-white/10 sm:flex-none sm:px-5" onClick={() => setActiveTab("timeoff")}>
              <CalendarOff size={16} />{tr ? "İzin ekle" : "Block days"}
            </button>
          </section>
        )}
        <EmailVerificationBanner />
        {logoError && (
          <div role="alert" className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-600">
            <span>{logoError}</span>
            <button type="button" onClick={() => setLogoError("")} aria-label={t("action.close")} className="-m-2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center"><X size={16} aria-hidden="true" /></button>
          </div>
        )}
        {/* The plan upsell and the Get Started checklist used to sit above every
            tab, pushing the tab's own content below the fold. Overview only. */}
        {overviewPending && (
          <div role="status" aria-label={t("shell.loading")} className="space-y-6">
            <div className="h-44 animate-pulse rounded-lg bg-white motion-reduce:animate-none" />
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4">
              <div className="col-span-2 h-28 animate-pulse rounded-lg bg-white motion-reduce:animate-none md:col-span-1" />
              <div className="h-28 animate-pulse rounded-lg bg-white motion-reduce:animate-none" />
              <div className="h-28 animate-pulse rounded-lg bg-white motion-reduce:animate-none" />
            </div>
          </div>
        )}
        <div hidden={overviewPending}>
        {activeTab === "overview" && (() => {
          // r52: set-up first while the page is not live; then today and
          // the takings; the plan line and other notices after the figures.
          const checklist = (
            <SetupChecklist
              onNavigate={openFromSetup}
              ownerName={String(profile?.displayName || "")}
              onReady={checklistReady}
            />
          );
          return (
            <div>
              {setupBelow !== true && checklist}
              <DashboardOverview
                onViewAllBookings={() => setActiveTab("calendar")}
                onManage={(booking) => openDiary({ booking })}
                notices={
                  <div className="empty:hidden">
                    {setupBelow === true && checklist}
                    <UpgradeBanner onReady={planReady} onSeePlans={() => setActiveTab("settings")} />
                    <div hidden={checklistShowsPayouts}>
                      <PayoutsNudge country={country} onOpen={() => setActiveTab("payouts")} onReady={payoutsReady} />
                    </div>
                    <ProfileCompletionBanner profile={profile} onGoToSettings={() => { setActiveTab("settings"); setScrollTarget("personal-details"); }} />
                  </div>
                }
              />
            </div>
          );
        })()}
        </div>
        {setupReturn && activeTab !== "overview" && <SetupReturnBar onBack={() => setActiveTab("overview")} />}
        {activeTab === "calendar" && <BookingCalendar hours={calendarHours} request={diary} onConsumed={() => setDiary(undefined)} />}
        {activeTab === "growth" && <GrowthChannels />}
        {activeTab === "jobs" && showJobs && <BusinessJobsTab onOpenCalendar={() => setActiveTab("calendar")} />}
        {activeTab === "business-services" && <PartnerOffers />}
        {activeTab === "discounts" && <DiscountsManager />}
        {activeTab === "services" && <ServiceCatalogue plan={plan} onGoToStaff={() => setActiveTab("staff")} />}
        {/* "clients" stays the tab id (?tab=clients links); it is the CRM now. */}
        {activeTab === "clients" && <CrmTab initialSubTab={addClient ? "clients" : undefined} startAdding={addClient} onBookNow={(client, previous) => openDiary({ client, previous })} />}
        {activeTab === "reviews" && <ReviewsManager />}
        {activeTab === "staff" && <StaffManager />}
        {activeTab === "timeoff" && <TimeOffManager canPickStaff team={staff.map((member) => ({ id: String(member.id), name: member.name }))} />}
        {activeTab === "profile" && <BusinessProfileEditor />}
        {activeTab === "offers" && <OffersManager />}
        {activeTab === "vouchers" && onlineCommerce && <div className="space-y-6"><VoucherRedemption /><GiftCardRedemption /></div>}
        {activeTab === "orders" && onlineCommerce && <BusinessOrders />}
        {activeTab === "settings" && (
          <div className="space-y-8">
            {/* The language switch, here and at the end of "More" on phones. */}
            <div className="card-soft flex items-center justify-between gap-4 px-5 py-3 md:px-6">
              <p className="text-sm font-medium text-gray-800">{t("account.language")}</p>
              <LanguageSwitcher className="text-gray-800" />
            </div>
            <BillingPanel preferredPlan={searchParams.get("plan")} />
            <SearchPlacementPanel />
            <PaymentSettingsPanel onOpenPayouts={() => setActiveTab("payouts")} />
            {onlineCommerce && <ShippingSettingsPanel />}
            <ProfilePage role="business" onProfileSaved={(data) => setProfile((p) => ({ ...(p || {}), ...data }))} />
          </div>
        )}
        
        {/* The product editor is rendered ONLY when the plan includes the shop.
            Bronze gets the locked card (no create/edit/publish UI at all);
            Turkey, reached by a direct link, gets a plain "not available". */}
        {activeTab === "products" && shop === "open" && <StoreManager />}
        {activeTab === "products" && shop !== null && shop !== "open" && (
          <ShopLockedCard access={shop} plan={plan} onSeePlans={() => setActiveTab("settings")} />
        )}
        {/* A TR business reaching ?tab=payouts gets the short "no online
            payments in Türkiye" notice from PayoutsTab, not a Connect flow. */}
        {activeTab === "payouts" && <PayoutsTab plan={plan} country={country} />}

      </main>

    </div>
  );
}
