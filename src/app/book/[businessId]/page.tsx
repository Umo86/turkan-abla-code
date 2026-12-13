"use client";

import { useEffect, useMemo, useState, use } from "react";
import { ANY_AVAILABLE_ID, findProviderFromQuery, withAnyAvailable } from "@/lib/bookableTeam";
import Image from "next/image";
import PersonAvatar from "@/components/profile/PersonAvatar";
import Link from "next/link";
import { Clock, MapPin, Star, ArrowLeft, Users } from "lucide-react";
import BookingModal from "@/components/BookingModal";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import NotFoundScreen from "@/components/NotFoundScreen";
import { ratingAverage } from "@/lib/reviews";
import { useT } from "@/context/LocaleContext";
import { bookingMessages } from "@/lib/i18n/messages/booking";
import { formatMoney } from "@/lib/i18n/format";
import { cancellationPolicyText } from "@/lib/bookingRules";
import { applyPercentOff, bestOffPeakPercent } from "@/lib/offPeakDiscounts";
import { Zap } from "lucide-react";

/** Major units in, the BUSINESS's currency out (£, € or ₺). */
const moneyIn = (currency: unknown) => (amount: number) => formatMoney(Math.round(Number(amount) * 100), currency);

// Standalone, direct-booking landing page (roadmap Phase 3): a business's own
// shareable link / QR code point here rather than at the full marketplace
// profile, so we can tag every booking made from it `channel: "direct"`
// (Treatwell's model - own-channel bookings carry no platform fee).

interface StaffMember {
  id: string;
  name: string;
  avatar?: string;
  hideFromProfile?: boolean;
  hours?: import("@/lib/bookings").DayHours[];
  /** Dated absences - the picker greys these days out (migration 0016). */
  timeOff?: import("@/lib/bookings").TimeOffRange[];
  services?: Array<{ name: string; price: number; duration: number; id?: string }>;
}

