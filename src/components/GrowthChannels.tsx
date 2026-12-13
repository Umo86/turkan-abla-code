"use client";

import { useEffect, useMemo, useState } from "react";
import { useBusinessContext } from "@/context/BusinessContext";
import QRCode from "qrcode";
import { Copy, CheckCircle2, Download, Link2, Code2, TrendingUp, Users, RefreshCw } from "lucide-react";
import { getSupabaseUser, getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { subscribeBusinessBookings, Booking, BookingChannel, bookingMinor } from "@/lib/bookings";
import EmailBlastCard from "@/components/EmailBlastCard";
import FeaturedSlotsCard from "@/components/FeaturedSlotsCard";
import { useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { catalogueMessages } from "@/lib/i18n/messages/catalogue";
import { formatMoney } from "@/lib/i18n/format";

const messages = mergeMessages(commonMessages, catalogueMessages);

// Marketplace growth mechanics (roadmap Phase 3, Treatwell playbook): a
// shareable direct-booking link + QR code and an embeddable widget snippet,
// both tagged with channel attribution, plus a channel/acquisition report
// built straight off the business's own real bookings (no mock data).

// The channel ids are stored on every booking row and must stay English; only
// the label is translated.
const CHANNEL_LABEL_KEYS: Record<BookingChannel, "channel.marketplace" | "channel.widget" | "channel.direct"> = {
  marketplace: "channel.marketplace",
  widget: "channel.widget",
  direct: "channel.direct",
};

const CHANNEL_COLORS: Record<BookingChannel, string> = {
  marketplace: "#0a0a0a",
  widget: "#10b981",
  direct: "#F2BE71",
};

const COUNTED_STATUSES = new Set(["booked", "confirmed", "completed"]);

function CopyField({ value, label }: { value: string; label: string }) {
  const t = useT(commonMessages);
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable - user can still select the text manually.
    }
  };
  return (
    <div>
      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">{label}</p>
      <div className="flex gap-2">
        <input
          readOnly
          value={value}
          onFocus={(e) => e.target.select()}
          className="flex-1 min-w-0 min-h-[44px] px-3 py-2.5 rounded-xl border border-gray-200 text-xs font-mono bg-gray-50 text-gray-700 focus:outline-none"
        />
        <button
          onClick={handleCopy}
          className="min-h-[44px] px-3 rounded-xl border border-gray-200 transition flex items-center gap-1.5 text-xs font-semibold flex-shrink-0 btn-hover"
        >
          {copied ? <CheckCircle2 size={14} className="text-green-600" /> : <Copy size={14} />}
          {t(copied ? "action.copied" : "action.copy")}
        </button>
      </div>
    </div>
  );
}

