"use client";

import { formatGiftCardCode } from "@/lib/giftCards";
import { formatServicePrice } from "@/lib/i18n/format";
import { Suspense, useCallback, useState, useEffect, useMemo, useRef } from "react";
import DashboardLoading from "@/components/DashboardLoading";
import { useLoadWatchdog } from "@/hooks/useLoadWatchdog";
import dynamic from "next/dynamic";
import TabSkeleton from "@/components/TabSkeleton";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { User, Gift, Calendar, Star, MapPin, Heart, ShoppingBag, LogOut, Settings, Ticket, Sparkles, Clock, ArrowRight, ClipboardList, CircleUser, ChevronDown } from "lucide-react";
import { createClient } from "@/utils/supabase/client";
import { useSupabaseUser } from "@/hooks/useSupabaseUser";
import { signOutWithSupabase, getSupabaseAccessToken } from "@/lib/supabaseAuth";
import MobileTabBar from "@/components/MobileTabBar";
import EmptyState from "@/components/EmptyState";
import DashboardHelpLinks, { useDashboardHelpLinks } from "@/components/DashboardHelpLinks";
import { CUSTOMER_PHONE_TABS, resolveCustomerTab, type CustomerTabId } from "@/lib/dashboardNav";
const ProfilePage = dynamic(() => import("@/components/ProfilePage"), { loading: () => <TabSkeleton /> });
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { verifyMessages } from "@/lib/i18n/messages/verify";
const MyBookings = dynamic(() => import("@/components/MyBookings"), { loading: () => <TabSkeleton /> });
const CustomerJobsList = dynamic(() => import("@/components/jobs/CustomerJobs").then((m) => m.CustomerJobsList), { loading: () => <TabSkeleton /> });
import { PostJobCard } from "@/components/jobs/PostJobCta";
import { fetchReviewsForCustomer } from "@/lib/reviews";
import { fetchVouchersForCustomer, Voucher } from "@/lib/vouchers";
import { fetchBookingsForCustomer, ACTIVE_STATUSES, type Booking } from "@/lib/bookings";
import { memberSinceFrom } from "@/lib/dates";
import { useLocale, useT } from "@/context/LocaleContext";
import { useDelight } from "@/context/DelightContext";
import { pointsGainedSince } from "@/lib/delight";
import { mergeMessages } from "@/lib/i18n/t";
import { intlLocale } from "@/lib/i18n/config";
import { formatMoney, formatShortDate, formatTime, formatWeekday } from "@/lib/i18n/format";
import { commonMessages } from "@/lib/i18n/messages/common";
import { customerMessages } from "@/lib/i18n/messages/customer";
import { currencySymbol } from "@/lib/markets";
import { categoryLabelKey, homeMessages, matchReasonText, matchReasonKeys } from "@/lib/i18n/messages/home";
import { businessAuthMessages } from "@/lib/i18n/messages/businessAuth";
import { languageDisplayName } from "@/lib/languageNames";
import { cityDisplayName } from "@/lib/locations";
import PersonAvatar from "@/components/profile/PersonAvatar";

const messages = mergeMessages(commonMessages, customerMessages);
type MessageKey = keyof (typeof messages)["en"];

// Cosmetic tier derived from lifetime points on a loyalty account - no separate
// schema, no extra logic risk, just a status badge for the existing points
// balance. `labelKey` is the display name; the tier itself is never stored.
function loyaltyTier(points: number): { labelKey: MessageKey; style: string } {
  if (points >= 2000) return { labelKey: "tier.gold", style: "bg-amber-100 text-amber-700 border-amber-200" };
  if (points >= 500) return { labelKey: "tier.silver", style: "bg-gray-200 text-gray-700 border-gray-300" };
  return { labelKey: "tier.bronze", style: "bg-orange-100 text-orange-700 border-orange-200" };
}

/** orderStatus is a stored enum. The VALUE stays English; this picks the label. */
const ORDER_STATUS_KEYS: Record<string, MessageKey> = {
  pending: "orderStatus.pending",
  processing: "orderStatus.processing",
  ready: "orderStatus.ready",
  shipped: "orderStatus.shipped",
  completed: "orderStatus.completed",
  cancelled: "orderStatus.cancelled",
};

/** Same treatment for the voucher status badge. */
const VOUCHER_STATUS_KEYS: Record<string, MessageKey> = {
  valid: "voucherStatus.valid",
  redeemed: "voucherStatus.redeemed",
  expired: "voucherStatus.expired",
};

export default function CustomerDashboardPage() {
  return (
    <Suspense fallback={null}>
      <CustomerDashboard />
    </Suspense>
  );
}

