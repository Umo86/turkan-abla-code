"use client";

import { useEffect, useRef, useState } from "react";
import type { User } from "@/utils/supabase/client";
import { createClient } from "@/utils/supabase/client";
import { useEmailCodeLogin } from "@/hooks/useEmailCodeLogin";
import { getAppCheckHeader } from "@/lib/appCheck";
import { signOutWithSupabase } from "@/lib/supabaseAuth";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { adminMessages } from "@/lib/i18n/messages/admin";
import {
  LayoutDashboard,
  Users,
  Building2,
  CalendarClock,
  Gift,
  Tag,
  Percent,
  LogOut,
  ScrollText,
  BadgePoundSterling,
  Briefcase,
  MessageSquare,
  Megaphone,
  Mail,
  UserPlus,
  KeyRound,
  Camera,
  Coins,
} from "lucide-react";
import OverviewTab from "./components/OverviewTab";
import UsersTab from "./components/UsersTab";
import BusinessesTab from "./components/BusinessesTab";
import BookingsTab from "./components/BookingsTab";
import GiftCardsTab from "./components/GiftCardsTab";
import DiscountsTab from "./components/DiscountsTab";
import OffersTab from "./components/OffersTab";
import PartnerOffersTab from "./components/PartnerOffersTab";
import ContentTab from "./components/ContentTab";
import AuditTab from "./components/AuditTab";
import PricingTab from "./components/PricingTab";
import SmsTab from "./components/SmsTab";
import PlacementsTab from "./components/PlacementsTab";
import CampaignsTab from "./components/CampaignsTab";
import CrmAdminTab from "./components/CrmAdminTab";
import PartnerLeadsTab from "./components/PartnerLeadsTab";
import StripeSetupTab from "./components/StripeSetupTab";
import InstagramTab from "./components/InstagramTab";

const messages = mergeMessages(commonMessages, adminMessages);

type TabId =
  | "overview"
  | "users"
  | "businesses"
  | "bookings"
  | "giftcards"
  | "discounts"
  | "offers"
  | "partners"
  | "sms"
  | "placements"
  | "campaigns"
  | "crm"
  | "leads"
  | "stripeSetup"
  | "pricing"
  | "instagram"
  | "content" | "audit";

/** `id` is the local tab key; `labelKey` is what the sidebar renders. */
const NAV_ITEMS: { id: TabId; labelKey: keyof typeof adminMessages.en; icon: typeof LayoutDashboard }[] = [
  { id: "overview", labelKey: "nav.overview", icon: LayoutDashboard },
  { id: "users", labelKey: "nav.users", icon: Users },
  { id: "businesses", labelKey: "nav.businesses", icon: Building2 },
  { id: "bookings", labelKey: "nav.bookings", icon: CalendarClock },
  { id: "giftcards", labelKey: "nav.giftCards", icon: Gift },
  { id: "discounts", labelKey: "nav.discounts", icon: Percent },
  { id: "offers", labelKey: "nav.offers", icon: Tag },
  { id: "partners", labelKey: "nav.partners", icon: Briefcase },
  { id: "sms", labelKey: "nav.sms", icon: MessageSquare },
  { id: "placements", labelKey: "nav.placements", icon: Megaphone },
  { id: "campaigns", labelKey: "nav.campaigns", icon: Mail },
  { id: "crm", labelKey: "nav.crm", icon: Coins },
  { id: "leads", labelKey: "nav.leads", icon: UserPlus },
  { id: "stripeSetup", labelKey: "nav.stripeSetup", icon: KeyRound },
  { id: "pricing", labelKey: "nav.pricing", icon: BadgePoundSterling },
  { id: "instagram", labelKey: "nav.instagram", icon: Camera },
  { id: "content", labelKey: "nav.content", icon: ScrollText },
  { id: "audit", labelKey: "nav.audit", icon: ScrollText },
];

type AuthPhase = "checking" | "signed-out" | "verifying" | "denied" | "unavailable" | "ready";

