"use client";

import { useState } from "react";
import { useLocale } from "@/context/LocaleContext";
import { bookingMinor, type Booking } from "@/lib/bookings";
import { formatMoney } from "@/lib/i18n/format";

export default function DiaryReport({ rows, today, currency, waiting }: {
  rows: Booking[]; today: string; currency: string; waiting?: { day: string; total: number }[];
}) {
  const tr = useLocale().locale === "tr";
  const [days,setDays] = useState(30);
  const start = new Date(Date.parse(today+"T12:00:00Z") - (days-1)*86400000).toISOString().slice(0,10);
  const completed = rows.filter(b => b.status === "completed" && b.dateStr <= today);
  const identity = (b: Booking) => b.customerId || b.customerEmail?.trim().toLowerCase();
  const firstVisit = new Map<string,string>();
  for (const b of completed) {
    const key = identity(b);
    if (key && (firstVisit.get(key) ?? "9999") > b.dateStr) firstVisit.set(key,b.dateStr);
  }
  const visits = completed.filter(b => b.dateStr >= start);
  const people = new Set(visits.map(identity).filter(Boolean));
  const returning = [...people].filter(key => (firstVisit.get(key) ?? today) < start).length;
  const byStaff = new Map<string,{name:string; count:number; minutes:number; minor:number}>();
  for (const b of visits) {
    const key = b.staffId || b.staffName;
    const entry = byStaff.get(key) ?? { name:b.staffName || "—", count:0, minutes:0, minor:0 };
    entry.count++;
    entry.minutes += b.durationMins;
    if (!b.currency || b.currency === currency) entry.minor += bookingMinor(b);
    byStaff.set(key,entry);
  }
  const period = rows.filter(b => b.dateStr >= start && b.dateStr <= today);
  const stats = [
    [tr ? "Tamamlanan" : "Completed",visits.length],
    [tr ? "İptaller" : "Cancellations",period.filter(b => b.status === "cancelled").length],
    [tr ? "Gelmedi" : "No-shows",period.filter(b => b.status === "no_show").length],
    [tr ? "Dönen müşteriler" : "Returning clients",people.size ? Math.round(returning*100/people.size)+"%" : "—"],
  ];
  return <details className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-6">
    <summary className="cursor-pointer text-lg font-semibold">{tr ? "Raporlar ve bekleme listesi" : "Reports & waiting list"}</summary>
    <div className="mt-4 flex flex-wrap gap-2">
      {[7,30,90].map(n => <button key={n} type="button" onClick={() => setDays(n)} aria-pressed={days===n} className="min-h-11 rounded-full border px-4 text-sm aria-pressed:bg-stone-950 aria-pressed:text-white">{tr ? "Son "+n+" gün" : "Last "+n+" days"}</button>)}
    </div>
    <div className="my-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
      {stats.map(([label,value]) => <div key={label} className="rounded-xl bg-[#f7f4ef] p-3"><div className="text-xs">{label}</div><strong className="text-xl">{value}</strong></div>)}
    </div>
    <p className="text-xs text-stone-600">{tr ? "Dönen müşteriler, bu dönemden önce de gelmiş hesap veya e-posta ile tanınan müşterilerdir." : "Returning clients had a completed visit before this period. Only clients with an account or email are counted."}</p>
    <h3 className="mt-5 font-semibold">{tr ? "Tamamlanan hizmetler" : "Completed services by team member"}</h3>
    {[...byStaff].map(([id,item]) => <div key={id} className="flex flex-wrap justify-between gap-2 border-b py-3 text-sm">
      <span>{item.name} · {item.count} {tr ? "randevu" : "visits"} · {item.minutes} min</span><strong>{formatMoney(item.minor,currency)}</strong>
    </div>)}
    <p className="mt-2 text-xs text-stone-600">{tr ? "Tutarlar hizmet bedelidir. Tahsilat ve giderler dahil değildir." : "Values use appointment prices in your business currency. They don’t measure cash collected or profit."}</p>
    <h3 className="mt-5 font-semibold">{tr ? "Bekleme listesi" : "Waiting list"}</h3>
    {waiting?.length ? waiting.map(w => <div key={w.day} className="flex justify-between border-b py-2 text-sm"><span>{w.day}</span><strong>{w.total}</strong></div>) :
      <p className="text-sm">{waiting ? (tr ? "Bekleyen yok." : "Nobody is waiting.") : (tr ? "Liste yüklenemedi." : "Waiting list unavailable.")}</p>}
  </details>;
}