export default function GrowthChannels() {
  const t = useT(messages);
  const { currency, listingLive, businessDataLoaded } = useBusinessContext();
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [slug, setSlug] = useState<string | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [origin, setOrigin] = useState("https://turkanabla.com");

  useEffect(() => {
    setOrigin(window.location.origin);
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;

    (async () => {
      const user = await getSupabaseUser();
      const uid = user?.id;
      if (!uid || cancelled) return;
      setBusinessId(uid);
      unsubscribe = subscribeBusinessBookings(uid, setBookings);

      // The shareable link is turkanabla.com/{business-name}: a clean slug with
      // no random suffix. The server assigns it (uniqueness + reserved words are
      // enforced with the service role) and upgrades any old id-suffixed slug,
      // keeping the previous one as an alias so printed QR codes still resolve.
      try {
        const token = await getSupabaseAccessToken();
        if (!token) return;
        const response = await fetch("/api/account/slug", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
            ...(await getAppCheckHeader().catch(() => ({}))),
          },
        });
        const result = await response.json();
        if (response.ok && typeof result.slug === "string" && !cancelled) setSlug(result.slug);
      } catch {
        // Falls back to the raw id below if this fails - link still works.
      }
    })();

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  // Shareable format is /book/<business-name-slug> (owner decision 2026-08-02);
  // bare /{slug} links from before still resolve via the [slug] catch-all.
  const bookingUrl = slug ? `${origin}/book/${slug}` : businessId ? `${origin}/book/${businessId}` : "";
  const embedUrl = slug ? `${origin}/embed/book/${slug}` : businessId ? `${origin}/embed/book/${businessId}` : "";
  const embedSnippet = embedUrl
    ? `<iframe src="${embedUrl}" width="360" height="520" style="border:none;max-width:100%;" title="${t("growth.embedTitle")}"></iframe>`
    : "";

  useEffect(() => {
    if (!bookingUrl) return;
    QRCode.toDataURL(bookingUrl, { width: 320, margin: 1, color: { dark: "#0a0a0a", light: "#ffffff" } })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(""));
  }, [bookingUrl]);

  const report = useMemo(() => {
    const counted = bookings.filter((b) => COUNTED_STATUSES.has(b.status));

    const byChannel: Record<BookingChannel, { count: number; revenue: number }> = {
      marketplace: { count: 0, revenue: 0 },
      widget: { count: 0, revenue: 0 },
      direct: { count: 0, revenue: 0 },
    };
    counted.forEach((b) => {
      const channel = byChannel[b.channel] ? b.channel : "marketplace";
      byChannel[channel].count += 1;
      byChannel[channel].revenue += bookingMinor(b); // minor units (QA C4)
    });

    const totalCount = counted.length;
    const totalRevenue = counted.reduce((sum, b) => sum + bookingMinor(b), 0);

    // New vs returning, by VISITS that happened (QA L15: one customer with a
    // test booking and a cancellation showed as "Returning 1, Retention
    // 100%"). A customer counts once they have a completed visit; returning
    // means two or more completed visits. Cancelled and upcoming bookings
    // do not make anyone a regular.
    const visits = new Map<string, number>();
    bookings.forEach((b) => {
      if (!b.customerId || b.status !== "completed") return;
      visits.set(b.customerId, (visits.get(b.customerId) || 0) + 1);
    });
    const totalCustomers = visits.size;
    const returningCustomers = Array.from(visits.values()).filter((n) => n > 1).length;
    const newCustomers = totalCustomers - returningCustomers;
    const retentionPct = totalCustomers > 0 ? (returningCustomers / totalCustomers) * 100 : 0;

    return { byChannel, totalCount, totalRevenue, newCustomers, returningCustomers, totalCustomers, retentionPct };
  }, [bookings]);

  return (
    <div className="flex flex-col gap-8">
      <div className="mb-2">
        <h2 className="text-3xl font-bold font-playfair mb-2">{t("growth.title")}</h2>
        <p className="text-gray-500">{t("growth.intro")}</p>
      </div>

      {/* Shareable link + QR */}
      <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
        <h3 className="text-xl font-bold font-playfair mb-1 flex items-center gap-2"><Link2 size={20} className="text-accent-ink" /> {t("growth.link.title")}</h3>
        <p className="text-sm text-gray-500 mb-6">{t("growth.link.intro")}</p>
        {businessDataLoaded && !listingLive && (
          <p role="status" className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{t("growth.link.notLiveYet")}</p>
        )}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="md:col-span-2 flex flex-col justify-center gap-4">
            <CopyField value={bookingUrl} label={t("growth.link.field")} />
          </div>
          <div className="flex flex-col items-center gap-3">
            {qrDataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={qrDataUrl} alt={t("growth.qr.alt")} className="w-32 h-32 rounded-xl border border-gray-100" />
            ) : (
              <div className="w-32 h-32 rounded-xl border border-gray-100 bg-gray-50 animate-pulse" />
            )}
            {qrDataUrl && (
              <a
                href={qrDataUrl}
                download="turkan-abla-booking-qr.png"
                className="min-h-11 text-xs font-semibold text-accent-ink hover:underline flex items-center gap-1"
              >
                <Download size={12} /> {t("growth.qr.download")}
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Embeddable widget */}
      <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
        <h3 className="text-xl font-bold font-playfair mb-1 flex items-center gap-2"><Code2 size={20} className="text-accent-ink" /> {t("growth.widget.title")}</h3>
        <p className="text-sm text-gray-500 mb-6">{t("growth.widget.intro")}</p>
        <CopyField value={embedSnippet} label={t("growth.widget.field")} />
      </div>

      {/* Paid featured slots (homepage / top of category) */}
      <FeaturedSlotsCard />

      {/* Paid mailing-list blast */}
      <EmailBlastCard />

      {/* Channel report */}
      <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
        <h3 className="text-xl font-bold font-playfair mb-6 flex items-center gap-2"><TrendingUp size={20} className="text-accent-ink" /> {t("growth.channels.title")}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
          {(Object.keys(CHANNEL_LABEL_KEYS) as BookingChannel[]).map((channel) => {
            const stats = report.byChannel[channel];
            const pct = report.totalCount > 0 ? (stats.count / report.totalCount) * 100 : 0;
            return (
              <div key={channel} className="border border-gray-100 rounded-xl p-4">
                <div className="flex items-center gap-2 mb-2">
                  <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: CHANNEL_COLORS[channel] }} />
                  <p className="text-sm font-semibold text-gray-700">{t(CHANNEL_LABEL_KEYS[channel])}</p>
                </div>
                <p className="text-2xl font-bold font-playfair">{stats.count}</p>
                <p className="text-xs text-gray-500 mb-2">{t("growth.channels.share", { percent: pct.toFixed(0), revenue: formatMoney(stats.revenue, currency) })}</p>
                <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: CHANNEL_COLORS[channel] }} />
                </div>
              </div>
            );
          })}
        </div>
        {report.totalCount === 0 && (
          <p className="text-sm text-gray-500">{t("growth.channels.empty")}</p>
        )}
      </div>

      {/* New vs returning / retention */}
      <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
        <h3 className="text-xl font-bold font-playfair mb-6 flex items-center gap-2"><Users size={20} className="text-accent-ink" /> {t("growth.acquisition.title")}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
          <div>
            <p className="text-gray-500 text-sm mb-1">{t("growth.acquisition.new")}</p>
            <p className="text-3xl font-playfair font-bold">{report.newCustomers}</p>
          </div>
          <div>
            <p className="text-gray-500 text-sm mb-1">{t("growth.acquisition.returning")}</p>
            <p className="text-3xl font-playfair font-bold">{report.returningCustomers}</p>
          </div>
          <div>
            <p className="text-gray-500 text-sm mb-1 flex items-center gap-1.5"><RefreshCw size={14} /> {t("growth.acquisition.retention")}</p>
            {/* Turkish writes the sign BEFORE the number ("%75"), so the whole
                figure goes through the dictionary rather than being glued
                together in JSX. */}
            <p className="text-3xl font-playfair font-bold">{t("growth.acquisition.retentionValue", { percent: report.retentionPct.toFixed(0) })}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