function CustomerDashboard() {
  const { locale } = useLocale();
  const t = useT(messages);
  // Stored values (categories, languages, access needs, match reasons) are
  // English codes: shown in the reader's language (r54 E14).
  const tHome = useT(homeMessages);
  const categoryLabel = (value: string) => { const key = categoryLabelKey(value); return key ? tHome(key) : value; };
  const accessLabel = (value: string) => (businessAuthMessages[locale === "tr" ? "tr" : "en"] as Record<string, string>)[`accessibility.${value}`] ?? value;
  const reasonLabels = (item: { matchReasonCodes?: { code: string; value?: string }[]; matchReasons?: string[] }): string[] =>
    Array.isArray(item.matchReasonCodes) && item.matchReasonCodes.length > 0
      ? item.matchReasonCodes.map((reason) => matchReasonText(reason, tHome, { locale, category: categoryLabel, language: (v) => languageDisplayName(v, locale), access: accessLabel, city: (v) => cityDisplayName(v, locale) }))
      : (item.matchReasons ?? []).map((reason) => (matchReasonKeys[reason] ? tHome(matchReasonKeys[reason]) : reason));
  // r30: Help and Contact at the bottom of the phone "More" sheet (the sidebar has its own).
  const helpLinks = useDashboardHelpLinks();
  const tVerify = useT(verifyMessages);
  const { celebrate } = useDelight();
  const searchParams = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [failedSections, setFailedSections] = useState<string[]>([]);
  const [purchases, setPurchases] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [giftWallet, setGiftWallet] = useState<any[]>([]);
  const [loyaltyAccounts, setLoyaltyAccounts] = useState<any[]>([]);
  const [recommendations, setRecommendations] = useState<any[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);

  const { user: authUser, loading: authLoading } = useSupabaseUser();

  const [activeTab, setActiveTab] = useState(() => {
    // An unknown ?tab= value (old link, typo) used to render an empty page.
    // "profile" is what people type for the settings tab (QA L3).
    // Rules (and the tab list) in src/lib/dashboardNav.ts.
    return resolveCustomerTab(searchParams.get("tab")) as string;
  });
  const [isBirthday, setIsBirthday] = useState(false);
  // One entry per business with a completed, started visit and no review yet.
  const [pageOpenedAt] = useState(() => Date.now());
  const toReview = useMemo(() => {
    const reviewed = new Set(reviews.map((r) => String(r.businessId || "")));
    const seen = new Set<string>();
    const nowMs = pageOpenedAt;
    return bookings
      .filter((b) => b.status === "completed" && b.start <= nowMs && !reviewed.has(b.businessId))
      .filter((b) => (seen.has(b.businessId) ? false : (seen.add(b.businessId), true)))
      .slice(0, 10);
  }, [bookings, reviews, pageOpenedAt]);

  const loadGenerationRef = useRef(0);
  const fetchData = async (uid: string) => {
    const generation = ++loadGenerationRef.current;
    try {
      // Fetch Profile
      const supabase = createClient();
      const { data, error: profileError } = await supabase.from("profiles").select("*").eq("id", uid).maybeSingle();
      if (!data && !profileError) {
        // A session with no profile row is a signup that never finished (email
        // not verified, or the account bootstrap failed). It used to get a
        // made-up "onboarding complete" profile and a working-looking
        // dashboard; /customer finishes the signup instead.
        window.location.href = "/customer";
        return;
      }
      if (data) {
        if (data.role !== "customer") {
          const role = data.role;
          if (role === "business") {
            window.location.href = "/dashboard";
          } else if (role === "staff") {
            window.location.href = "/staff/dashboard";
          } else {
            await signOutWithSupabase();
            window.location.href = "/customer";
          }
          return;
        }
        const extraOnboarding = data.extra && typeof data.extra === "object" ? (data.extra as any).onboarding : null;
        const isCompleted = data.onboarding_completed === true || (data as any).onboardingCompleted === true || extraOnboarding?.completed === true;
        if (!isCompleted) {
          window.location.href = "/customer/onboarding";
          return;
        }
        // `select("*")` returns the RAW row, so fields without a dedicated
        // column (location, postcode, interests) sit nested inside `extra` and
        // are invisible to `profile.<field>`. Spreading `extra` on top mirrors
        // what rowToProfile does server-side, which is what these reads assume.
        const flatExtra = data.extra && typeof data.extra === "object" ? (data.extra as Record<string, unknown>) : {};
        setProfile({ ...data, ...flatExtra });

        // Check birthday
        if (data.birthday_day && data.birthday_month) {
          const today = new Date();
          if (data.birthday_day === today.getDate() && data.birthday_month === today.getMonth() + 1) {
            setIsBirthday(true);
            // One gold burst, once a year - this replaced a rainbow confetti
            // that fell for as long as the dashboard stayed open.
            celebrate("birthday", { once: `birthday:${uid}:${today.getFullYear()}` });
          }
        }
      } else {
        const email = authUser?.email || "";
        const name = (authUser?.user_metadata?.displayName as string) || t("dashboard.defaultName");
        const defaultProfile = {
          uid,
          email,
          name,
          role: "customer",
          onboarding_completed: true,
          createdAt: Date.now(),
        };
        setProfile(defaultProfile);
      }

      // r28: the page shows as soon as her profile is in; every list below
      // is requested at once and fills its own section when it answers (it
      // used to wait for the four slowest, then three more one by one). Only
      // the newest load (a watchdog retry supersedes) may write.
      const live = () => loadGenerationRef.current === generation;
      if (live()) setFailedSections([]);
      const failed = (section: string) => {
        if (live()) setFailedSections(prev => Array.from(new Set([...prev, section])));
      };
      setLoading(false);
      const token = await getSupabaseAccessToken();
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      const json = async (request: Promise<Response | null>) => {
        const response = await request;
        return response && response.ok ? response.json().catch(() => null) : null;
      };
      const sections: Promise<unknown>[] = [];
      if (token) {
        sections.push(json(fetch("/api/orders", { headers }).catch(() => null)).then((data) => { if (!Array.isArray(data?.orders)) failed("purchases"); else if (live()) setPurchases(data.orders); }));
        sections.push(json(fetch("/api/gift-cards", { headers }).catch(() => null)).then((data) => { if (!Array.isArray(data?.giftCards)) failed("wallet"); else if (live()) setGiftWallet(data.giftCards); }));
        sections.push(json(fetch("/api/loyalty", { headers }).catch(() => null)).then((data) => {
          if (!Array.isArray(data?.loyaltyAccounts)) { failed("wallet"); return; }
          if (!live()) return;
          const loadedLoyalty: { points?: number | string }[] = data?.loyaltyAccounts || [];
          setLoyaltyAccounts(loadedLoyalty);
          if (data) {
            // Points are awarded server-side when a booking completes, so the
            // "you earned points" thank-you is the balance rising since the last
            // visit. First visit on a device has no baseline and says nothing.
            try {
              const seenKey = `ta_points_seen:${uid}`;
              const total = loadedLoyalty.reduce((sum, account) => sum + Number(account.points || 0), 0);
              const gained = pointsGainedSince(window.localStorage.getItem(seenKey), total);
              window.localStorage.setItem(seenKey, String(total));
              if (gained > 0) celebrate("points_earned", { vars: { points: gained } });
            } catch {
              // Storage unavailable: no baseline, so no message.
            }
          }
        }));
      }
      if (!token) ["wallet", "purchases"].forEach(failed);
      sections.push(json(fetch("/api/recommendations", { method: "POST", headers }).catch(() => null)).then((data) => { if (live() && data) setRecommendations(data.recommendations || []); }));
      sections.push(fetchReviewsForCustomer(uid).then((list) => { if (live()) setReviews(list); }).catch(() => failed("reviews")));
      sections.push(fetchVouchersForCustomer(uid).then((list) => { if (live()) setVouchers(list); }).catch(() => failed("vouchers")));
      // Loaded on the overview too, not just the Bookings tab - the next
      // appointment is the single most useful thing on this screen.
      sections.push(fetchBookingsForCustomer(uid).then((list) => { if (live()) setBookings(list); }).catch(() => failed("bookings")));
      await Promise.all(sections);

    } catch (err) {
      console.error("Error fetching data:", err);
    } finally {
      setLoading(false);
    }
  };

  // Bumped by the loading watchdog to fetch again.
  const [loadAttempt, setLoadAttempt] = useState(0);
  useEffect(() => {
    // A hung request used to end, after 12 s, in "Profile not found" - wrong
    // for someone whose profile is fine. The watchdog below now retries once
    // and then offers "Try again" (r27).
    if (authLoading) return;
    const activeUid = authUser?.id;
    const activeEmail = authUser?.email;
    if (activeUid) {
      setUser({ uid: activeUid, email: activeEmail || null });
      void fetchData(activeUid);
    } else {
      window.location.href = "/customer";
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, authUser, loadAttempt]);
  const retryLoad = useCallback(() => setLoadAttempt((value) => value + 1), []);
  const loadWatch = useLoadWatchdog(loading, retryLoad);

  const handleLogout = async () => {
    try {
      await signOutWithSupabase();
    } catch {
      // ignore
    }
    window.location.href = "/";
  };

  if (loading) {
    return <DashboardLoading label={t("state.loading")} stalled={loadWatch.stalled} onTryAgain={loadWatch.tryAgain} />;
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-gray-50 p-8 flex flex-col items-center justify-center">
        <div className="text-center max-w-md bg-white p-8 rounded-3xl shadow-sm">
          <h2 className="text-2xl font-bold font-playfair mb-4">{t("dashboard.notFound.title")}</h2>
          <p className="text-gray-600 mb-8">{t("dashboard.notFound.body")}</p>
          <div className="flex flex-col gap-4">
            <Link href="/customer/onboarding" className="bg-rose text-white px-6 py-3 rounded-xl font-bold btn-hover">{t("dashboard.notFound.cta")}</Link>
            <button onClick={handleLogout} className="text-gray-500 hover:text-black transition">{t("nav.signOut")}</button>
          </div>
        </div>
      </div>
    );
  }

  const totalLoyaltyPoints = loyaltyAccounts.reduce((sum, account) => sum + Number(account.points || 0), 0);
  const loyaltyStatus = loyaltyTier(totalLoyaltyPoints);
  const activeVoucherCount = vouchers.filter((v) => v.status === "valid").length;

  // Upcoming = still occupies its slot AND has not already happened. Sorted
  // soonest-first; fetchBookingsForCustomer returns newest-first, which is the
  // wrong order for "what's next".
  const now = Date.now();
  const upcomingBookings = bookings
    .filter((booking) => ACTIVE_STATUSES.includes(booking.status) && booking.start >= now)
    .sort((a, b) => a.start - b.start);
  const nextBooking = upcomingBookings[0] ?? null;

  // Gift cards can be in different currencies; summing pounds with euros is
  // meaningless, so the headline shows one total per currency.
  const giftCreditByCurrency = new Map<string, number>();
  for (const card of giftWallet) {
    const currency = String(card.currency || "GBP").toUpperCase();
    giftCreditByCurrency.set(currency, (giftCreditByCurrency.get(currency) || 0) + Number(card.balanceMinor ?? card.balance_minor ?? 0));
  }
  const giftCreditLabel = giftCreditByCurrency.size === 0
    ? formatMoney(0, "GBP")
    : [...giftCreditByCurrency].map(([currency, minor]) => formatMoney(minor, currency)).join(" + ");

  // Progress toward the next loyalty tier, so the badge says something
  // actionable instead of just naming a tier.
  const nextTierAt = totalLoyaltyPoints >= 2000 ? null : totalLoyaltyPoints >= 500 ? 2000 : 500;
  const tierFloor = totalLoyaltyPoints >= 500 ? 500 : 0;
  const tierProgress = nextTierAt
    ? Math.min(100, Math.round(((totalLoyaltyPoints - tierFloor) / (nextTierAt - tierFloor)) * 100))
    : 100;

  const interests: string[] = Array.isArray(profile.interests) ? profile.interests : [];
  // "" when neither source parses, so the line simply does not render rather
  // than showing "Member since Invalid Date".
  const memberSince = memberSinceFrom(profile, locale);

  const relativeDay = (timestamp: number) => {
    const days = Math.round((new Date(timestamp).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
    if (days === 0) return t("relativeDay.today");
    if (days === 1) return t("relativeDay.tomorrow");
    if (days < 7) return t("relativeDay.inDays", { count: days });
    // Display only, never a lookup key.
    return new Date(timestamp).toLocaleDateString(intlLocale(locale), { day: "numeric", month: "long" });
  };

  // r29: the things she uses at the till (vouchers, gift cards) come straight
  // after her bookings; the phone bar shows the first four plus "More".
  const tabs: { id: CustomerTabId; labelKey: MessageKey; shortKey?: MessageKey; icon: typeof User }[] = [
    { id: "overview", labelKey: "dashboard.tab.overview", icon: User },
    { id: "bookings", labelKey: "dashboard.tab.bookings", shortKey: "dashboard.tabShort.bookings", icon: Calendar },
    { id: "vouchers", labelKey: "dashboard.tab.vouchers", shortKey: "dashboard.tabShort.vouchers", icon: Ticket },
    { id: "purchases", labelKey: "dashboard.tab.purchases", shortKey: "dashboard.tabShort.purchases", icon: Gift },
    { id: "jobs", labelKey: "dashboard.tab.jobs", icon: ClipboardList },
    { id: "reviews", labelKey: "dashboard.tab.reviews", icon: Star },
    { id: "settings", labelKey: "dashboard.tab.settings", icon: Settings },
  ];

  // Nothing booked, bought or written yet: one "Book your first appointment"
  // card instead of four zeros (r43).
  const newCustomer = upcomingBookings.length === 0 && activeVoucherCount === 0 && giftCreditByCurrency.size === 0 && purchases.length === 0 && reviews.length === 0;

  return (
    <div className="studio-dashboard min-h-screen md:h-screen bg-cream flex flex-col md:flex-row md:overflow-hidden">
      {/* Phone: slim header + sticky scrollable tab bar instead of a full-screen sidebar */}
      {/* r43 phone header: 56px, black, avatar and name. Sign out and the
          language switch are at the end of "More". */}
      <div data-on-dark className="sticky top-0 z-30 flex h-14 items-center gap-3 bg-black px-4 text-white md:hidden">
        <PersonAvatar value={profile.avatar} name={profile.display_name || profile.name || user.email?.split("@")[0] || t("dashboard.defaultName")} size={36} alt={t("dashboard.avatarAlt")} />
        {/* r28: the full name in the tooltip when cut short. */}
        <p className="min-w-0 flex-1 truncate whitespace-nowrap font-playfair text-[17px]" title={profile.display_name || profile.name || user.email?.split("@")[0] || t("dashboard.defaultName")}>
          {profile.display_name || profile.name || user.email?.split("@")[0] || t("dashboard.defaultName")}
        </p>
      </div>
      <MobileTabBar
        label={t("dashboard.yourAccount")}
        active={activeTab}
        onSelect={setActiveTab}
        primaryIds={[...CUSTOMER_PHONE_TABS]}
        moreLabel={t("dashboard.nav.more")}
        moreTitle={t("dashboard.nav.moreTitle")}
        closeLabel={t("action.close")}
        links={helpLinks}
        footer={
          <div className="flex items-center justify-between gap-3">
            <LanguageSwitcher className="text-gray-700" />
            <button type="button" onClick={handleLogout} className="btn-outline h-11 min-h-[44px] px-4">
              <LogOut size={16} aria-hidden="true" /> {t("nav.signOut")}
            </button>
          </div>
        }
        groups={[{ tabs: tabs.map((tab) => ({ id: tab.id, label: t(tab.labelKey), shortLabel: tab.shortKey ? t(tab.shortKey) : undefined, icon: tab.icon })) }]}
      />

      {/* Sidebar (desktop) */}
      <aside data-on-dark className="hidden md:flex w-[264px] bg-black text-white flex-col flex-shrink-0 z-10 overflow-y-auto">
        <div className="w-full shrink-0 bg-black px-6 pt-8 pb-5 flex flex-col items-start text-left">
          <PersonAvatar value={profile.avatar} name={profile.display_name || profile.name || user.email?.split("@")[0] || t("dashboard.defaultName")} size={56} alt={t("dashboard.avatarAlt")} className="mb-4" />
          <span className="mb-1 text-xs font-medium uppercase tracking-[0.2em] text-accent">{t("dashboard.accountHolder")}</span>
          <h2 className="max-w-full truncate font-playfair text-xl text-white">
            {profile.display_name || profile.name || user.email?.split("@")[0] || t("dashboard.defaultName")}
          </h2>
          <p className="max-w-full truncate text-xs text-white/70">{user.email}</p>
          {memberSince && <p className="mb-2 text-xs text-white/60">{t("dashboard.memberSince", { date: memberSince })}</p>}
          {profile.location && (
            <span className="inline-flex items-center gap-1 rounded border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-white/80 backdrop-blur-sm">
              <MapPin size={12} /> {profile.location}
            </span>
          )}
        </div>

        <nav aria-label={t("dashboard.yourAccount")} className="flex flex-1 flex-col border-t border-white/10 px-3 py-3">
          {tabs.map(tab => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-current={isActive ? "page" : undefined}
                className={`w-full min-h-[44px] flex items-center gap-3 px-3 py-2 rounded text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  isActive ? 'bg-white/[.12] text-white font-semibold shadow-[inset_2px_0_0_#F2BE71]' : 'text-white/80 hover:bg-white/5'
                }`}
              >
                <Icon size={18} aria-hidden="true" /> {t(tab.labelKey)}
              </button>
            );
          })}

          {/* r43: Help, Contact, language and Sign out in one account menu. */}
          <details className="group mt-auto border-t border-white/10 pt-2">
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
              <button
                onClick={handleLogout}
                className="mt-1 flex min-h-[44px] w-full items-center gap-3 rounded px-3 text-sm text-white/80 transition hover:bg-white/5 hover:text-white"
              >
                <LogOut size={16} aria-hidden="true" /> {t("nav.signOut")}
              </button>
            </div>
          </details>
        </nav>
      </aside>

      {/* Main Content */}
      {/* Phones: room at the end for the bottom tab bar (64px + safe area). */}
      <main className="flex-1 md:overflow-y-auto px-4 pt-5 pb-[calc(88px+env(safe-area-inset-bottom))] md:px-10 md:py-10 z-10 relative min-w-0">
        {failedSections.length > 0 && <div role="alert" className="mb-5 rounded-xl bg-amber-50 p-4">
          {locale === "tr" ? "Bazı hesap bilgileri yüklenemedi." : "Some account details could not be loaded."}
          <button className="ml-3 min-h-11 font-semibold underline" onClick={() => setLoadAttempt(n => n + 1)}>{t("action.retry")}</button>
        </div>}
        {isBirthday && (
          <div className="mb-8 bg-black text-white p-6 rounded-2xl shadow-lg flex items-center justify-between">
            <div>
              <h2 className="text-2xl font-bold font-playfair mb-1 flex items-center gap-2"><Gift size={24} /> {t("dashboard.birthday.title", { name: profile.nickname || profile.name })}</h2>
              <p className="opacity-90">{t("dashboard.birthday.body")}</p>
            </div>
            <Gift size={48} className="opacity-50 hidden sm:block" />
          </div>
        )}

        <header className="mb-5 md:mb-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h1 className="font-playfair text-[1.75rem] leading-tight md:text-[2.25rem]">
              {(() => {
                const active = tabs.find((tab) => tab.id === activeTab);
                return active ? t(active.labelKey) : "";
              })()}
            </h1>
            {/* One label for the book action across the page (r43). */}
            {!(activeTab === "overview" && !nextBooking) && (
              <Link href="/discover" className="btn-rose hidden sm:inline-flex">
                {t("dashboard.next.empty.cta")}
              </Link>
            )}
          </div>
        </header>

        {/* The confirm-email bar now comes from src/app/customer/layout.tsx
            (verify later), on every customer account page. */}

        <AnimatePresence mode="wait">
          {/* OVERVIEW TAB */}
          {activeTab === "overview" && (
            <motion.div key="overview" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-8">

              {/* NEXT APPOINTMENT - the reason most customers open this page,
                  so it leads rather than sitting behind the Bookings tab. */}
              {failedSections.includes("bookings") ? null : nextBooking ? (
                <div data-on-dark className="rounded-2xl bg-black p-5 md:p-8 text-white">
                  <div className="flex flex-wrap items-start justify-between gap-6">
                    <div className="min-w-0">
                      <p className="eyebrow mb-3">{t("dashboard.next.eyebrow")}</p>
                      <p className="font-playfair text-2xl md:text-3xl">{nextBooking.serviceName}</p>
                      <p className="mt-1 text-white/70">{nextBooking.businessName}</p>
                      <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm">
                        <span className="inline-flex items-center gap-2">
                          <Calendar size={15} className="text-accent" />
                          {relativeDay(nextBooking.start)}
                          <span className="text-white/50">
                            {formatWeekday(locale, new Date(nextBooking.start))}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-2">
                          <Clock size={15} className="text-accent" /> {formatTime(locale, nextBooking.time)}
                        </span>
                        {nextBooking.staffName && (
                          <span className="inline-flex items-center gap-2">
                            <User size={15} className="text-accent" /> {nextBooking.staffName}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveTab("bookings")}
                        className="btn-gold"
                      >
                        {t("dashboard.next.manage")}
                      </button>
                      <Link
                        href={`/business/${nextBooking.businessId}`}
                        className="btn-outline-dark"
                      >
                        {t("dashboard.next.viewSalon")}
                      </Link>
                    </div>
                  </div>
                  {upcomingBookings.length > 1 && (
                    <p className="mt-6 border-t border-white/10 pt-4 text-sm text-white/60">
                      {t("dashboard.next.more", { count: upcomingBookings.length - 1 })}
                    </p>
                  )}
                </div>
              ) : (
                <EmptyState
                  headingLevel="h3"
                  title={newCustomer ? t("dashboard.first.title") : t("dashboard.next.empty.title")}
                  body={t("dashboard.next.empty.body")}
                  primary={<Link href="/discover" className="btn-rose w-full sm:w-auto">{t("dashboard.next.empty.cta")} <ArrowRight size={16} aria-hidden="true" /></Link>}
                />
              )}

              <PostJobCard country={profile.recommendation_preferences?.country} />

              {/* A new customer has nothing to count yet: no wall of zeros (r43). */}
              {!newCustomer && failedSections.length === 0 && <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:gap-4">
                <StatCard icon={Calendar} label={t("dashboard.stat.upcoming")} value={String(upcomingBookings.length)} sub={t("dashboard.stat.appointments", { count: upcomingBookings.length })} />
                <StatCard icon={Ticket} label={t("dashboard.stat.activeVouchers")} value={String(activeVoucherCount)} />
                <StatCard icon={Gift} label={t("dashboard.stat.giftCredit")} value={giftCreditLabel} />
                <StatCard icon={ShoppingBag} label={t("dashboard.stat.purchases")} value={String(purchases.length)} sub={t("dashboard.stat.reviewsWritten", { count: reviews.length })} />
              </div>}

              {/* LOYALTY - a tier name alone tells you nothing you can act on,
                  so this shows the distance to the next one. */}
              <div className="card-soft p-5 md:p-8">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <Sparkles className="text-ink" size={20} aria-hidden="true" />
                    <div>
                      <h3 className="font-playfair text-xl font-bold">{t("dashboard.loyalty.title")}</h3>
                      <p className="text-sm text-gray-500">{t("dashboard.loyalty.points", { count: loyaltyAccounts.length, points: totalLoyaltyPoints })}</p>
                    </div>
                  </div>
                  <span className={`rounded border px-4 py-1.5 text-sm font-bold ${loyaltyStatus.style}`}>
                    {t(loyaltyStatus.labelKey)}
                  </span>
                </div>
                <div className="mt-6">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100">
                    <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${tierProgress}%` }} />
                  </div>
                  <p className="mt-3 text-sm text-gray-500">
                    {nextTierAt
                      ? t("dashboard.loyalty.toNextTier", {
                          points: nextTierAt - totalLoyaltyPoints,
                          tier: t(nextTierAt === 2000 ? "tier.gold" : "tier.silver"),
                        })
                      : t("dashboard.loyalty.maxTier")}
                  </p>
                </div>
              </div>

              {/* RECOMMENDED SUPPLIERS SECTION */}
              <div className="card-soft p-5 md:p-8 space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h3 className="text-xl font-bold font-playfair flex items-center gap-2">
                      <Sparkles className="text-ink" size={20} aria-hidden="true" /> {t("dashboard.rec.title")}
                    </h3>
                    <p className="text-sm text-gray-500 mt-1">
                      {profile.location
                        ? t("dashboard.rec.subtitleWithLocation", { location: profile.location })
                        : t("dashboard.rec.subtitle")}
                    </p>
                    {/* Interests belong here rather than in a card of their own -
                        they are the explanation for these matches. */}
                    {interests.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {interests.map((interest, i) => (
                          <span key={i} className="rounded border border-gray-200 bg-gray-50 px-3 py-1 text-xs font-semibold text-gray-600">
                            {categoryLabel(interest)}
                          </span>
                        ))}
                        <button
                          type="button"
                          onClick={() => setActiveTab("settings")}
                          className="rounded px-3 py-1 text-xs font-semibold text-rose hover:underline"
                        >
                          {t("action.edit")}
                        </button>
                      </div>
                    )}
                  </div>
                  <Link href="/discover" className="inline-flex min-h-[44px] shrink-0 items-center text-sm font-bold text-rose hover:underline">
                    {t("dashboard.rec.viewAll")}
                  </Link>
                </div>

                {recommendations.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {recommendations.slice(0, 6).map((item) => (
                      <div key={item.id} className="rounded-2xl border border-gray-100 p-5 flex flex-col justify-between hover:shadow-md transition bg-gray-50/50">
                        <div>
                          <div className="flex justify-between items-start mb-2">
                            <span className="bg-accent/20 text-accent-ink text-xs font-bold px-2.5 py-1 rounded">
                              {t("dashboard.rec.match", { percent: item.matchPercent })}
                            </span>
                            <span className="text-xs text-gray-500 font-semibold">{item.city || item.area}</span>
                          </div>
                          <h4 className="font-bold text-lg font-playfair text-gray-900">{item.businessName}</h4>
                          <p className="text-xs text-gray-500 mb-3">{categoryLabel(String(item.primaryCategory || ""))}</p>
                          {reasonLabels(item).length > 0 && (
                            <div className="space-y-1 mb-4">
                              {reasonLabels(item).map((reason: string, idx: number) => (
                                <p key={idx} className="text-xs text-gray-600 flex items-center gap-1.5">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block shrink-0" />
                                  {reason}
                                </p>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="mt-4 pt-3 border-t border-gray-100 flex items-center justify-between">
                          <span className="text-sm font-bold text-gray-900">
                            {item.startingPriceMinor !== null
                              ? item.startingPriceMinor === 0
                                ? t("price.free")
                                : t("dashboard.rec.from", { price: formatServicePrice(item.startingPriceMinor, item.currency, t("price.free")) })
                              : t("dashboard.rec.viewDetails")}
                          </span>
                          <Link href={`/business/${item.id}`} className="bg-black text-white px-4 py-1.5 rounded-xl text-xs font-bold transition btn-hover">
                            {t("dashboard.rec.viewAndBook")}
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-6 rounded-2xl bg-accent/10 text-center border border-accent/30">
                    <p className="text-sm text-gray-700 font-semibold mb-2">{t("dashboard.rec.empty.title")}</p>
                    <p className="text-xs text-gray-500 mb-4">{t("dashboard.rec.empty.body")}</p>
                    <button
                      type="button"
                      onClick={() => setActiveTab("settings")}
                      className="btn-rose !px-5 text-xs"
                    >
                      {t("dashboard.rec.empty.cta")}
                    </button>
                  </div>
                )}
              </div>

            </motion.div>
          )}

          {/* BOOKINGS TAB - real bookings from the top-level collection */}
          {activeTab === "bookings" && (
            <motion.div key="bookings" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
              <MyBookings customerId={user.uid} />
            </motion.div>
          )}

          {/* MY JOBS TAB - "Post a job" requests and their bids (also at /customer/jobs) */}
          {activeTab === "jobs" && (
            <motion.div key="jobs" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="max-w-2xl">
              <CustomerJobsList country={profile.recommendation_preferences?.country ?? null} />
            </motion.div>
          )}

          {/* VOUCHERS TAB */}
          {activeTab === "vouchers" && (
            <motion.div key="vouchers" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
              <div className="card-soft p-5 md:p-8">
                {failedSections.includes("vouchers") ? null : vouchers.length === 0 ? (
                  <EmptyState
                    tone="plain"
                    headingLevel="h3"
                    title={t("dashboard.vouchers.empty.title")}
                    body={t("dashboard.vouchers.empty.body")}
                    primary={<Link href="/offers" className="btn-rose w-full sm:w-auto">{t("dashboard.vouchers.empty.cta")}</Link>}
                  />
                ) : (
                  <div className="w-full space-y-4">
                    {vouchers.map(v => {
                      const statusStyles: Record<string, string> = {
                        valid: "bg-green-50 text-green-600 border-green-100",
                        redeemed: "bg-gray-100 text-gray-500 border-gray-200",
                        expired: "bg-red-50 text-red-500 border-red-100",
                      };
                      return (
                        <div key={v.id} className="p-5 border rounded-2xl flex items-center justify-between gap-4 flex-wrap">
                          <div>
                            <p className="font-bold text-gray-900">{v.offerTitle}</p>
                            <p className="text-sm text-gray-500">{v.businessName} &middot; {formatMoney(Math.round(Number(v.amountPaid || 0) * 100), v.currency)}</p>
                            <p className="text-xs text-gray-500 mt-1">{t("dashboard.vouchers.purchased", { date: formatShortDate(locale, new Date(v.purchasedAt)) })}</p>
                            {v.sessionsTotal != null && (
                              <p className="text-xs font-semibold text-rose mt-1">{t("dashboard.vouchers.sessions", { remaining: String(v.sessionsRemaining ?? 0), total: String(v.sessionsTotal) })}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-mono font-bold tracking-wider text-lg text-gray-900">{v.code}</span>
                            <span className={`text-xs font-bold uppercase tracking-wider px-3 py-1.5 rounded border ${statusStyles[v.status] || statusStyles.valid}`}>
                              {VOUCHER_STATUS_KEYS[v.status] ? t(VOUCHER_STATUS_KEYS[v.status]) : v.status}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {/* PURCHASES TAB */}
          {activeTab === "purchases" && (
            <motion.div key="purchases" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
              <div className="card-soft p-5 md:p-8 text-left">
                {failedSections.includes("purchases") ? null : purchases.length === 0 ? (
                  <div className="flex flex-col items-center py-8 text-center">
                    <div className="w-20 h-20 bg-green-50 text-green-300 rounded-full flex items-center justify-center mb-6">
                      <ShoppingBag size={40} />
                    </div>
                    <h3 className="text-2xl font-bold font-playfair mb-2">{t("dashboard.purchases.empty.title")}</h3>
                    <p className="text-gray-500 mb-6 max-w-md">{t("dashboard.purchases.empty.body")}</p>
                    <Link href="/offers" className="btn-rose">{t("dashboard.vouchers.empty.cta")}</Link>
                  </div>
                ) : (
                  <div className="w-full space-y-4">
                    {purchases.map(p => (
                      <div key={p.id} className="p-4 border rounded-xl text-left">
                        <p className="font-bold">{formatMoney(Math.round(Number(p.quote?.totalMinor || p.amount * 100 || 0)), p.quote?.currency)} — {(p.lines || []).map((line: any) => line.name).join(", ") || p.item || t("dashboard.purchases.item")}</p>
                        {/* The orderStatus VALUE stays English in the database; only this label is translated. */}
                        <p className="text-sm text-gray-500">{t(ORDER_STATUS_KEYS[p.orderStatus] || "orderStatus.completed")} · {formatShortDate(locale, new Date(p.createdAt || p.date))}</p>
                        {/* Gift-card codes bought in this order (H3). /api/orders only
                            returns them to the buyer; businesses get an empty list. */}
                        {Array.isArray(p.issuedGiftCardCodes) && p.issuedGiftCardCodes.length > 0 && p.orderStatus !== "cancelled" && (
                          <div className="mt-3 rounded-xl bg-amber-50 p-3">
                            <p className="text-sm font-semibold">{t("dashboard.purchases.giftCodes")}</p>
                            {p.issuedGiftCardCodes.map((code: string) => <code key={code} className="mt-1 block font-mono font-bold tracking-wider">{formatGiftCardCode(code)}</code>)}
                            <p className="mt-1 text-xs text-gray-600">{t("dashboard.purchases.giftCodesHint")}</p>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {(giftWallet.length > 0 || loyaltyAccounts.length > 0) && <div className="mt-8 grid w-full gap-5 border-t pt-8 md:grid-cols-2"><section><h3 className="mb-3 font-bold"><Gift className="mr-2 inline" size={18} />{t("dashboard.giftWallet")}</h3>{giftWallet.map((card) => <div key={card.id} className="mb-2 rounded-xl bg-amber-50 p-4"><p className="font-mono font-bold">{card.maskedCode}</p><p className="text-sm">{t("dashboard.giftBalance", { amount: formatMoney(Number(card.balanceMinor) || 0, card.currency) })}</p></div>)}</section><section><h3 className="mb-3 font-bold"><Star className="mr-2 inline" size={18} />{t("dashboard.loyalty.balances")}</h3>{loyaltyAccounts.map((account) => { const tier = loyaltyTier(Number(account.points || 0)); return <div key={account.id} className="mb-2 rounded-xl bg-accent/10 p-4"><div className="flex items-center justify-between"><p className="font-bold">{t("dashboard.loyalty.pointsValue", { points: Number(account.points || 0) })}</p><span className={`text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded border ${tier.style}`}>{t(tier.labelKey)}</span></div><p className="text-sm text-gray-600">{t("dashboard.loyalty.pointsRate", { amount: `${currencySymbol(account.currency)}1` })}</p></div>; })}</section></div>}
                {profile.referralCode && profile.email_verified === false && (
                  // Verify later: no referral rewards from an unconfirmed account.
                  <div className="mt-8 border-t pt-8">
                    <h3 className="mb-2 font-bold"><Heart className="mr-2 inline" size={18} />{t("dashboard.referral.title")}</h3>
                    <p className="text-sm text-gray-600">{tVerify("referral.confirmFirst")}</p>
                  </div>
                )}
                {profile.referralCode && profile.email_verified !== false && (
                  <div className="mt-8 border-t pt-8">
                    <h3 className="mb-2 font-bold"><Heart className="mr-2 inline" size={18} />{t("dashboard.referral.title")}</h3>
                    <p className="text-sm text-gray-600 mb-3">{t("dashboard.referral.body")}</p>
                    <div className="flex items-center gap-2 max-w-md">
                      <input readOnly value={`${typeof window !== "undefined" ? window.location.origin : ""}/customer?ref=${profile.referralCode}`} className="flex-1 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm font-mono" />
                      <button
                        type="button"
                        onClick={() => {
                          // Only once the link is really on the clipboard.
                          void navigator.clipboard
                            .writeText(`${window.location.origin}/customer?ref=${profile.referralCode}`)
                            .then(() => celebrate("referral_shared"))
                            .catch(() => undefined);
                        }}
                        className="shrink-0 rounded-xl bg-rose px-4 py-2 text-sm font-bold text-white transition btn-hover"
                      >
                        {t("action.copy")}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {/* REVIEWS TAB */}

        {activeTab === "reviews" && (
            <motion.div key="reviews" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
              <div className="card-soft p-5 md:p-8 flex flex-col items-center justify-center text-center">
                {/* Completed visits not yet reviewed lead straight to the
                    business's review form (QA M9). */}
                {toReview.length > 0 && (
                  <div className="mb-6 w-full text-left">
                    <h3 className="mb-3 font-bold text-gray-900">{t("dashboard.reviews.toReview")}</h3>
                    <ul className="space-y-2">
                      {toReview.map((b) => (
                        <li key={b.businessId}>
                          <Link href={`/business/${encodeURIComponent(b.businessId)}#reviews`} className="flex min-h-11 items-center justify-between gap-3 rounded-xl border p-3 hover:border-accent">
                            <span className="min-w-0"><span className="block truncate font-semibold">{b.businessName}</span><span className="block truncate text-xs text-gray-500">{b.serviceName}</span></span>
                            <span className="shrink-0 text-sm font-bold text-accent-ink">{t("dashboard.reviews.write")}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {reviews.length === 0 && toReview.length > 0 ? null : reviews.length === 0 ? (
                  <>
                    <div className="w-20 h-20 bg-yellow-50 text-yellow-400 rounded-full flex items-center justify-center mb-6">
                      <Star size={40} />
                    </div>
                    <h3 className="text-2xl font-bold font-playfair mb-2">{t("dashboard.reviews.empty.title")}</h3>
                    <p className="text-gray-500 mb-6 max-w-md">{t("dashboard.reviews.empty.body")}</p>
                    <Link href="/discover" className="btn-rose">{t("dashboard.next.empty.cta")}</Link>
                  </>
                ) : (
                  <div className="w-full space-y-4">
                    {reviews.map(r => (
                      <div key={r.id} className="p-4 border rounded-xl text-left">
                        <div className="flex text-yellow-400 mb-2">
                          {[...Array(r.rating || 5)].map((_, i) => <Star key={i} size={16} fill="currentColor" />)}
                        </div>
                        <p className="font-bold">{r.businessName}</p>
                        {r.comment ? <p className="text-sm text-gray-600 mt-1">&ldquo;{r.comment}&rdquo;</p> : null}
                        {/* r57: the business's reply, plain text (React escapes it). */}
                        {r.reply?.text ? (
                          <div className="mt-3 border-l-2 border-accent pl-4">
                            <p className="text-sm font-semibold text-gray-900">{t("dashboard.reviews.replyFrom", { name: r.businessName || "" })}</p>
                            {r.reply.at > 0 && (
                              <p className="text-xs text-gray-500">{t("dashboard.reviews.replyDate", { date: formatShortDate(locale, new Date(r.reply.at)) })}</p>
                            )}
                            <p className="mt-1 whitespace-pre-line break-words text-sm leading-relaxed text-gray-600">{r.reply.text}</p>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
          )}
          
          {activeTab === "settings" && (
            <motion.div key="settings" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-6">
              {/* The language switch, here and at the end of "More" on phones. */}
              <div className="card-soft flex max-w-4xl items-center justify-between gap-4 px-5 py-3 md:px-6">
                <p className="text-sm font-medium text-gray-800">{t("account.language")}</p>
                <LanguageSwitcher className="text-gray-800" />
              </div>
              <ProfilePage role="customer" onProfileSaved={(data) => setProfile((p: any) => ({ ...p, ...data }))} />
            </motion.div>
          )}
        </AnimatePresence>

      </main>
    </div>
  );
}

// r43: the label, the number (Inter 600, 28px, tabular) and an optional
// second line - never run together into one uppercase label.
function StatCard({ label, value, sub }: { icon?: React.ComponentType<{ size?: number; className?: string }>; label: string; value: string; sub?: string }) {
  return (
    <div className="card-soft p-4 md:p-5">
      <p className="text-sm font-medium text-gray-600">{label}</p>
      <p className="mt-1.5 font-inter text-[28px] font-semibold leading-none tabular-nums text-ink break-words">{value}</p>
      {sub && <p className="mt-2 text-sm text-gray-600">{sub}</p>}
    </div>
  );
}
