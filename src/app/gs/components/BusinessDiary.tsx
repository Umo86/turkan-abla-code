"use client";
import { useEffect, useState } from "react";
import { useLocale } from "@/context/LocaleContext";
import { downscaleImage } from "@/lib/imageResize";
import { adminHeaders, type AdminUserRow } from "../adminClient";
import AdminModal from "./AdminModal";

interface Diary {
  team: { id: string; display_name: string }[];
  leave: { staff_id: string; start_date: string; end_date: string }[];
  services: { id: string; name: string; duration_minutes: number }[];
}
const input =
  "mt-1 w-full rounded-lg border border-gray-300 bg-white p-2 text-sm";
const button =
  "rounded-lg bg-black px-4 py-3 text-sm font-semibold text-white disabled:opacity-40";

export default function BusinessDiary({
  mode,
  business,
  idToken,
  close,
}: {
  mode: "appointment" | "logo";
  business: AdminUserRow;
  idToken: string;
  close: () => void;
}) {
  const { locale } = useLocale();
  const tr = locale === "tr";
  const id = business.uid;
  const [data, setData] = useState<Diary>();
  const [staff, setStaff] = useState(id);
  const [day, setDay] = useState("");
  const [logo, setLogo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (mode === "logo") return;
    const controller = new AbortController();
    async function load() {
      const response = await fetch(
        "/api/admin/diary?businessId=" + encodeURIComponent(id),
        { headers: await adminHeaders(idToken), signal: controller.signal },
      );
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (!controller.signal.aborted) setData(result);
    }
    load().catch(() => {
      if (!controller.signal.aborted)
        setError(tr ? "Takvim yüklenemedi." : "Could not load the diary.");
    });
    return () => controller.abort();
  }, [id, idToken, tr, mode]);
  const away = data?.leave.filter((l) => l.staff_id === staff) ?? [];
  const blocked = away.some((l) => l.start_date <= day && day <= l.end_date);
  async function save(booking?: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(
        booking ? "/api/bookings" : "/api/admin/diary",
        {
          method: booking ? "POST" : "PATCH",
          headers: await adminHeaders(idToken),
          body: JSON.stringify(
            booking
              ? { action: "create", adminEntry: true, booking }
              : { businessId: id, logo },
          ),
        },
      );
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || (tr ? "Kaydedilemedi." : "Unable to save."));
        return;
      }
      if (booking) {
        setMessage(
          (tr ? "Randevu eklendi · " : "Appointment saved · ") +
            day +
            " " +
            booking.time,
        );
        setDay("");
      } else {
        setLogo("");
        setMessage(tr ? "Logo güncellendi." : "Logo updated.");
      }
    } catch {
      setError(
        tr
          ? "Yeniden denemeden önce kontrol edin."
          : "Check whether the change saved before trying again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <AdminModal
      isOpen
      title={business.businessName || business.email}
      onClose={() => {
        if (!busy) close();
      }}
    >
      <div className="space-y-4 text-sm">
        {mode === "appointment" ? (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const fields = new FormData(e.currentTarget);
              if (!blocked)
                void save({
                  businessId: id,
                  staffId: staff,
                  serviceId: fields.get("service"),
                  customerName: fields.get("client"),
                  dateStr: day,
                  time: fields.get("time"),
                });
            }}
          >
            <h3 className="text-lg font-semibold">
              {tr ? "Yeni randevu" : "Add appointment"}
            </h3>
            <label className="block">
              {tr ? "Müşteri" : "Client name"}
              <input required name="client" maxLength={120} className={input} />
            </label>
            <label className="block">
              {tr ? "Hizmet" : "Service"}
              <select required name="service" className={input}>
                <option value="">
                  {data && !data.services.length
                    ? tr
                      ? "Aktif hizmet yok"
                      : "No active services"
                    : tr
                      ? "Hizmet seçin"
                      : "Choose a service"}
                </option>
                {data?.services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.duration_minutes} {tr ? "dk" : "min"}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              {tr ? "Ekip üyesi" : "Team member"}
              <select
                className={input}
                value={staff}
                onChange={(e) => setStaff(e.target.value)}
              >
                <option value={id}>{tr ? "İşletme sahibi" : "Owner"}</option>
                {data?.team.map((t) => (
                  <option value={t.id} key={t.id}>
                    {t.display_name}
                  </option>
                ))}
              </select>
            </label>
            {away.map((l) => (
              <p key={l.start_date} className="text-xs">
                {tr ? "İzin" : "Time off"} · {l.start_date} – {l.end_date}
              </p>
            ))}
            <div className="grid gap-2 sm:grid-cols-2">
              <label>
                {tr ? "Tarih" : "Date"}
                <input
                  required
                  className={input}
                  type="date"
                  value={day}
                  onChange={(e) => setDay(e.target.value)}
                />
              </label>
              <label>
                {tr ? "Yerel saat" : "Business local time"}
                <input required name="time" className={input} type="time" />
              </label>
            </div>
            {blocked && (
              <p role="alert">
                {tr
                  ? "Ekip üyesi izinli."
                  : "Team member is away on this date."}
              </p>
            )}
            <p>
              {tr
                ? "Yerinde ödeme. İşletmeye bildirim gönderilebilir."
                : "Pay in person. The business may receive a notification."}
            </p>
            <button
              disabled={busy || blocked || !data?.services.length}
              className={button}
            >
              {tr ? "Randevu ekle" : "Create appointment"}
            </button>
          </form>
        ) : (
          <div className="space-y-2">
            <label className="block font-semibold">
              {tr ? "İşletme logosu" : "Business logo"}
              <input
                className={input}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={busy}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  setLogo("");
                  setMessage("");
                  setError("");
                  if (!file) return;
                  setBusy(true);
                  try {
                    setLogo(await downscaleImage(file, 512));
                  } catch {
                    setError(tr ? "Görsel açılamadı." : "Cannot open image.");
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            </label>
            <p>
              {tr
                ? "Makbuzlar için net, kare bir logo seçin."
                : "Choose a clear square logo for receipts."}{" "}
              512 × 512 px
            </p>
            {logo && (
              <>
                <img
                  src={logo}
                  alt={tr ? "Önizleme" : "Preview"}
                  className="h-20 w-20 object-contain"
                />
                <button
                  disabled={busy}
                  className={button}
                  onClick={() => void save()}
                >
                  {tr ? "Logoyu kaydet" : "Save logo"}
                </button>
              </>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
        {message && <p role="status">{message}</p>}
      </div>
    </AdminModal>
  );
}