export default function AdminPage() {
  const t = useT(messages);
  const [phase, setPhase] = useState<AuthPhase>("checking");
  const [user, setUser] = useState<User | null>(null);
  const [idToken, setIdToken] = useState("");
  // Why access was refused (e.g. "Verify the account email first."), shown on
  // the denied screen so a first-time admin is not left guessing.
  const [deniedReason, setDeniedReason] = useState("");
  const [activeTab, setActiveTab] = useState<TabId>("overview");

  // The access check, kept reachable from the sign-in flow (see there).
  const verifyRef = useRef<((nextUser: User | null, token: string | null) => Promise<void>) | null>(null);
  // Set once admin access is confirmed. A later TOKEN_REFRESHED / SIGNED_IN for
  // the same account then only swaps the token: re-running the full check put
  // the page back on the "checking access" screen every hour, unmounting the
  // open tab and throwing away whatever the admin was typing.
  const readyUidRef = useRef<string | null>(null);

  // Passwordless sign-in: email -> 6-digit code -> session. On success, run
  // the admin check straight away rather than waiting for a SIGNED_IN event:
  // Neon's auth adapter does not reliably deliver it to listeners in the same
  // tab, which left the panel sitting on the sign-in form.
  const login = useEmailCodeLogin(async () => {
    const { data } = await createClient().auth.getSession();
    await verifyRef.current?.(data.session?.user ?? null, data.session?.access_token ?? null);
  });

  useEffect(() => {
    const supabase = createClient();
    let active = true;

    const verify = async (nextUser: User | null, token: string | null) => {
      if (!active) return;
      if (!nextUser || !token) {
        readyUidRef.current = null;
        setUser(null);
        setIdToken("");
        setPhase("signed-out");
        return;
      }
      if (readyUidRef.current === nextUser.id) {
        setIdToken(token);
        return;
      }
      setUser(nextUser);
      setPhase("verifying");
      try {
        // Admin identity is profiles.extra.isAdmin, checked server-side by
        // requireAdmin - no custom-claim token refresh dance like Firebase had.
        const response = await fetch("/api/admin/bootstrap", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            ...(await getAppCheckHeader().catch(() => ({}))),
          },
        });
        const result = await response.json();
        if (!active) return;
        if (response.ok && result.admin) {
          readyUidRef.current = nextUser.id;
          setIdToken(token);
          setPhase("ready");
        } else {
          setDeniedReason(typeof result?.error === "string" ? result.error : "");
          setPhase(response.status === 401 || response.status === 403 || response.ok ? "denied" : "unavailable");
        }
      } catch {
        if (active) {
          setDeniedReason("");
          setPhase("unavailable");
        }
      }
    };

    verifyRef.current = verify;
    void supabase.auth.getSession().then(({ data }) => {
      void verify(data.session?.user ?? null, data.session?.access_token ?? null);
    });
    const { data: subscription } = supabase.auth.onAuthStateChange((event, session) => {
      // TOKEN_REFRESHED keeps idToken current so long admin sessions don't 401.
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "TOKEN_REFRESHED") {
        // The Neon adapter can announce SIGNED_IN before the session's JWT
        // exists; read it back rather than treating a missing token as
        // "signed out".
        void (async () => {
          let token = session?.access_token ?? null;
          if (session?.user && !token) token = (await supabase.auth.getSession()).data.session?.access_token ?? null;
          await verify(session?.user ?? null, token);
        })();
      }
    });
    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const handleSignOut = async () => {
    readyUidRef.current = null;
    // The shared sign-out: hands over a device job draft, removes the
    // registration device cookie (httpOnly, server-side), then signs out.
    await signOutWithSupabase();
    setPhase("signed-out");
  };

  const loginErrorText = !login.error
    ? ""
    : login.error === "login_failed" || login.error === "no_session" ? t("state.error")
    : login.error === "no_account" || login.error === "access_denied"
      ? t("shell.signInFailed")
      : login.error === "invalid_code"
        ? t("login.code.invalid")
        : t("login.code.sendFailed");

  if (phase === "checking" || phase === "verifying") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <p className="text-sm text-gray-500">{t("shell.checkingAccess")}</p>
      </div>
    );
  }

  if (phase === "signed-out") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (login.step === "email") void login.sendCode();
            else void login.submitCode();
          }}
          className="bg-white rounded-2xl shadow-sm p-8 w-full max-w-sm space-y-4"
        >
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-xl font-bold text-gray-900">{t("shell.signInTitle")}</h1>
            <LanguageSwitcher className="text-gray-700" size="compact" />
          </div>
          {loginErrorText && <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm">{loginErrorText}</div>}
          {login.step === "email" ? (
            <label className="block text-sm">
              <span className="text-gray-600">{t("shell.email")}</span>
              <input
                type="email"
                required
                value={login.email}
                onChange={(e) => login.setEmail(e.target.value)}
                className="w-full mt-1 px-3 py-2 border border-gray-300 rounded-xl"
              />
            </label>
          ) : (
            <>
              <p className="text-sm text-gray-600">{t("login.code.sentTo", { email: login.email })}</p>
              <label className="block text-sm">
                <span className="text-gray-600">{t("login.code.label")}</span>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  value={login.code}
                  onChange={(e) => login.setCode(e.target.value.replace(/\D/g, ""))}
                  className="w-full mt-1 px-3 py-2 border border-gray-300 rounded-xl tracking-[0.4em] text-center font-mono"
                />
              </label>
            </>
          )}
          <button
            type="submit"
            disabled={login.loading}
            className="w-full py-3 bg-black text-white font-semibold rounded-xl disabled:opacity-50 btn-hover"
          >
            {login.loading
              ? t("shell.signingIn")
              : login.step === "email"
                ? t("login.code.sendButton")
                : t("login.code.submit")}
          </button>
          {login.step === "code" && (
            <div className="flex items-center justify-between text-xs text-gray-500">
              <button
                type="button"
                disabled={login.resendWait > 0 || login.loading}
                onClick={() => void login.sendCode()}
                className="underline disabled:no-underline disabled:opacity-60"
              >
                {login.resendWait > 0
                  ? t("login.code.resendWait", { seconds: login.resendWait })
                  : t("login.code.resend")}
              </button>
              <button type="button" onClick={login.backToEmail} className="underline">
                {t("login.code.changeEmail")}
              </button>
            </div>
          )}
        </form>
      </div>
    );
  }

  if (phase === "unavailable") return (
    <main className="grid min-h-screen place-content-center gap-4 text-center">
      <p role="alert">{t("state.error")}</p>
      <button className="btn-rose" onClick={() => window.location.reload()}>{t("action.retry")}</button>
    </main>
  );
  if (phase === "denied") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
        <div className="bg-white rounded-2xl shadow-sm p-8 w-full max-w-sm space-y-4 text-center">
          <div className="flex justify-center">
            <LanguageSwitcher className="text-gray-700" size="compact" />
          </div>
          <p className="text-gray-900 font-semibold">{t("shell.denied")}</p>
          <p className="text-sm text-gray-500">{user?.email}</p>
          {deniedReason && <p className="text-xs text-gray-500">{deniedReason}</p>}
          <button onClick={handleSignOut} className="w-full py-3 bg-gray-100 text-gray-700 font-semibold rounded-xl btn-hover">
            {t("nav.signOut")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="studio-dashboard min-h-screen flex flex-col md:flex-row bg-gray-50">
      <aside className="w-full md:w-64 bg-black text-white flex flex-col p-3 md:p-5">
        <div className="mb-3 md:mb-8">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-lg font-bold">{t("shell.title")}</h2>
            {/* The Navbar returns null on /gs, so the switcher lives here. */}
            <LanguageSwitcher className="text-white" size="compact" />
          </div>
          <p className="hidden md:block text-xs text-white/50 mt-1">{t("shell.subtitle")}</p>
        </div>
        {/* Phone: the tabs become a horizontally scrolling strip under the title. */}
        <nav className="flex-1 flex md:block gap-1 md:gap-0 overflow-x-auto md:overflow-visible pb-2 md:pb-0 md:space-y-1">
          {NAV_ITEMS.map(({ id, labelKey, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`shrink-0 md:w-full flex min-h-[44px] items-center gap-2 md:gap-3 px-3 py-2 rounded-xl text-sm font-medium whitespace-nowrap transition ${
                activeTab === id ? "bg-white/15 text-accent" : "text-white/85 hover:bg-white/5"
              }`}
            >
              <Icon size={18} />
              {t(labelKey)}
            </button>
          ))}
        </nav>
        <button onClick={handleSignOut} className="flex min-h-[44px] items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium text-white/85 hover:bg-white/5 self-start md:self-auto">
          <LogOut size={18} />
          {t("nav.signOut")}
        </button>
      </aside>
      <main className="flex-1 min-w-0 overflow-y-auto p-4 md:p-8 bg-gray-50">
        {activeTab === "overview" && <OverviewTab idToken={idToken} />}
        {activeTab === "users" && <UsersTab idToken={idToken} />}
        {activeTab === "businesses" && <BusinessesTab idToken={idToken} />}
        {activeTab === "bookings" && <BookingsTab idToken={idToken} />}
        {activeTab === "giftcards" && <GiftCardsTab idToken={idToken} />}
        {activeTab === "discounts" && <DiscountsTab idToken={idToken} />}
        {activeTab === "offers" && <OffersTab idToken={idToken} />}
        {activeTab === "partners" && <PartnerOffersTab idToken={idToken} />}
        {activeTab === "sms" && <SmsTab idToken={idToken} />}
        {activeTab === "placements" && <PlacementsTab idToken={idToken} />}
        {activeTab === "campaigns" && <CampaignsTab idToken={idToken} />}
        {activeTab === "crm" && <CrmAdminTab idToken={idToken} />}
        {activeTab === "leads" && <PartnerLeadsTab idToken={idToken} />}
        {activeTab === "stripeSetup" && <StripeSetupTab idToken={idToken} />}
        {activeTab === "pricing" && <PricingTab idToken={idToken} />}
        {activeTab === "instagram" && <InstagramTab idToken={idToken} />}
        {activeTab === "content" && <ContentTab idToken={idToken} />}
        {activeTab === "audit" && <AuditTab idToken={idToken} />}
      </main>
    </div>
  );
}