export default function DirectBookingPage({ params }: { params: Promise<{ businessId: string }> }) {
  const { businessId } = use(params);
  const t = useT(bookingMessages);
  const [business, setBusiness] = useState<any>(null);
  const money = moneyIn(business?.currency);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [preview, setPreview] = useState<null | "onboarding">(null);
  const staffName = (name: string) => (name === "Any available professional" ? t("profile.anyProfessional") : name);
  const [selectedBooking, setSelectedBooking] = useState<{ staff: StaffMember; service: any; initialDate?: string; initialTime?: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // The owner (signed in) gets a preview of a page that is not live yet.
        const token = await getSupabaseAccessToken().catch(() => null);
        const response = await fetch(`/api/businesses?id=${encodeURIComponent(businessId)}`, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined);
        if (!response.ok) {
          if (!cancelled) setNotFound(true);
          return;
        }
        const payload = await response.json();
        if (!cancelled) {
          setBusiness(payload.business);
          setPreview(payload.preview === true ? "onboarding" : null);
        }
      } catch {
        if (!cancelled) setNotFound(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [businessId]);

  const uniqueServices = useMemo(() => {
    if (!business) return [];
    const servicesMap = new Map<string, { name: string; providers: Array<{ staff: StaffMember; serviceDetails: any }> }>();
    (business.staff as StaffMember[] || []).filter((s) => !s.hideFromProfile).forEach((staffMember) => {
      (staffMember.services || []).forEach((svc) => {
        if (!servicesMap.has(svc.name)) servicesMap.set(svc.name, { name: svc.name, providers: [] });
        servicesMap.get(svc.name)!.providers.push({ staff: staffMember, serviceDetails: svc });
      });
    });
    // "Any available professional" whenever two or more people offer it (QA H1).
    return Array.from(servicesMap.values()).map((group) => ({ ...group, providers: withAnyAvailable(group.providers) }));
  }, [business]);

  const quietPercent = business ? bestOffPeakPercent(business.offPeakDiscounts) : 0;
  const policyText = business
    ? cancellationPolicyText(String(business.policies?.cancellation || ""), Math.max(0, Number(business.noticeDays) || 0), String(business.policies?.cancellationPreset || ""), t)
    : "";
  const ratingAvg = business ? ratingAverage(business.ratingSum, business.ratingCount) : null;

  useEffect(() => {
    if (!business || selectedBooking) return;
    const search = new URLSearchParams(window.location.search);
    if (search.get("book") !== "1") return;
    const staffId = search.get("staffId");
    const serviceId = search.get("serviceId");
    // "Any available professional" is found among the providers, like the
    // profile page does (r56 R1).
    const found = findProviderFromQuery((business.staff as StaffMember[]) || [], uniqueServices, staffId, serviceId);
    if (found) {
      const url = new URL(window.location.href);
      for (const key of ["book", "staffId", "serviceId", "date", "time"]) url.searchParams.delete(key);
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
      setSelectedBooking({ staff: found.staff as StaffMember, service: found.service, initialDate: search.get("date") || undefined, initialTime: search.get("time") || undefined });
    }
  }, [business, selectedBooking, uniqueServices]);

  if (loading) {
    return (
      <main className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-accent" />
      </main>
    );
  }

  if (notFound || !business) {
    return (
      <NotFoundScreen
        headline={t("direct.notFoundTitle")}
        message={t("direct.notFoundBody")}
      />
    );
  }

  return (
    <main className="min-h-screen bg-gray-50">
      {preview && (
        <div role="status" className="border-b border-accent bg-black px-4 py-3 text-center text-sm text-white">
          <strong className="text-accent">{t("profile.preview.title")}</strong>{" "}
          {t("profile.preview.onboarding")}{" "}
          <Link href="/dashboard" className="inline-flex min-h-11 items-center font-bold text-accent underline underline-offset-2">
            {t("profile.preview.onboardingCta")}
          </Link>
        </div>
      )}
      <div className="max-w-2xl mx-auto px-6 py-10">
        <Link href={`/business/${businessId}`} className="inline-flex min-h-[44px] items-center gap-2 text-sm text-gray-600 hover:text-ink mb-4 transition">
          <ArrowLeft size={16} /> {t("direct.viewFullProfile")}
        </Link>

        <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden mb-8">
          {/* No cover photo: no empty grey band, the name leads. */}
          {business.headerImage && (
            <div className="h-40 relative bg-gray-100">
              <Image src={business.headerImage} alt={business.businessName} fill sizes="(max-width: 672px) 100vw, 672px" className="object-cover" />
              <div className="absolute inset-0 bg-black/30" />
            </div>
          )}
          <div className="p-6">
            <h1 className="text-2xl font-playfair font-bold mb-1">{business.businessName}</h1>
            <div className="flex flex-wrap items-center gap-4 text-sm text-gray-500">
              {ratingAvg !== null && (
                <span className="flex items-center gap-1">
                  <Star size={14} className="text-yellow-400 fill-current" /> {ratingAvg.toFixed(1)} ({business.ratingCount})
                </span>
              )}
              {business.businessAddress && (
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([business.businessAddress, business.postcode].filter(Boolean).join(" "))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 hover:underline underline-offset-4 decoration-accent"
                  title={t("profile.openInMaps")}
                >
                  <MapPin size={14} /> {business.businessAddress}
                </a>
              )}
            </div>
          </div>
        </div>

        {/* The same policy line as /business/<id> (r56 R10). */}
        {policyText && (
          <div className="mb-8 rounded-2xl border border-gray-100 bg-white p-5 text-sm text-gray-600 shadow-sm">
            <p className="font-semibold text-gray-800">{t("profile.cancellationPolicy")}</p>
            <p className="mt-0.5 whitespace-pre-line break-words">{policyText}</p>
          </div>
        )}

        <h2 className="text-xl font-bold font-playfair mb-4">{t("direct.bookAnAppointment")}</h2>
        <div className="space-y-4">
          {uniqueServices.map((serviceGroup, idx) => (
            <div key={idx} className="bg-white border border-gray-100 rounded-2xl overflow-hidden shadow-sm">
              <div className="bg-gray-50 px-5 py-3 border-b border-gray-100">
                <h3 className="font-bold">{serviceGroup.name}</h3>
              </div>
              <div className="divide-y divide-gray-100">
                {serviceGroup.providers.map((provider, pIdx) => (
                  <div key={pIdx} className="p-5 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <PersonAvatar value={provider.staff.avatar} name={staffName(provider.staff.name)} size={40} icon={String(provider.staff.id) === ANY_AVAILABLE_ID ? <Users size={20} aria-hidden="true" /> : undefined} />
                      <div>
                        <p className="font-semibold text-sm">{staffName(provider.staff.name)}</p>
                        <div className="flex items-center gap-2 text-xs text-gray-500">
                          <span className="flex items-center gap-1"><Clock size={12} /> {t("profile.durationMins", { count: provider.serviceDetails.duration })}</span>
                          {quietPercent > 0 ? (
                            <span className="flex flex-wrap items-center gap-1.5">
                              <span className="text-gray-500 line-through">{money(provider.serviceDetails.price)}</span>
                              <span className="font-bold text-red-600">{money(applyPercentOff(provider.serviceDetails.price, quietPercent))}</span>
                              <span className="flex items-center gap-0.5 rounded bg-red-500 px-1.5 py-0.5 text-xs font-bold uppercase text-white"><Zap size={9} /> {t("profile.quietTimes.badge")}</span>
                            </span>
                          ) : (
                            <span className="font-semibold text-gray-800">{money(provider.serviceDetails.price)}</span>
                          )}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={preview !== null}
                      onClick={() => setSelectedBooking({ staff: provider.staff, service: provider.serviceDetails })}
                      className="min-h-11 disabled:opacity-50 bg-ink text-white px-5 py-2 rounded text-sm font-semibold transition flex-shrink-0 btn-hover"
                    >
                      {t("profile.bookNow")}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
          {uniqueServices.length === 0 && (
            <p className="text-gray-500 text-sm">{t("direct.noServices")}</p>
          )}
        </div>
      </div>

      {selectedBooking && (
        <BookingModal
          country={business?.country}
          businessId={String(business.id || businessId)}
          businessName={business.businessName}
          businessHours={business.hours}
          offPeakDiscounts={business.offPeakDiscounts}
          cancellationPolicy={String(business.policies?.cancellation || "")}
          noticeDays={Math.max(0, Number(business.noticeDays) || 0)}
          cancellationPreset={String(business.policies?.cancellationPreset || "")}
          paymentMethods={business.paymentMethods}
          staff={selectedBooking.staff}
          service={{ currency: business?.currency, ...selectedBooking.service }}
          initialDate={selectedBooking.initialDate}
          initialTime={selectedBooking.initialTime}
          channel="direct"
          onClose={() => setSelectedBooking(null)}
        />
      )}
    </main>
  );
}
