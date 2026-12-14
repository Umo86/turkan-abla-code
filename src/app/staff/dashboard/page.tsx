"use client";

import { useCallback, useState, useEffect } from "react";
import DashboardLoading from "@/components/DashboardLoading";
import { useLoadWatchdog } from "@/hooks/useLoadWatchdog";
import dynamic from "next/dynamic";
import TabSkeleton from "@/components/TabSkeleton";
import Link from "next/link";
import BrandMark from "@/components/BrandMark";
import { Calendar, CalendarOff, User, LogOut, Settings, Ticket } from "lucide-react";
import type { StaffTabId } from "@/lib/dashboardNav";
import MobileTabBar from "@/components/MobileTabBar";
import DashboardHelpLinks from "@/components/DashboardHelpLinks";
import BookingCalendar from "@/components/BookingCalendar";
const StaffProfileEditor = dynamic(() => import("@/components/StaffProfileEditor"), { loading: () => <TabSkeleton /> });
import { staffHoursMode } from "@/lib/bookableTeam";
import { staffCalendarHours, type DayHours } from "@/lib/availability";
const TimeOffManager = dynamic(() => import("@/components/TimeOffManager"), { loading: () => <TabSkeleton /> });
const VoucherRedemption = dynamic(() => import("@/components/VoucherRedemption"), { loading: () => <TabSkeleton /> });
const GiftCardRedemption = dynamic(() => import("@/components/GiftCardRedemption"), { loading: () => <TabSkeleton /> });
const ProfilePage = dynamic(() => import("@/components/ProfilePage"), { loading: () => <TabSkeleton /> });
import EmailVerificationBanner from "@/components/EmailVerificationBanner";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { Staff } from "@/context/BusinessContext";
import { createClient } from "@/utils/supabase/client";
import { useSupabaseUser } from "@/hooks/useSupabaseUser";
import { timezoneForCountry } from "@/lib/markets";
import { getSupabaseAccessToken, signOutWithSupabase } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { syncStaffServicesToCatalogue } from "@/lib/staffCatalogueSync";
import { useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { businessAuthMessages } from "@/lib/i18n/messages/businessAuth";

const messages = mergeMessages(commonMessages, businessAuthMessages);

// One list for the sidebar and the phone bar (they used to be written out
// twice). The page heading uses dash.title.<same>, worded to match (r29).
const staffTabs: { id: StaffTabId; labelKey: "dash.nav.calendar" | "dash.nav.timeOff" | "dash.nav.redeem" | "dash.nav.profile" | "dash.nav.settings"; icon: typeof Calendar }[] = [
  { id: "calendar", labelKey: "dash.nav.calendar", icon: Calendar },
  { id: "timeoff", labelKey: "dash.nav.timeOff", icon: CalendarOff },
  { id: "redeem", labelKey: "dash.nav.redeem", icon: Ticket },
  { id: "profile", labelKey: "dash.nav.profile", icon: User },
  { id: "settings", labelKey: "dash.nav.settings", icon: Settings },
];

export default function StaffDashboard() {
  const t = useT(messages);
  const { user, loading: authLoading } = useSupabaseUser();
  const isLoaded = !authLoading;
  const isSignedIn = Boolean(user);
  const [activeTab, setActiveTab] = useState<StaffTabId>("calendar");
  const [staffData, setStaffData] = useState<Staff | null>(null);
  // The opening hours of the business they work for (GET /api/staff/self).
  const [salonHours, setSalonHours] = useState<DayHours[] | null>(null);
  const [country, setCountry] = useState("GB");
  const [loading, setLoading] = useState(true);
  // The profile save result. Was a native alert(): suppressed in some in-app
  // browsers and English browser chrome over a Turkish page. Inline instead,
  // the banner pattern StaffManager uses.
  const [profileNotice, setProfileNotice] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  // Bumped by the loading watchdog to fetch again (r27: no endless spinner).
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn || !user) {
      window.location.href = "/staff/login";
      return;
    }
    const fetchStaffData = async () => {
      try {
        const supabase = createClient();
        const { data } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
        const extra = (data?.extra && typeof data.extra === "object" ? data.extra : {}) as Record<string, unknown>;
        if (data && data.role === "staff") {
          setStaffData({
            id: user.id as any,
            name: data.display_name || (user.user_metadata?.displayName as string) || "Staff Member",
            email: data.email || user.email || "",
            role: (extra.roleTitle as string) || "Staff",
            status: "Active",
            avatar: data.avatar || "",
            bio: (extra.bio as string) || "",
            services: (extra.services as Staff["services"]) || [],
            hoursMode: staffHoursMode(extra),
            // Their own hours only (r54 E20: no made-up week). "Same as
            // business hours" draws the salon's week, loaded below.
            hours: Array.isArray(extra.hours) ? (extra.hours as Staff["hours"]) : [],
          });
        } else {
          window.location.href = "/staff/login";
        }
      } catch (error) {
        console.error("Error fetching staff data:", error);
      } finally {
        setLoading(false);
      }
    };
    void fetchStaffData();
  }, [isLoaded, isSignedIn, user, loadAttempt]);

  useEffect(() => {
    if (!isLoaded || !isSignedIn || !user) return;
    let cancelled = false;
    (async () => {
      try {
        const token = await getSupabaseAccessToken();
        if (!token) return;
        const response = await fetch("/api/staff/self", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
        const result = await response.json().catch(() => ({}));
        if (!cancelled && response.ok && result.country) setCountry(result.country);
        if (!cancelled && response.ok && Array.isArray(result.businessHours)) setSalonHours(result.businessHours as DayHours[]);
      } catch {
        // The calendar falls back to a neutral grid; bookings still show.
      }
    })();
    return () => { cancelled = true; };
  }, [isLoaded, isSignedIn, user, loadAttempt]);
  const retryLoad = useCallback(() => setLoadAttempt((value) => value + 1), []);
  const loadWatch = useLoadWatchdog(loading || !staffData, retryLoad);

  if (loading || !staffData) {
    return <DashboardLoading label={t("state.loading")} stalled={loadWatch.stalled} onTryAgain={loadWatch.tryAgain} />;
  }

  const todayName = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: timezoneForCountry(country) }).format(new Date());
  const todayEntry = staffData.hours.find((h) => h.day === todayName);
  const shiftToday: "on" | "off" | null = staffData.hoursMode === "business" ? null : todayEntry?.isWorking ? "on" : "off";

  // The week their calendar draws: the salon's hours, or their own inside
  // the salon's - the booking engine's rule (r54 E20).
  const businessHours = staffCalendarHours(salonHours, staffData.hours as DayHours[], staffData.hoursMode === "custom" ? "custom" : "business") ?? undefined;

  return (
    <div className="studio-dashboard min-h-screen md:h-screen bg-gray-50 flex flex-col md:flex-row md:overflow-hidden">
      {/* Phone: slim header + sticky scrollable tab bar */}
      <div data-on-dark className="flex items-center justify-between gap-3 bg-black px-4 py-3 text-white md:hidden" data-dashboard-header="staff">
        {/* r28: one line each at 320px in either language, never stacked. */}
        <div className="min-w-0 flex-1">
          <Link href="/" className="inline-flex max-w-full items-center gap-2 whitespace-nowrap font-playfair text-lg font-bold tracking-wider"><BrandMark /><span className="truncate">Turkan Abla</span></Link>
          <p className="truncate whitespace-nowrap text-xs font-semibold uppercase tracking-wider text-accent" title={t("staff.portal")}>{t("staff.portal")}</p>
        </div>
        <button
          type="button"
          onClick={async () => {
            await signOutWithSupabase();
            window.location.href = "/staff/login";
          }}
          aria-label={t("nav.signOut")}
          title={t("nav.signOut")}
          className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded bg-white/10 px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-black btn-hover"
        >
          {/* The staff header has room: always labelled (r27). */}
          <LogOut size={18} aria-hidden="true" />
          <span className="text-xs font-semibold">{t("nav.signOut")}</span>
        </button>
      </div>
      <MobileTabBar
        label={t("staff.portal")}
        active={activeTab}
        onSelect={(id) => setActiveTab(id as typeof activeTab)}
        groups={[{ tabs: staffTabs.map(({ id, labelKey, icon }) => ({ id, label: t(labelKey), icon })) }]}
      />

      {/* Sidebar (desktop) */}
      <aside data-on-dark className="hidden md:flex w-64 bg-black text-white flex-col p-6 flex-shrink-0">
        <div className="text-2xl font-bold font-playfair tracking-wider mb-2">
          <Link href="/" className="inline-flex items-center gap-2.5"><BrandMark />Turkan Abla</Link>
        </div>
        <div className="text-accent text-xs tracking-wider uppercase font-semibold mb-12">
          {t("staff.portal")}
        </div>
        
        <nav aria-label={t("staff.portal")} className="flex-1 space-y-2">
          {staffTabs.map(({ id, labelKey, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              aria-current={activeTab === id ? "page" : undefined}
              className={`w-full min-h-[44px] text-left px-4 py-3 rounded-xl flex items-center gap-3 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${activeTab === id ? 'bg-white/15 text-accent' : 'hover:bg-white/5 text-gray-300'}`}
            >
              <Icon size={18} aria-hidden="true" /> {t(labelKey)}
            </button>
          ))}
        </nav>
        
        <div className="mt-auto">
          <DashboardHelpLinks variant="sidebar" className="mb-3" />
          <button 
            onClick={async () => {
              await signOutWithSupabase();
              window.location.href = "/staff/login";
            }}
            className="flex items-center gap-2 text-gray-400 hover:text-white transition text-sm"
          >
            <LogOut size={16} /> {t("nav.signOut")}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 md:overflow-y-auto px-4 pt-5 pb-[calc(88px+env(safe-area-inset-bottom))] md:p-10">
        <header className="flex flex-wrap justify-between items-center gap-3 mb-6 md:mb-10">
          <h1 className="text-2xl md:text-3xl font-playfair capitalize">
            {activeTab === "calendar"
              ? t("dash.title.calendar")
              : activeTab === "timeoff"
              ? t("dash.title.timeOff")
              : activeTab === "settings"
              ? t("dash.title.settings")
              : activeTab === "redeem"
              ? t("dash.title.redeem")
              : t("dash.title.profile")}
          </h1>
          <div className="flex items-center gap-4">
            {/* The Navbar renders null on /staff/dashboard, so without this the
                staff portal is the one surface with no way to change language. */}
            <LanguageSwitcher className="text-gray-700" />
            <div className="text-right">
              {/* The English sentinels set above are what gets written back by
                  the profile editor, so they are swapped for copy here only. */}
              <span className="font-medium block text-gray-800">
                {staffData.name === "Staff Member" ? t("dash.defaultName") : staffData.name}
              </span>
              <span className="text-xs text-gray-500 font-semibold">
                {staffData.role === "Staff" ? t("dash.defaultRole") : staffData.role}
              </span>
            </div>
          </div>
        </header>

        <EmailVerificationBanner />

        {activeTab === "calendar" && (
          <div className="card-soft p-4 md:p-6 flex flex-col h-full">
            <div className="mb-6 flex justify-between items-center flex-shrink-0">
              <h3 className="text-xl font-bold font-playfair">{t("dash.schedule")}</h3>
              {/* Only on a day they actually work (QA L15: shown on a closed
                  Sunday). Staff on "Same as business hours" have no own grid
                  here, so no badge rather than a guess. */}
              {shiftToday === "on" && (
                <span className="bg-green-50 text-green-700 px-3 py-1 rounded text-xs font-bold uppercase tracking-wider">
                  {t("dash.activeShift")}
                </span>
              )}
              {shiftToday === "off" && (
                <span className="bg-gray-100 text-gray-500 px-3 py-1 rounded text-xs font-bold uppercase tracking-wider">
                  {t("dash.offToday")}
                </span>
              )}
            </div>
            <div className="flex-1 min-h-0">
              <BookingCalendar hours={businessHours} mode="staff" />
            </div>
          </div>
        )}

        {activeTab === "timeoff" && (
          <div className="card-soft max-w-3xl p-4 md:p-6">
            <TimeOffManager />
          </div>
        )}

        {/* Vouchers and gift cards at the till (L9): staff with an active
            seat redeem for the business they work for. */}
        {activeTab === "redeem" && (
          <div className="max-w-3xl space-y-6">
            <VoucherRedemption />
            <GiftCardRedemption />
          </div>
        )}

        {activeTab === "profile" && profileNotice && (
          <div
            role={profileNotice.tone === "error" ? "alert" : "status"}
            className={`mb-4 max-w-5xl rounded-xl border px-4 py-3 text-sm ${profileNotice.tone === "error" ? "border-red-100 bg-red-50 text-red-600" : "border-green-100 bg-green-50 text-green-700"}`}
          >
            {profileNotice.text}
          </div>
        )}
        {activeTab === "profile" && (
          <div className="md:h-[750px] max-w-5xl">
            <StaffProfileEditor
              staffData={staffData}
              onSave={async (updated) => {
                setProfileNotice(null);
                try {
                  if (!user) return;
                  // Service-role route, NOT a client-side profiles.update: the
                  // security lockdown removed client write policies, so the old
                  // direct update returned 200 and saved nothing.
                  const token = await getSupabaseAccessToken();
                  if (!token) throw new Error(t("error.signInAgain"));
                  const headers = {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                    ...(await getAppCheckHeader().catch(() => ({}))),
                  };
                  // Catalogue FIRST, so the profile can be stored with the ids
                  // the catalogue actually assigned. Saving the profile first
                  // left the temporary "new-" ids on the row, and because those
                  // never match an existing catalogue row the next save created
                  // a duplicate - every time.
                  const reconciled = await syncStaffServicesToCatalogue(user.id, updated.services, headers);

                  const response = await fetch("/api/staff/self", {
                    method: "PATCH",
                    headers,
                    body: JSON.stringify({
                      name: updated.name,
                      role: updated.role,
                      bio: updated.bio || "",
                      avatar: updated.avatar || "",
                      services: reconciled,
                      hours: updated.hours,
                      ...(updated.hoursMode ? { hoursMode: updated.hoursMode } : {}),
                    }),
                  });
                  const result = await response.json().catch(() => ({}));
                  if (!response.ok) throw new Error(result.error || t("dash.saveFailed"));

                  setStaffData({ ...updated, services: reconciled });
                  setProfileNotice({ tone: "success", text: t("dash.saveSuccess") });
                } catch (error: unknown) {
                  console.error("Error saving profile", error);
                  setProfileNotice({ tone: "error", text: error instanceof Error ? error.message : t("dash.saveFailed") });
                }
              }}
            />
          </div>
        )}

        {activeTab === "settings" && (
          <div className="max-w-5xl">
            <ProfilePage role="staff" />
          </div>
        )}

        {/* Phone (r30): the staff bar has four tabs and no "More" sheet, so
            Help and Contact sit under the page; the sidebar has them on desktop. */}
        <DashboardHelpLinks variant="row" className="mt-10 border-t border-gray-200 pt-4 md:hidden" />
      </main>
    </div>
  );
}
