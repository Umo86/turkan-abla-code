"use client";

import { useEffect, useMemo, useState, use } from "react";
import { withAnyAvailable } from "@/lib/bookableTeam";
import Image from "next/image";
import { Clock } from "lucide-react";
import BookingModal from "@/components/BookingModal";
import { useT } from "@/context/LocaleContext";
import { bookingMessages } from "@/lib/i18n/messages/booking";
import { formatMoney } from "@/lib/i18n/format";

/** Major units in, the BUSINESS's currency out (£, € or ₺). */
const moneyIn = (currency: unknown) => (amount: number) => formatMoney(Math.round(Number(amount) * 100), currency);

// Embeddable "Book Now" widget (roadmap Phase 3): meant to be dropped into a
// partner's own website via <iframe src="/embed/book/{businessId}">. Deliberately
// chromeless (Navbar/Footer hide themselves for any /embed path, see
// src/components/Navbar.tsx and Footer.tsx) and compact so it fits a sidebar
// widget. Every booking made here is tagged `channel: "widget"`.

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

export default function EmbedBookingWidget({ params }: { params: Promise<{ businessId: string }> }) {
  const { businessId } = use(params);
  const t = useT(bookingMessages);
  const [business, setBusiness] = useState<any>(null);
  const money = moneyIn(business?.currency);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState<{ staff: StaffMember; service: any } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(`/api/businesses?id=${encodeURIComponent(businessId)}`);
        if (!response.ok) {
          if (!cancelled) setNotFound(true);
          return;
        }
        const payload = await response.json();
        if (!cancelled) setBusiness(payload.business);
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

  if (loading) {
    return (
      <div className="min-h-[200px] flex items-center justify-center bg-white p-6">
        <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-accent" />
      </div>
    );
  }

  if (notFound || !business) {
    return (
      <div className="min-h-[120px] flex items-center justify-center bg-white p-6 text-center text-sm text-gray-500">
        {t("embed.unavailable")}
      </div>
    );
  }

  return (
    <div className="bg-white p-4 font-sans">
      <div className="flex items-center gap-3 mb-4 pb-4 border-b border-gray-100">
        {business.logo && (
          <div className="w-10 h-10 rounded-full overflow-hidden relative flex-shrink-0 border border-gray-200">
            <Image src={business.logo} alt={business.businessName} fill className="object-cover" />
          </div>
        )}
        <h1 className="font-bold text-base leading-tight">{business.businessName}</h1>
      </div>

      <div className="space-y-3">
        {uniqueServices.map((serviceGroup, idx) => (
          <div key={idx} className="border border-gray-100 rounded-xl overflow-hidden">
            <div className="bg-gray-50 px-4 py-2 border-b border-gray-100">
              <h3 className="font-bold text-sm">{serviceGroup.name}</h3>
            </div>
            <div className="divide-y divide-gray-100">
              {serviceGroup.providers.map((provider, pIdx) => (
                <div key={pIdx} className="p-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-xs">{provider.staff.name}</p>
                    <div className="flex items-center gap-2 text-xs text-gray-500">
                      <span className="flex items-center gap-1"><Clock size={10} /> {t("profile.durationMins", { count: provider.serviceDetails.duration })}</span>
                      <span className="font-semibold text-gray-800">{money(provider.serviceDetails.price)}</span>
                    </div>
                  </div>
                  <button
                    onClick={() => setSelectedBooking({ staff: provider.staff, service: provider.serviceDetails })}
                    className="bg-accent text-black px-3 py-1.5 rounded text-xs font-medium transition flex-shrink-0 btn-hover-gold"
                  >
                    {t("embed.book")}
                  </button>
                </div>
              ))}
            </div>
          </div>
        ))}
        {uniqueServices.length === 0 && (
          <p className="text-gray-500 text-xs">{t("direct.noServices")}</p>
        )}
      </div>

      <a
        href={`https://turkanabla.com/business/${businessId}`}
        target="_blank"
        rel="noopener noreferrer"
        className="block text-center mt-4 pt-3 border-t border-gray-100 text-xs uppercase tracking-wider text-gray-500 hover:text-accent-ink transition"
      >
        {t("embed.poweredBy")}
      </a>

      {selectedBooking && (
        <BookingModal
          country={business?.country}
          businessId={businessId}
          businessName={business.businessName}
          businessHours={business.hours}
          offPeakDiscounts={business.offPeakDiscounts}
          cancellationPolicy={String(business.policies?.cancellation || "")}
          noticeDays={Math.max(0, Number(business.noticeDays) || 0)}
          cancellationPreset={String(business.policies?.cancellationPreset || "")}
          paymentMethods={business.paymentMethods}
          staff={selectedBooking.staff}
          service={{ currency: business?.currency, ...selectedBooking.service }}
          channel="widget"
          onClose={() => setSelectedBooking(null)}
        />
      )}
    </div>
  );
}
