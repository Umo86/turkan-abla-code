"use client";
import { useState, useEffect } from "react";
import { useLocale } from "@/context/LocaleContext";
import { adminHeaders, type AdminUserRow } from "../adminClient";
import BookingsTab from "./BookingsTab";
import GiftCardsTab from "./GiftCardsTab";
import DiscountsTab from "./DiscountsTab";
import OffersTab from "./OffersTab";
import BusinessOverview from "./BusinessOverview";
import BusinessDiary from "./BusinessDiary";
import SupportPanel from "./SupportPanel";
import BusinessKeys from "./BusinessKeys";
const tabs = {
  overview: ["Overview", "Özet"],
  bookings: ["Appointments", "Randevular"],
  team: ["Team & leave", "Ekip ve izin"],
  invitations: ["Invitations", "Davetler"],
  clients: ["Clients", "Müşteriler"],
  services: ["Services", "Hizmetler"],
  cards: ["Gift cards", "Hediye kartları"],
  discounts: ["Discounts", "İndirimler"],
  offers: ["Offers", "Fırsatlar"],
  vouchers: ["Vouchers", "Kuponlar"],
  loyalty: ["Loyalty", "Sadakat"],
  products: ["Products", "Ürünler"],
  orders: ["Orders", "Siparişler"],
  reviews: ["Reviews", "Yorumlar"],
  owner: ["Owner view", "İşletme görünümü"],
  activity: ["Activity", "Geçmiş"],
  emails: ["Failed emails", "Başarısız e-postalar"],
  access: ["Account access", "Hesap erişimi"],
  keys: ["Stripe keys", "Stripe anahtarları"],
};
type Tab = keyof typeof tabs;
type Props = {
  business: AdminUserRow;
  idToken: string;
  changed: () => void;
  back: () => void;
};
export default function BusinessWorkspace({
  business,
  idToken,
  back,
  changed,
}: Props) {
  const tr = useLocale().locale === "tr",
    i = tr ? 1 : 0;
  const [tab, set] = useState<Tab>("overview"),
    [open, show] = useState<"appointment" | "logo" | null>(null),
    [version, refresh] = useState(0);
  const [readOnly, view] = useState(false);
  const ownerSections: Tab[] = [
    "owner",
    "team",
    "clients",
    "services",
    "products",
    "orders",
    "reviews",
    "vouchers",
    "loyalty",
  ];
  const Component = (
    {
      bookings: BookingsTab,
      cards: GiftCardsTab,
      discounts: DiscountsTab,
      offers: OffersTab,
    } as Partial<Record<Tab, typeof BookingsTab>>
  )[tab];
  return (
    <div className="min-w-0">
      <button onClick={back} className="text-sm underline">
        ← {tr ? "Tüm işletmeler" : "All businesses"}
      </button>
      <div className="flex flex-wrap items-center justify-between gap-4 my-6">
        <div>
          <h1 className="text-2xl font-bold">{business.businessName}</h1>
          <p className="text-sm text-gray-500 break-all">{business.email}</p>
        </div>
        {!readOnly && (
          <div className="flex flex-wrap gap-2">
            <button
              className="rounded-xl border bg-white px-4 py-3 text-sm"
              onClick={() => show("logo")}
            >
              {tr ? "Logoyu değiştir" : "Change logo"}
            </button>
            <button
              className="btn-hover rounded-xl bg-black text-white px-4 py-3"
              onClick={() => show("appointment")}
            >
              {tr ? "+ Randevu ekle" : "+ Add appointment"}
            </button>
          </div>
        )}
      </div>
      {readOnly && (
        <div className="mb-4 flex flex-wrap gap-3 items-center justify-between bg-white border p-4 rounded-xl">
          <strong>
            {tr ? "İşletme görünümü · Salt okunur" : "Owner view · Read only"}
          </strong>
          <button
            className="underline"
            onClick={() => {
              view(false);
              set("overview");
            }}
          >
            {tr ? "Yöneticiye dön" : "Return to admin"}
          </button>
        </div>
      )}
      <nav className="flex flex-wrap gap-2 mb-6 border-b pb-4">
        {(readOnly ? ownerSections : (Object.keys(tabs) as Tab[])).map((k) => (
          <button
            key={k}
            aria-pressed={k === tab}
            onClick={() => {
              if (k === "owner") view(true);
              set(k);
            }}
            className={
              "rounded-full border px-3 py-2 text-sm " +
              (tab === k ? "bg-black text-white" : "bg-white hover:bg-gray-100")
            }
          >
            {readOnly && k === "owner" ? tabs.bookings[i] : tabs[k][i]}
          </button>
        ))}
      </nav>
      {tab === "overview" && (
        <BusinessOverview
          key={version}
          business={business}
          idToken={idToken}
          team={() => set("team")}
          changed={changed}
        />
      )}
      {["owner", "activity", "emails", "access"].includes(tab) ? (
        <SupportPanel
          key={tab}
          section={tab}
          changed={changed}
          id={business.uid}
          name={business.businessName || business.email}
          idToken={idToken}
        />
      ) : Component ? (
        <Component key={tab + version} scope={business.uid} idToken={idToken} />
      ) : tab === "keys" ? (
        <BusinessKeys business={business} idToken={idToken} />
      ) : (
        <Records
          key={tab + version}
          id={business.uid}
          idToken={idToken}
          tab={tab}
          go={set}
        />
      )}
      {open && (
        <BusinessDiary
          mode={open}
          business={business}
          idToken={idToken}
          close={() => {
            show(null);
            refresh((v) => v + 1);
          }}
        />
      )}
    </div>
  );
}
type Row = Record<string, string | number | boolean | null>;
type Data = {
  counts: Record<string, number>;
  balances: { currency: string; balance: number }[];
  rows: Row[];
  more: boolean;
  team: Row[];
  leave: Row[];
};
function Records({
  id,
  idToken,
  tab,
  go,
}: {
  id: string;
  idToken: string;
  tab: Tab;
  go: (t: Tab) => void;
}) {
  const tr = useLocale().locale === "tr",
    i = tr ? 1 : 0;
  const [data, put] = useState<Data>(),
    [error, fail] = useState(false),
    [page, next] = useState(0),
    [retry, again] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    (async () => {
      const path = tab === "team" ? "diary" : "business-summary";
      const response = await fetch(
        "/api/admin/" +
          path +
          "?" +
          new URLSearchParams({
            businessId: id,
            section: tab,
            page: String(page),
          }),
        {
          headers: await adminHeaders(idToken),
          signal: c.signal,
          cache: "no-store",
        },
      );
      if (!response.ok) throw Error();
      const d = await response.json();
      if (!c.signal.aborted) put(d);
    })().catch(() => {
      if (!c.signal.aborted) fail(true);
    });
    return () => c.abort();
  }, [id, idToken, tab, page, retry]);
  const money = (n: number, c: string) =>
    new Intl.NumberFormat(tr ? "tr-TR" : "en-GB", {
      style: "currency",
      currency: /^[A-Z]{3}$/.test(c) ? c : "GBP",
    }).format(n / 100);
  if (error)
    return (
      <button
        onClick={() => {
          fail(false);
          again((n) => n + 1);
        }}
      >
        {tr ? "Yüklenemedi. Tekrar dene" : "Couldn’t load records. Retry"}
      </button>
    );
  if (!data) return <p role="status">{tr ? "Yükleniyor…" : "Loading…"}</p>;
  const metrics: [string, Tab, string][] = [
    [
      "upcoming",
      "bookings",
      tr ? "Yaklaşan randevular" : "Upcoming appointments",
    ],
    ["clients", "clients", tabs.clients[i]],
    ["orders", "orders", tabs.orders[i]],
    ["cards", "cards", tr ? "Aktif hediye kartları" : "Active gift cards"],
    ["discounts", "discounts", tr ? "Aktif indirimler" : "Active discounts"],
    ["soldout", "products", tr ? "Tükenen ürünler" : "Out of stock"],
  ];
  if (tab === "overview")
    return (
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        {metrics.map(([key, to, label]) => (
          <button
            key={key}
            onClick={() => go(to)}
            className="text-left rounded-2xl bg-white border p-4"
          >
            <span className="text-sm text-gray-600">{label}</span>
            <strong className="block text-2xl mt-2">{data.counts[key]}</strong>
            {key === "cards" &&
              data.balances.map((b) => (
                <span key={b.currency} className="block text-sm">
                  {tr ? "Bakiye" : "Balance"} · {money(b.balance, b.currency)}
                </span>
              ))}
          </button>
        ))}
      </div>
    );
  const labels: Record<string, string[]> = {
    price_minor: ["Price", "Fiyat"],
    duration_minutes: ["Minutes", "Dakika"],
    visit_count: ["Visits", "Ziyaret"],
    last_visit: ["Last visit", "Son ziyaret"],
    stock_reserved: ["Reserved", "Ayrılan"],
    payment_status: ["Payment", "Ödeme"],
    order_status: ["Order", "Sipariş"],
    sessions_remaining: ["Sessions left", "Kalan seans"],
    reserved_points: ["Reserved points", "Ayrılan puan"],
    created_at: ["Created", "Oluşturma"],
    purchased_at: ["Purchased", "Satın alma"],
    expires_at: ["Expires", "Son tarih"],
    stock: ["Stock", "Stok"],
    status: ["Status", "Durum"],
    active: ["Active", "Aktif"],
    customer_name: ["Customer", "Müşteri"],
    points: ["Points", "Puan"],
    total: ["Total", "Toplam"],
    rating: ["Rating", "Puan"],
    comment: ["Comment", "Yorum"],
    kind: ["Type", "Tür"],
    role: ["Role", "Rol"],
    leave: ["Leave", "İzin"],
  };
  const rows: Row[] =
    tab === "team"
      ? data.team.map((s) => ({
          name: s.display_name,
          leave:
            data.leave
              .filter((l) => l.staff_id === s.id)
              .map((l) => l.start_date + " – " + l.end_date)
              .join(", ") || "—",
        }))
      : data.rows;
  return (
    <section>
      <h2 className="font-semibold mb-4">{tabs[tab][i]}</h2>
      {!rows.length && <p>{tr ? "Kayıt yok" : "No records yet"}</p>}
      {rows.map((r, index) => (
        <article
          key={String(r.id || index)}
          className="bg-white border p-4 rounded-xl mb-3 break-words"
        >
          <strong>
            {r.name ||
              r.offer_title ||
              r.email ||
              "#" + String(r.customer_id || r.id).slice(-8)}
          </strong>
          <div className="flex flex-wrap gap-4 text-sm mt-2">
            {Object.entries(r)
              .filter(
                ([k, v]) =>
                  v != null &&
                  ![
                    "id",
                    "customer_id",
                    "name",
                    "currency",
                    "offer_title",
                    "email",
                  ].includes(k),
              )
              .map(([k, v]) => (
                <span key={k}>
                  <span className="text-gray-500">
                    {labels[k]?.[i] || k.toUpperCase()} ·{" "}
                  </span>
                  {k === "total" || k === "price_minor"
                    ? money(Number(v), String(r.currency))
                    : typeof v === "boolean"
                      ? v
                        ? tr
                          ? "Evet"
                          : "Yes"
                        : tr
                          ? "Hayır"
                          : "No"
                      : (k.endsWith("_at") || k === "last_visit") &&
                          Number(v) > 0
                        ? new Date(Number(v)).toLocaleDateString(
                            tr ? "tr-TR" : "en-GB",
                          )
                        : String(v)}
                </span>
              ))}
          </div>
        </article>
      ))}
      {(page > 0 || data.more) && (
        <div className="flex gap-4">
          <button
            disabled={!page}
            onClick={() => {
              put(undefined);
              next(page - 1);
            }}
          >
            {tr ? "Önceki" : "Previous"}
          </button>
          {page + 1}
          <button
            disabled={!data.more}
            onClick={() => {
              put(undefined);
              next(page + 1);
            }}
          >
            {tr ? "Sonraki" : "Next"}
          </button>
        </div>
      )}
    </section>
  );
}
