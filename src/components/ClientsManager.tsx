"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Search, Plus, X, Calendar, Star, Package, Clock, Phone, Mail, Award, MessageSquare, ChevronRight, Edit3, CalendarPlus, Tag, AlertTriangle, UserPlus, Upload } from "lucide-react";
import PersonAvatar from "@/components/profile/PersonAvatar";
import { motion, AnimatePresence } from "framer-motion";
import { useBusinessContext, Client } from "@/context/BusinessContext";
import DeleteConfirmationModal from "./DeleteConfirmationModal";
import { getSupabaseUser, getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { saveInSubcollection, deleteFromSubcollection, newSubcollectionId } from "@/lib/businessData";
import { bookingMinor, subscribeBusinessBookings, type Booking, type BookingStatus } from "@/lib/bookings";
import { clientSpendMinor } from "@/lib/money";
import { searchIncludes } from "@/lib/textSearch";
import { canonicalPhone } from "@/lib/accountIdentity";
import { fetchReviewsForBusinessOwner, type Review } from "@/lib/reviews";
import { getClientSegments, SEGMENT_STYLES, SEGMENT_LABEL_KEYS } from "@/lib/clientSegments";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { formatMoney, formatShortDate } from "@/lib/i18n/format";
import { commonMessages } from "@/lib/i18n/messages/common";
import {
  peopleMessages,
  type PaymentStatusLabelKey,
  type SegmentLabelKey,
} from "@/lib/i18n/messages/people";
// segment.* lives in the validation namespace (it belongs to the pure helper in
// src/lib/clientSegments.ts), and status.* lives in the booking namespace - both
// are shared with screens outside this dashboard, so neither is duplicated here.
import { validationMessages } from "@/lib/i18n/messages/validation";
import { crmMessages } from "@/lib/i18n/messages/crm";
import ClientMarketingPanel from "@/components/crm/ClientMarketingPanel";
import CustomerCardPanel from "@/components/profile/CustomerCardPanel";
import { crmFetch, isEmailMarketable, isSmsMarketable, type CrmClientMarketing, type CrmConsentInfo } from "@/lib/crm/crmClient";
import { bookingMessages, type BookingStatusLabelKey } from "@/lib/i18n/messages/booking";

const messages = mergeMessages(
  mergeMessages(mergeMessages(mergeMessages(commonMessages, peopleMessages), validationMessages), bookingMessages),
  crmMessages
);

type MarketingFilter = "all" | "email" | "sms" | "none";

/** The status VALUE is stored and compared; only the label changes language. */
const STATUS_LABEL_KEYS: Record<BookingStatus, BookingStatusLabelKey> = {
  booked: "status.booked",
  confirmed: "status.confirmed",
  completed: "status.completed",
  cancelled: "status.cancelled",
  no_show: "status.no_show",
};

/** Same rule for `orders.payment_status`. Unknown values fall back to the raw value. */
const PAYMENT_STATUS_LABEL_KEYS: Record<string, PaymentStatusLabelKey> = {
  pending: "paymentStatus.pending",
  paid: "paymentStatus.paid",
  failed: "paymentStatus.failed",
  expired: "paymentStatus.expired",
  not_required: "paymentStatus.not_required",
};

/** `client.source` is persisted ("Online" / "Walk-in") and drives the badge colour. */
const SOURCE_LABEL_KEYS: Record<string, "clients.source.online" | "clients.source.walkIn" | "clients.source.manual" | "clients.source.import"> = {
  Online: "clients.source.online",
  "Walk-in": "clients.source.walkIn",
  // A booking the business typed into its calendar (QA M11), and CSV imports.
  Manual: "clients.source.manual",
  Import: "clients.source.import",
};

type ProfileTab = "appointments" | "products" | "reviews" | "notes" | "details";

type ProfileTabLabelKey =
  | "clients.tab.appointments"
  | "clients.tab.products"
  | "clients.tab.reviews"
  | "clients.tab.details"
  | "clients.tab.notes";

const PROFILE_TABS: { id: ProfileTab; labelKey: ProfileTabLabelKey }[] = [
  { id: "appointments", labelKey: "clients.tab.appointments" },
  { id: "products", labelKey: "clients.tab.products" },
  { id: "reviews", labelKey: "clients.tab.reviews" },
  { id: "details", labelKey: "clients.tab.details" },
  { id: "notes", labelKey: "clients.tab.notes" },
];

/** The slice of an /api/orders row the purchases tab renders. */
type ClientOrder = {
  id: string;
  createdAt: number;
  paymentStatus: string;
  customerEmail?: string;
  lines: { name: string; sku: string; quantity: number; totalMinor: number }[];
  quote: { currency?: string; totalMinor?: number };
};

export default function ClientsManager({
  onBookNow,
  startAdding,
  marketing,
  onMarketingChange,
  onImport,
}: {
  startAdding?: boolean;
  onBookNow?: (client: Client, previous?: Booking) => void;
  /** CRM: per-client consent / opt-out state from /api/crm/overview. */
  marketing?: Record<string, CrmClientMarketing>;
  onMarketingChange?: (clientId: string, channel: "email" | "sms", consent: CrmConsentInfo) => void;
  onImport?: () => void;
}) {
  const { clients, setClients, currency, country, businessName } = useBusinessContext();
  const [marketingFilter, setMarketingFilter] = useState<MarketingFilter>("all");
  const [tagFilter, setTagFilter] = useState("");
  const t = useT(messages);
  const { locale } = useLocale();
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(Boolean(startAdding));
  const [activeProfileTab, setActiveProfileTab] = useState<ProfileTab>("appointments");
  const [isEditingNotes, setIsEditingNotes] = useState(false);
  const [tempNotes, setTempNotes] = useState("");
  const [isEditingDetails, setIsEditingDetails] = useState(false);
  const [tempDetails, setTempDetails] = useState({ name: "", email: "", phone: "", birthday: "", tags: "", referredBy: "", allergies: "", patchTestDate: "" });
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [orders, setOrders] = useState<ClientOrder[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  // Replaces the two native alert() calls in the details editor - a blocking OS
  // dialog is suppressed outright in some in-app browsers.
  const [formError, setFormError] = useState("");
  // Client saves used to fail silently (console only) - the row looked saved
  // and was gone on the next reload.
  const [pageError, setPageError] = useState("");

  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [clientToDelete, setClientToDelete] = useState<Client | null>(null);

  const [businessId, setBusinessId] = useState<string | null>(null);

  /** Display-only. The stored value stays the yyyy-MM-dd (or ISO) string it was. */
  const showDate = (value: string | number) => {
    const date = typeof value === "number" ? new Date(value) : new Date(`${value}`.length === 10 ? `${value}T12:00:00` : value);
    return Number.isNaN(date.getTime()) ? String(value) : formatShortDate(locale, date);
  };

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;
    (async () => {
      const user = await getSupabaseUser();
      const uid = user?.id;
      if (!uid || cancelled) return;
      setBusinessId(uid);
      unsubscribe = subscribeBusinessBookings(uid, setBookings);
      // Purchases + reviews for the client-360 drawer tabs, one fetch each.
      // Orders come via the API (it resolves customerEmail server-side);
      // reviews are public-read under RLS.
      try {
        const token = await getSupabaseAccessToken();
        if (token) {
          const response = await fetch("/api/orders", { headers: { Authorization: `Bearer ${token}` } });
          const result = await response.json();
          if (response.ok && !cancelled) setOrders(result.orders || []);
        }
      } catch (err) {
        console.error("Error fetching orders for CRM:", err);
      }
      try {
        // Owner read (base table under RLS): keeps customer_id so reviews can
        // be linked to client records; the public view omits it.
        const rows = await fetchReviewsForBusinessOwner(uid);
        if (!cancelled) setReviews(rows);
      } catch (err) {
        console.error("Error fetching reviews for CRM:", err);
      }
    })();
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  // The client panel behaves like a dialog (QA C6): Escape and the phone's
  // back gesture close it, instead of leaving the page.
  const panelOpen = Boolean(selectedClient);
  const deleteModalOpenRef = useRef(false);
  useEffect(() => {
    deleteModalOpenRef.current = deleteModalOpen;
  }, [deleteModalOpen]);
  const closeClientPanel = () => {
    setSelectedClient(null);
    setIsEditingNotes(false);
  };
  // Dialog focus and scroll (QA C6, checker): focus moves into the panel,
  // Tab stays inside it, the page behind does not scroll, and focus returns
  // to whatever opened it.
  const panelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!panelOpen) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusables = () =>
      Array.from(
        panelRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? []
      ).filter((el) => el.offsetParent !== null);
    const frame = window.requestAnimationFrame(() => {
      if (panelRef.current && !panelRef.current.contains(document.activeElement)) (focusables()[0] ?? panelRef.current).focus();
    });
    const onTab = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || deleteModalOpenRef.current || !panelRef.current) return;
      const items = focusables();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!panelRef.current.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onTab);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onTab);
      document.body.style.overflow = previousOverflow;
      if (opener && opener.isConnected) opener.focus();
    };
  }, [panelOpen]);
  useEffect(() => {
    if (!panelOpen) return;
    window.history.pushState({ ...(window.history.state || {}), taClientPanel: true }, "");
    const onPop = () => {
      setSelectedClient(null);
      setIsEditingNotes(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !deleteModalOpenRef.current) onPop();
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("keydown", onKey);
      // Closed by a button or Escape: drop the history entry the panel added.
      if (window.history.state?.taClientPanel) window.history.back();
    };
  }, [panelOpen]);

  // Completed bookings per email, in minor units, for the exact lifetime
  // spend (QA C4): legacy rows store whole pounds only.
  const completedSpendByEmail = useMemo(() => {
    const map = new Map<string, { minor: number; count: number }>();
    for (const b of bookings) {
      if (b.status !== "completed") continue;
      const email = (b.customerEmail || "").toLowerCase().trim();
      if (!email) continue;
      const entry = map.get(email) || { minor: 0, count: 0 };
      entry.minor += bookingMinor(b);
      entry.count += 1;
      map.set(email, entry);
    }
    return map;
  }, [bookings]);
  const spendMinorOf = (client: Client) => {
    const agg = completedSpendByEmail.get((client.email || "").toLowerCase().trim());
    return clientSpendMinor({ storedMinor: client.totalSpentMinor ?? null, storedMajor: client.totalSpent, bookingsMinor: agg?.minor ?? 0, bookingsCount: agg?.count ?? 0 });
  };

  const clientBookings = selectedClient
    ? bookings
        .filter((b) => selectedClient.email?.trim()
          ? b.customerEmail?.toLowerCase().trim() === selectedClient.email.toLowerCase().trim()
          : Boolean(selectedClient.phone?.replace(/\D/g, "")) &&
            b.customerPhone?.replace(/\D/g, "") === selectedClient.phone.replace(/\D/g, "") &&
            b.customerName.trim().toLowerCase() === selectedClient.name.trim().toLowerCase())
        .sort((a, b) => b.start - a.start)
    : [];

  const clientOrders = selectedClient
    ? orders
        .filter((order) => (order.customerEmail || "").toLowerCase() === (selectedClient.email || "").toLowerCase().trim() && (selectedClient.email || "").trim() !== "")
        .sort((a, b) => b.createdAt - a.createdAt)
    : [];

  // The bridge from a CRM row (email-keyed) to the auth account (uuid-keyed):
  // any of the client's bookings carries both, so reviews can be matched.
  const clientCustomerId = clientBookings.find((b) => b.customerId)?.customerId || "";
  const clientReviews = clientCustomerId ? reviews.filter((review) => review.customerId === clientCustomerId) : [];

  // Filtering: text search, then the CRM marketing and tag filters.
  const allTags = [...new Set(clients.flatMap((c) => (Array.isArray(c.tags) ? c.tags : [])))].sort((a, b) => a.localeCompare(b));
  const term = searchTerm.toLowerCase();
  const filteredClients = clients.filter((c) => {
    // Names and tags Turkish-aware ("ipek" finds "İpek", QA H9); phone
    // digits match with or without spaces.
    const digits = searchTerm.replace(/[^\d+]/g, "");
    const matchesText =
      searchIncludes(c.name, searchTerm) ||
      (c.email || "").toLowerCase().includes(term) ||
      (c.phone || "").includes(searchTerm) ||
      (digits.length >= 3 && (c.phone || "").replace(/[^\d+]/g, "").includes(digits)) ||
      (Array.isArray(c.tags) && c.tags.some((tag) => searchIncludes(tag, searchTerm)));
    if (!matchesText) return false;
    if (tagFilter && !(Array.isArray(c.tags) && c.tags.includes(tagFilter))) return false;
    const m = marketing?.[String(c.id)];
    if (marketingFilter === "email" && !isEmailMarketable(m)) return false;
    if (marketingFilter === "sms" && !isSmsMarketable(m)) return false;
    if (marketingFilter === "none" && (isEmailMarketable(m) || isSmsMarketable(m))) return false;
    return true;
  });

  // New Client Form State
  const [newClient, setNewClient] = useState({
    name: "", email: "", phone: "", birthday: "", referredBy: "", consentEmail: false, consentSms: false
  });

  const handleAddClient = (e: React.FormEvent) => {
    e.preventDefault();
    const created: Client = {
      // "new-" prefix tells saveInSubcollection to INSERT: the clients table
      // generates its own uuid, so a made-up id would be a doomed UPDATE.
      id: newSubcollectionId(),
      // Trimmed, and one canonical phone form like sign-up and import
      // (QA M1, M2); a number that cannot be parsed is kept as typed.
      name: newClient.name.trim().replace(/\s+/g, " "),
      email: newClient.email.trim().toLowerCase(),
      phone: canonicalPhone(newClient.phone, country) || newClient.phone.trim(),
      avatar: "", // Placeholder
      source: "Walk-in", // Manually added by business defaults to Walk-in
      createdAt: new Date().toISOString().split("T")[0],
      birthday: newClient.birthday || null,
      totalSpent: 0,
      visitCount: 0,
      cancelCount: 0,
      noShowCount: 0,
      loyaltyPoints: 0,
      status: "Regular",
      lastVisit: "Never",
      history: [],
      noShowRate: "0%",
      appointments: [],
      products: [],
      reviews: [],
      notes: "",
      referredBy: newClient.referredBy || "",
      tags: [],
    };
    const wanted = { email: newClient.consentEmail && Boolean(newClient.email.trim()), sms: newClient.consentSms && Boolean(newClient.phone.trim()) };
    setClients((current) => [created, ...current]);
    setPageError("");
    if (businessId) {
      saveInSubcollection(businessId, "clients", created.id.toString(), created)
        .then((realId) => {
          if (!realId) return;
          setClients((current) => current.map((c) => (c.id === created.id ? { ...c, id: realId } : c)));
          // Consent ticked in the form: recorded server-side with an audit
          // event (the tick is the owner's attestation).
          for (const channel of ["email", "sms"] as const) {
            if (!wanted[channel]) continue;
            crmFetch("/api/crm/consent", { body: { clientId: realId, channel, granted: true, attest: true } })
              .then(() => onMarketingChange?.(String(realId), channel, { status: "granted", source: "manual", grantedAt: new Date().toISOString() }))
              .catch((error) => setPageError(error instanceof Error ? error.message : t("clients.error.saveFailed")));
          }
          // An open details panel holds its own copy: without the real id its
          // next edit would INSERT a second row.
          setSelectedClient((current) => (current && current.id === created.id ? { ...current, id: realId } : current));
        })
        .catch((error) => {
          console.error(error);
          setClients((current) => current.filter((c) => c.id !== created.id));
          setPageError(t("clients.error.saveFailed"));
        });
    }
    setIsAddModalOpen(false);
    setNewClient({ name: "", email: "", phone: "", birthday: "", referredBy: "", consentEmail: false, consentSms: false });
  };

  const sourceLabel = (source: string | undefined) =>
    source && SOURCE_LABEL_KEYS[source] ? t(SOURCE_LABEL_KEYS[source]) : source || "";

  return (
    <div className="flex h-full relative">

      {/* Main Directory Area */}
      <div className={`flex-1 min-w-0 flex flex-col transition-all duration-300 ${selectedClient ? 'lg:pr-[500px]' : ''}`}>
        {pageError && (
          <div role="alert" className="mb-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-600">
            {pageError}
          </div>
        )}

        <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
          <h2 className="text-xl font-bold">{t("clients.title")}</h2>
          <div className="flex flex-wrap gap-2">
            {onImport && (
              <button
                type="button"
                onClick={onImport}
                className="min-h-[44px] border border-gray-200 bg-white text-gray-800 px-4 py-2 rounded-xl flex items-center gap-2 text-sm font-medium transition btn-hover"
              >
                <Upload size={16} /> {t("clients.import")}
              </button>
            )}
            <button
              onClick={() => setIsAddModalOpen(true)}
              className="min-h-[44px] bg-rose text-white px-4 py-2 rounded-xl flex items-center gap-2 text-sm font-medium transition btn-hover"
            >
              <Plus size={16} /> {t("clients.add")}
            </button>
          </div>
        </div>

        {/* Search Bar */}
        <div className="relative mb-6">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" size={18} />
          <input
            type="text"
            placeholder={t("clients.searchPlaceholder")}
            value={searchTerm || ''}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-12 pr-4 py-3 bg-white border border-gray-200 rounded-xl focus:outline-none focus:border-accent text-sm shadow-sm transition"
          />
        </div>

        {marketing && (
          <div className="mb-4 flex flex-col gap-2 sm:flex-row">
            <label className="flex-1">
              <span className="sr-only">{t("clients.filter.label")}</span>
              <select
                value={marketingFilter}
                onChange={(e) => setMarketingFilter(e.target.value as MarketingFilter)}
                className="min-h-[44px] w-full rounded-xl border border-gray-200 bg-white px-3 text-sm"
              >
                <option value="all">{t("clients.filter.all")}</option>
                <option value="email">{t("clients.filter.email")}</option>
                <option value="sms">{t("clients.filter.sms")}</option>
                <option value="none">{t("clients.filter.none")}</option>
              </select>
            </label>
            {allTags.length > 0 && (
              <label className="flex-1">
                <span className="sr-only">{t("clients.filter.tag")}</span>
                <select value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} className="min-h-[44px] w-full rounded-xl border border-gray-200 bg-white px-3 text-sm">
                  <option value="">{t("clients.filter.anyTag")}</option>
                  {allTags.map((tag) => (
                    <option key={tag} value={tag}>{tag}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}

        {/* Clients Table */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden flex-1">
          <table className="table-stack w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50 text-gray-500 text-sm border-b border-gray-100">
                <th className="p-4 font-medium">{t("clients.col.client")}</th>
                <th className="p-4 font-medium hidden md:table-cell">{t("clients.col.contact")}</th>
                <th className="p-4 font-medium hidden lg:table-cell">{t("clients.col.source")}</th>
                <th className="p-4 font-medium">{t("clients.col.totalSpent")}</th>
                <th className="p-4 font-medium text-right">{t("clients.col.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {filteredClients.map((client) => (
                <tr key={client.id} className="border-b border-gray-50 hover:bg-gray-50 transition cursor-pointer group" onClick={() => setSelectedClient(client)}>
                  <td className="p-4">
                    <div className="flex items-center gap-3">
                      <PersonAvatar value={client.avatar} name={client.name} size={40} />
                      <div>
                        <div className="font-bold text-gray-900 flex items-center gap-2 flex-wrap">
                          {client.name}
                          {getClientSegments(client).map((seg) => (
                            <span key={seg} className={`text-[12px] px-1.5 py-0.5 rounded font-semibold border ${SEGMENT_STYLES[seg]}`}>
                              {t(SEGMENT_LABEL_KEYS[seg] as SegmentLabelKey)}
                            </span>
                          ))}
                        </div>
                        <div className="text-xs text-gray-500 mt-0.5 flex items-center gap-2 flex-wrap">
                          <span>{client.createdAt ? t("clients.addedOn", { date: showDate(client.createdAt) }) : ""}</span>
                          {isEmailMarketable(marketing?.[String(client.id)]) && (
                            <span title={t("clients.badge.email")} aria-label={t("clients.badge.email")} className="inline-flex items-center gap-0.5 rounded bg-green-50 px-1.5 py-0.5 text-green-700"><Mail size={12} aria-hidden /></span>
                          )}
                          {isSmsMarketable(marketing?.[String(client.id)]) && (
                            <span title={t("clients.badge.sms")} aria-label={t("clients.badge.sms")} className="inline-flex items-center gap-0.5 rounded bg-green-50 px-1.5 py-0.5 text-green-700"><MessageSquare size={12} aria-hidden /></span>
                          )}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td data-label={t("clients.col.contact")} className="p-4 text-sm text-gray-500 hidden md:table-cell">
                    <div>{client.email}</div>
                    <div className="text-xs">{client.phone}</div>
                  </td>
                  <td data-label={t("clients.col.source")} className="p-4 hidden lg:table-cell">
                    <span className={`inline-block whitespace-nowrap text-xs px-2 py-1 rounded font-medium ${client.source === 'Online' ? 'bg-accent/10 text-accent-ink border border-accent/30' : 'bg-blue-50 text-blue-600 border border-blue-100'}`}>
                      {sourceLabel(client.source)}
                    </span>
                  </td>
                  <td data-label={t("clients.col.totalSpent")} className="p-4 font-semibold text-gray-900">
                    {formatMoney(spendMinorOf(client), currency)}
                  </td>
                  <td className="p-4 text-right">
                    <button type="button" className="text-rose text-sm font-medium hover:underline focus-visible:underline transition min-h-[44px] flex items-center justify-end gap-1 ml-auto">
                      {t("clients.viewProfile")} <ChevronRight size={16} />
                    </button>
                  </td>
                </tr>
              ))}
              {filteredClients.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-gray-500">
                    {searchTerm.trim()
                      ? t("clients.noneMatching", { term: searchTerm.trim() })
                      : clients.length === 0
                        ? t("clients.noneYet")
                        : t("clients.noneInView")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Slide-over Profile Panel */}
      <AnimatePresence>
        {selectedClient && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={closeClientPanel}
              className="fixed inset-0 bg-black/20 z-40 lg:hidden"
            />

            <motion.div
              initial={{ x: "100%", opacity: 0.5 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: "100%", opacity: 0.5 }}
              transition={{ type: "spring", damping: 25, stiffness: 200 }}
              ref={panelRef}
              tabIndex={-1}
              role="dialog"
              aria-modal="true"
              aria-labelledby="client-panel-name"
              data-sheet-open
              // A full-screen sheet on phones (dvh, so the browser bar never
              // hides the bottom), a 500px slide-over from sm up (QA C6).
              className="fixed inset-0 sm:inset-auto sm:top-0 sm:right-0 h-[100dvh] w-full sm:max-w-[500px] bg-white shadow-2xl sm:border-l border-gray-200 z-50 flex flex-col overflow-hidden"
            >
              {/* Profile Header: name and Close on one row (Close can never
                  be pushed off-screen), actions wrap on the row below. */}
              <div className="shrink-0 border-b border-gray-100 px-4 pb-4 pt-[max(env(safe-area-inset-top),1rem)] sm:px-6 sm:pt-6">
                <div className="flex items-start gap-3">
                  <span className="shrink-0 sm:hidden"><PersonAvatar value={selectedClient.avatar} name={selectedClient.name} size={56} /></span>
                  <span className="hidden shrink-0 sm:block"><PersonAvatar value={selectedClient.avatar} name={selectedClient.name} size={80} /></span>
                  <div className="min-w-0 flex-1">
                    <h2 id="client-panel-name" className="text-xl sm:text-2xl font-bold font-playfair text-gray-900 break-words">{selectedClient.name}</h2>
                    <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs text-gray-500 font-medium bg-gray-100 px-2 py-0.5 rounded border border-gray-200">
                        {t("clients.sourceUser", { source: sourceLabel(selectedClient.source) })}
                      </span>
                      {getClientSegments(selectedClient).map((seg) => (
                        <span key={seg} className={`text-[12px] px-2 py-0.5 rounded font-semibold border ${SEGMENT_STYLES[seg]}`}>
                          {t(SEGMENT_LABEL_KEYS[seg] as SegmentLabelKey)}
                        </span>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={closeClientPanel}
                    aria-label={t("action.close")}
                    className="shrink-0 flex h-11 w-11 items-center justify-center bg-gray-100 text-gray-600 rounded-full transition btn-hover"
                  >
                    <X size={20} />
                  </button>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {onBookNow && (
                    <button
                      type="button"
                      onClick={() => onBookNow(selectedClient, clientBookings.find(b => b.status === "completed"))}
                      className="min-h-[44px] bg-accent/10 text-accent-ink font-bold px-4 py-2 rounded-lg text-xs tracking-wider uppercase transition shadow-sm flex items-center gap-1.5 btn-hover"
                    >
                      <CalendarPlus size={14} /> {t("clients.bookNow")}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setClientToDelete(selectedClient);
                      setDeleteModalOpen(true);
                    }}
                    className="min-h-[44px] bg-red-50 hover:bg-red-100 text-red-600 font-bold px-4 py-2 rounded-lg text-xs tracking-wider uppercase transition shadow-sm"
                  >
                    {t("action.delete")}
                  </button>
                </div>
              </div>

              {/* Profile Details Container */}
              <div className="flex-1 overflow-y-auto pt-6 pb-[max(env(safe-area-inset-bottom),1.5rem)] px-4 sm:px-6">

                {/* r39: the customer's own Turkan Abla profile - only for a
                    client with an account and a booking here (the API
                    refuses anyone else). */}
                {clientCustomerId && <CustomerCardPanel customerId={clientCustomerId} />}

                {/* Meta Info */}
                <div className="grid grid-cols-2 gap-4 mb-8">
                  <div className="flex items-center gap-2 text-sm text-gray-600">
                    <Mail size={16} className="text-gray-500" /> {selectedClient.email || t("clients.noEmail")}
                  </div>
                  <div className="flex items-center gap-2 text-sm text-gray-600">
                    <Phone size={16} className="text-gray-500" /> {selectedClient.phone || t("clients.noPhone")}
                  </div>
                  <div className="flex items-center gap-2 text-sm text-gray-600">
                    <Calendar size={16} className="text-gray-500" />
                    {selectedClient.birthday
                      ? t("clients.bornOn", { date: showDate(selectedClient.birthday) })
                      : t("clients.noBirthday")}
                  </div>
                  <div className="flex items-center gap-2 text-sm text-gray-600">
                    <Clock size={16} className="text-gray-500" />
                    {selectedClient.createdAt ? t("clients.joinedOn", { date: showDate(selectedClient.createdAt) }) : ""}
                  </div>
                </div>

                {/* Key Metrics Grid */}
                <div className="grid grid-cols-2 gap-3 mb-8">
                  <div className="bg-gray-50 p-4 rounded-xl border border-gray-100 text-center">
                    <div className="text-xs text-gray-500 font-medium mb-1">{t("clients.stat.lifetimeSpend")}</div>
                    <div className="text-lg font-bold">
                      {formatMoney(spendMinorOf(selectedClient), currency)}
                    </div>
                  </div>
                  <div className="bg-gray-50 p-4 rounded-xl border border-gray-100 text-center">
                    <div className="text-xs text-gray-500 font-medium mb-1 flex items-center justify-center gap-1"><Award size={12}/> {t("clients.stat.visits")}</div>
                    <div className="text-lg font-bold text-accent-ink">{selectedClient.visitCount || 0}</div>
                  </div>
                  <div className="bg-gray-50 p-4 rounded-xl border border-gray-100 text-center">
                    <div className="text-xs text-gray-500 font-medium mb-1">{t("clients.stat.cancellations")}</div>
                    <div className="text-lg font-bold text-gray-700">{selectedClient.cancelCount || 0}</div>
                  </div>
                  <div className="bg-gray-50 p-4 rounded-xl border border-gray-100 text-center">
                    <div className="text-xs text-gray-500 font-medium mb-1">{t("clients.stat.noShows")}</div>
                    <div className={`text-lg font-bold ${(selectedClient.noShowCount || 0) > 0 ? 'text-red-500' : 'text-green-600'}`}>{selectedClient.noShowCount || 0}</div>
                  </div>
                </div>

                {/* Tabs */}
                <div className="flex border-b border-gray-200 mb-6 sticky top-0 bg-white z-10">
                  {PROFILE_TABS.map(tab => (
                    <button
                      key={tab.id}
                      onClick={() => setActiveProfileTab(tab.id)}
                      className={`flex-1 min-h-[44px] py-3 text-sm font-semibold transition border-b-2 ${activeProfileTab === tab.id ? 'border-accent text-accent-ink' : 'border-transparent text-gray-500 hover:text-gray-900'}`}
                    >
                      {t(tab.labelKey)}
                    </button>
                  ))}
                </div>

                {/* Tab Content */}
                <div className="min-h-[300px]">

                  {activeProfileTab === "appointments" && (
                    <div className="space-y-4">
                      {clientBookings.length === 0 ? (
                        <p className="text-sm text-gray-500 text-center py-8">{t("clients.noAppointments")}</p>
                      ) : (
                        clientBookings.map(booking => (
                          <div key={booking.id} className="flex justify-between items-center p-4 border border-gray-100 rounded-xl bg-white hover:shadow-sm transition">
                            <div>
                              <div className="font-bold text-sm">{booking.serviceName}</div>
                              <div className="text-xs text-gray-500 flex items-center gap-1 mt-1">
                                <Calendar size={12}/> {t("clients.appointmentWhen", { date: showDate(booking.dateStr), time: booking.time })}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="font-semibold text-sm">
                                {formatMoney(bookingMinor(booking), booking.currency || currency)}
                              </div>
                              <span className={`text-[12px] px-2 py-0.5 rounded font-bold uppercase ${
                                booking.status === 'completed' ? 'bg-green-100 text-green-700' :
                                (booking.status === 'booked' || booking.status === 'confirmed') ? 'bg-blue-100 text-blue-700' :
                                'bg-red-100 text-red-700'
                              }`}>{STATUS_LABEL_KEYS[booking.status] ? t(STATUS_LABEL_KEYS[booking.status]) : booking.status}</span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {activeProfileTab === "products" && (
                    <div className="space-y-4">
                      {clientOrders.length === 0 ? (
                        <div className="text-center py-8">
                          <p className="text-sm text-gray-500">{t("clients.noPurchases")}</p>
                          {!selectedClient.email && (
                            <p className="mt-1 text-xs text-gray-500">{t("clients.purchasesNeedEmail")}</p>
                          )}
                        </div>
                      ) : (
                        clientOrders.map((order) => {
                          return (
                            <div key={order.id} className="p-4 border border-gray-100 rounded-xl bg-white">
                              <div className="flex justify-between items-center mb-2">
                                <div className="flex items-center gap-2 text-xs text-gray-500">
                                  <Package size={14} /> {showDate(order.createdAt)}
                                </div>
                                <span className={`text-[12px] px-2 py-0.5 rounded font-bold uppercase ${
                                  order.paymentStatus === "paid" ? "bg-green-100 text-green-700" :
                                  order.paymentStatus === "pending" ? "bg-amber-100 text-amber-700" :
                                  "bg-gray-100 text-gray-600"
                                }`}>
                                  {PAYMENT_STATUS_LABEL_KEYS[order.paymentStatus]
                                    ? t(PAYMENT_STATUS_LABEL_KEYS[order.paymentStatus])
                                    : order.paymentStatus}
                                </span>
                              </div>
                              <div className="space-y-1">
                                {(order.lines || []).map((line, index) => (
                                  <div key={index} className="flex justify-between text-sm">
                                    <span className="font-medium">{line.quantity}× {line.name}{line.sku && <span className="ml-2 font-mono text-[12px] text-gray-500">{line.sku}</span>}</span>
                                    <span className="text-gray-600">{formatMoney(Number(line.totalMinor || 0), order.quote?.currency)}</span>
                                  </div>
                                ))}
                              </div>
                              <div className="mt-2 pt-2 border-t border-gray-50 text-right text-sm font-bold">
                                {formatMoney(Number(order.quote?.totalMinor || 0), order.quote?.currency)}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}

                  {activeProfileTab === "reviews" && (
                    <div className="space-y-4">
                      {clientReviews.length === 0 ? (
                        <div className="text-center py-8">
                          <p className="text-sm text-gray-500">{t("clients.noReviews")}</p>
                          {!clientCustomerId && (
                            <p className="mt-1 text-xs text-gray-500">{t("clients.reviewsNeedAccount")}</p>
                          )}
                        </div>
                      ) : (
                        clientReviews.map((review) => (
                          <div key={review.id} className="p-4 border border-gray-100 rounded-xl bg-white">
                            <div className="flex justify-between items-center mb-2">
                              <div className="flex text-yellow-400">
                                {[...Array(5)].map((_, i) => <Star key={i} size={14} className={i < review.rating ? "fill-current" : "text-gray-200"} />)}
                              </div>
                              <span className="text-xs text-gray-500">{showDate(review.createdAt)}</span>
                            </div>
                            <p className="text-sm text-gray-700 italic">&quot;{review.comment}&quot;</p>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {activeProfileTab === "details" && (
                    <div className="space-y-4">
                      {!isEditingDetails ? (
                        <>
                          <div className="flex justify-end">
                            <button
                              onClick={() => {
                                setFormError("");
                                setTempDetails({
                                  name: selectedClient.name || "",
                                  email: selectedClient.email || "",
                                  phone: selectedClient.phone || "",
                                  birthday: selectedClient.birthday || "",
                                  tags: (selectedClient.tags || []).join(", "),
                                  referredBy: selectedClient.referredBy || "",
                                  allergies: selectedClient.allergies || "",
                                  patchTestDate: selectedClient.patchTestDate || "",
                                });
                                setIsEditingDetails(true);
                              }}
                              className="min-h-[44px] px-2 text-accent-ink hover:underline text-xs font-semibold flex items-center gap-1"
                            >
                              <Edit3 size={12} /> {t("action.edit")}
                            </button>
                          </div>

                          <div className="p-4 border border-gray-100 rounded-xl bg-white">
                            <div className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 flex items-center gap-2"><Tag size={12} /> {t("clients.details.tags")}</div>
                            {selectedClient.tags && selectedClient.tags.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {selectedClient.tags.map((tag) => (
                                  <span key={tag} className="text-xs px-2 py-0.5 rounded bg-gray-100 border border-gray-200 text-gray-700">{tag}</span>
                                ))}
                              </div>
                            ) : (
                              <p className="text-sm text-gray-500 italic">{t("clients.details.noTags")}</p>
                            )}
                          </div>

                          <div className="p-4 border border-gray-100 rounded-xl bg-white">
                            <div className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 flex items-center gap-2"><UserPlus size={12} /> {t("clients.details.referredBy")}</div>
                            <p className="text-sm text-gray-700">{selectedClient.referredBy || t("clients.details.emptyValue")}</p>
                          </div>

                          {/* Marketing consent is per channel and server-only (CRM). */}
                          <ClientMarketingPanel
                            key={String(selectedClient.id)}
                            clientId={String(selectedClient.id)}
                            hasEmail={Boolean((selectedClient.email || "").trim())}
                            hasPhone={Boolean((selectedClient.phone || "").trim())}
                            marketing={marketing?.[String(selectedClient.id)]}
                            businessName={businessName || ""}
                            legacyConsent={selectedClient.marketingConsent === true}
                            onChanged={(channel, consent) => onMarketingChange?.(String(selectedClient.id), channel, consent)}
                          />

                          <div className="p-4 border border-gray-100 rounded-xl bg-white">
                            <div className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 flex items-center gap-2"><AlertTriangle size={12} /> {t("clients.details.allergies")}</div>
                            <p className="text-sm text-gray-700 whitespace-pre-wrap">{selectedClient.allergies || t("clients.details.noneRecorded")}</p>
                          </div>

                          <div className="p-4 border border-gray-100 rounded-xl bg-white">
                            <div className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">{t("clients.details.lastPatchTest")}</div>
                            <p className="text-sm text-gray-700">
                              {selectedClient.patchTestDate ? showDate(selectedClient.patchTestDate) : t("clients.details.noneRecorded")}
                            </p>
                          </div>
                        </>
                      ) : (
                        <div className="space-y-4">
                          {formError && (
                            <p role="alert" className="rounded-xl bg-red-50 border border-red-100 px-4 py-3 text-sm text-red-600">
                              {formError}
                            </p>
                          )}
                          <div>
                            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("clients.field.fullName")}</label>
                            <input
                              type="text"
                              value={tempDetails.name}
                              onChange={(e) => setTempDetails({ ...tempDetails, name: e.target.value })}
                              className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-accent"
                            />
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("clients.field.email")}</label>
                              <input
                                type="email"
                                value={tempDetails.email}
                                onChange={(e) => setTempDetails({ ...tempDetails, email: e.target.value })}
                                className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-accent"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("clients.field.phone")}</label>
                              <input
                                type="tel"
                                value={tempDetails.phone}
                                onChange={(e) => setTempDetails({ ...tempDetails, phone: e.target.value })}
                                className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-accent"
                              />
                            </div>
                          </div>
                          <p className="text-xs text-gray-500 -mt-2">{t("clients.field.emailNote")}</p>
                          <div>
                            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("clients.field.birthday")}</label>
                            <input
                              type="date"
                              value={tempDetails.birthday}
                              onChange={(e) => setTempDetails({ ...tempDetails, birthday: e.target.value })}
                              className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-accent text-gray-600"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("clients.field.tags")}</label>
                            <input
                              type="text"
                              value={tempDetails.tags}
                              onChange={(e) => setTempDetails({ ...tempDetails, tags: e.target.value })}
                              className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-accent"
                              placeholder={t("clients.field.tagsPlaceholder")}
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("clients.field.referredBy")}</label>
                            <input
                              type="text"
                              value={tempDetails.referredBy}
                              onChange={(e) => setTempDetails({ ...tempDetails, referredBy: e.target.value })}
                              className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-accent"
                              placeholder={t("clients.field.referredByPlaceholder")}
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("clients.field.allergies")}</label>
                            <textarea
                              value={tempDetails.allergies}
                              onChange={(e) => setTempDetails({ ...tempDetails, allergies: e.target.value })}
                              className="w-full h-20 px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-accent resize-none"
                              placeholder={t("clients.field.allergiesPlaceholder")}
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("clients.field.patchTestDate")}</label>
                            <input
                              type="date"
                              value={tempDetails.patchTestDate}
                              onChange={(e) => setTempDetails({ ...tempDetails, patchTestDate: e.target.value })}
                              className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-accent text-gray-600"
                            />
                          </div>
                          <div className="flex justify-end gap-2">
                            <button onClick={() => { setFormError(""); setIsEditingDetails(false); }} className="min-h-[44px] px-2 text-gray-500 hover:underline text-xs font-semibold">
                              {t("action.cancel")}
                            </button>
                            <button
                              onClick={() => {
                                const email = tempDetails.email.trim().toLowerCase();
                                if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                                  setFormError(t("error.invalidEmail"));
                                  return;
                                }
                                if (!tempDetails.name.trim()) {
                                  setFormError(t("clients.error.nameRequired"));
                                  return;
                                }
                                setFormError("");
                                const tags = tempDetails.tags.split(",").map((tag) => tag.trim()).filter(Boolean);
                                const update = {
                                  name: tempDetails.name.trim().replace(/\s+/g, " "),
                                  email,
                                  phone: canonicalPhone(tempDetails.phone, country) || tempDetails.phone.trim(),
                                  birthday: tempDetails.birthday || null,
                                  tags,
                                  referredBy: tempDetails.referredBy,
                                  allergies: tempDetails.allergies,
                                  patchTestDate: tempDetails.patchTestDate || null,
                                };
                                const updated = { ...selectedClient, ...update };
                                setClients(clients.map((c) => (c.id === updated.id ? updated : c)));
                                setSelectedClient(updated);
                                setIsEditingDetails(false);
                                if (businessId) saveInSubcollection(businessId, "clients", updated.id.toString(), update).catch((error) => { console.error(error); setPageError(t("clients.error.saveFailed")); });
                              }}
                              className="min-h-[44px] bg-rose text-white px-4 py-1.5 rounded text-xs font-bold transition btn-hover"
                            >
                              {t("action.save")}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {activeProfileTab === "notes" && (
                    <div>
                      <div className="bg-amber-50 border border-amber-100 rounded-xl p-4 text-sm text-amber-900 mb-4">
                        <div className="flex justify-between items-start mb-2">
                          <span className="font-bold flex items-center gap-2"><MessageSquare size={16}/> {t("clients.notes.title")}</span>
                          {!isEditingNotes ? (
                            <button
                              onClick={() => {
                                setTempNotes(selectedClient.notes || "");
                                setIsEditingNotes(true);
                              }}
                              className="min-h-[44px] px-2 text-accent-ink hover:underline text-xs font-semibold flex items-center gap-1"
                            >
                              <Edit3 size={12}/> {t("action.edit")}
                            </button>
                          ) : (
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => setIsEditingNotes(false)}
                                className="min-h-[44px] px-2 text-gray-500 hover:underline text-xs font-semibold"
                              >
                                {t("action.cancel")}
                              </button>
                              <button
                                onClick={() => {
                                  const updated = { ...selectedClient, notes: tempNotes };
                                  setClients(clients.map(c => c.id === updated.id ? updated : c));
                                  setSelectedClient(updated);
                                  setIsEditingNotes(false);
                                  if (businessId) saveInSubcollection(businessId, "clients", updated.id.toString(), { notes: tempNotes }).catch((error) => { console.error(error); setPageError(t("clients.error.saveFailed")); });
                                }}
                                className="min-h-[44px] bg-rose text-white px-4 py-1 rounded text-xs font-bold transition btn-hover"
                              >
                                {t("action.save")}
                              </button>
                            </div>
                          )}
                        </div>

                        {isEditingNotes ? (
                          <textarea
                            value={tempNotes || ''}
                            onChange={(e) => setTempNotes(e.target.value)}
                            className="w-full h-32 p-3 text-sm rounded-lg border border-amber-200 focus:outline-none focus:ring-2 focus:ring-accent/50 bg-white/80 resize-none text-gray-800"
                            placeholder={t("clients.notes.placeholder")}
                          />
                        ) : selectedClient.notes ? (
                          <p className="whitespace-pre-wrap leading-relaxed text-gray-800">{selectedClient.notes}</p>
                        ) : (
                          <p className="text-amber-700/60 italic">{t("clients.notes.empty")}</p>
                        )}
                      </div>
                      <p className="text-xs text-gray-500 text-center">{t("clients.notes.privacy")}</p>
                    </div>
                  )}

                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Add Client Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60] p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto shadow-xl animate-in zoom-in-95 duration-150">
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-xl font-bold font-playfair">{t("clients.addModal.title")}</h3>
              <button onClick={() => setIsAddModalOpen(false)} aria-label={t("action.close")} className="inline-flex min-h-11 min-w-11 items-center justify-center -m-2 rounded text-gray-500 transition btn-hover">
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleAddClient} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("clients.field.fullName")}</label>
                <input type="text" required value={newClient.name || ''} onChange={e => setNewClient({...newClient, name: e.target.value})} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm" placeholder={t("clients.addModal.namePlaceholder")} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("clients.field.email")}</label>
                <input type="email" value={newClient.email || ''} onChange={e => setNewClient({...newClient, email: e.target.value})} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm" placeholder={t("clients.addModal.emailPlaceholder")} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("clients.addModal.phone")}</label>
                <input type="tel" value={newClient.phone || ''} onChange={e => setNewClient({...newClient, phone: e.target.value})} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm" placeholder={t(country === "TR" ? "clients.addModal.phonePlaceholderTr" : "clients.addModal.phonePlaceholder")} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("clients.addModal.birthday")}</label>
                <input type="date" value={newClient.birthday || ''} onChange={e => setNewClient({...newClient, birthday: e.target.value})} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm text-gray-600" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("clients.addModal.referredBy")}</label>
                <input type="text" value={newClient.referredBy || ''} onChange={e => setNewClient({...newClient, referredBy: e.target.value})} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm" placeholder={t("clients.field.referredByPlaceholder")} />
              </div>
              <fieldset className="space-y-1">
                <label className="flex min-h-[44px] items-center gap-3 text-sm text-gray-700">
                  <input type="checkbox" checked={newClient.consentEmail} onChange={e => setNewClient({...newClient, consentEmail: e.target.checked})} className="h-5 w-5 rounded border-gray-300" />
                  {t("add.consentEmail")}
                </label>
                <label className="flex min-h-[44px] items-center gap-3 text-sm text-gray-700">
                  <input type="checkbox" checked={newClient.consentSms} onChange={e => setNewClient({...newClient, consentSms: e.target.checked})} className="h-5 w-5 rounded border-gray-300" />
                  {t("add.consentSms")}
                </label>
                <p className="text-xs text-gray-500">{t("add.consentHint")}</p>
              </fieldset>
              <button type="submit" className="w-full bg-rose text-white py-3 rounded-xl font-bold transition text-sm shadow-sm mt-4 btn-hover">
                {t("clients.addModal.submit")}
              </button>
            </form>
          </div>
        </div>
      )}

      <DeleteConfirmationModal
        isOpen={deleteModalOpen}
        itemName={clientToDelete?.name || ""}
        onConfirm={() => {
          if (clientToDelete) {
            const removed = clientToDelete;
            setClients(clients.filter(c => c.id !== removed.id));
            // A refused delete puts the row back: it still exists.
            if (businessId) deleteFromSubcollection(businessId, "clients", removed.id.toString()).catch((error) => {
              console.error(error);
              setClients((current) => (current.some((c) => c.id === removed.id) ? current : [removed, ...current]));
              setPageError(t("clients.error.saveFailed"));
            });
            setDeleteModalOpen(false);
            setClientToDelete(null);
            setSelectedClient(null);
          }
        }}
        onCancel={() => {
          setDeleteModalOpen(false);
          setClientToDelete(null);
        }}
      />
    </div>
  );
}
