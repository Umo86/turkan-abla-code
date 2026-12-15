"use client";
import { useEffect, useState } from "react";
import { adminHeaders } from "../adminClient";
import { useLocale } from "@/context/LocaleContext";
type Entry = {
  kind: string;
  source_id: string;
  failed_at: string;
  claimed_at: string;
  attempts: number;
  actor_email: string;
  action: string;
  target: string;
  created_at: string;
  customer_name: string;
  service_name: string;
  staff_name: string;
  date_str: string;
  time_str: string;
};
type Data = { rows?: Entry[]; suspended?: boolean; protected?: boolean };
export default function SupportPanel({
  idToken,
  id,
  name,
  section,
  changed,
}: {
  idToken: string;
  id: string;
  name: string;
  section: string;
  changed: () => void;
}) {
  const tr = useLocale().locale === "tr",
    t = (en: string, turkish: string) => (tr ? turkish : en);
  const [data, set] = useState<Data>(),
    [revision, reload] = useState(0),
    [busy, lock] = useState(false),
    [message, say] = useState(""),
    [reason, explain] = useState(""),
    [pending, ask] = useState<Entry | null | undefined>();
  const url = "/api/admin/support";
  useEffect(() => {
    const ctrl = new AbortController();
    (async () => {
      const r = await fetch(
        url + "?" + new URLSearchParams({ businessId: id, section }),
        {
          signal: ctrl.signal,
          headers: await adminHeaders(idToken),
          cache: "no-store",
        },
      );
      if (!r.ok) throw Error();
      const d = await r.json();
      if (!ctrl.signal.aborted) set(d);
    })().catch(() => {
      if (!ctrl.signal.aborted)
        say(tr ? "Yüklenemedi" : "Could not load records");
    });
    return () => ctrl.abort();
  }, [revision, id, idToken, tr, section]);
  async function submit() {
    if (busy || pending === undefined || !data) return;
    lock(true);
    say("");
    try {
      const action = pending ? "retry" : data.suspended ? "restore" : "suspend";
      const r = await fetch(url, {
        method: "POST",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({
          businessId: id,
          action,
          reason,
          kind: pending?.kind,
          sourceId: pending?.source_id,
          confirm: true,
        }),
      });
      if (!r.ok) throw Error();
      say(
        pending
          ? t(
              "Email accepted by provider",
              "E-posta sağlayıcı tarafından kabul edildi",
            )
          : t("Account updated", "Hesap güncellendi"),
      );
      if (!pending) changed();
      explain("");
    } catch {
      say(
        section === "emails"
          ? t(
              "Send not confirmed. Check eligibility and wait ten minutes before retrying.",
              "Gönderim doğrulanamadı. Tekrar denemeden önce on dakika bekleyin.",
            )
          : t(
              "Change not confirmed. Check account status.",
              "Değişiklik doğrulanamadı. Durumu kontrol edin.",
            ),
      );
    } finally {
      ask(undefined);
      lock(false);
      set(undefined);
      reload((v) => v + 1);
    }
  }
  const action = data?.suspended
    ? t("Restore access", "Erişimi geri ver")
    : t("Suspend account", "Hesabı askıya al");
  const kind = (k: string) =>
    k === "business"
      ? t("Business notification", "İşletme bildirimi")
      : k === "receipt"
        ? t("Shop receipt", "Mağaza makbuzu")
        : t("Booking confirmation", "Randevu onayı");
  const button =
    "rounded-xl border px-4 py-2 font-semibold text-sm disabled:opacity-50";
  return (
    <section className="bg-white rounded-2xl p-5 space-y-4">
      {message && <p role="status">{message}</p>}
      {!data &&
        (message ? (
          <button
            onClick={() => {
              say("");
              reload((v) => v + 1);
            }}
          >
            {t("Refresh", "Yenile")}
          </button>
        ) : (
          t("Loading…", "Yükleniyor…")
        ))}
      {section === "owner" && (
        <>
          <h2 className="font-bold">
            {t("Upcoming appointments", "Yaklaşan randevular")}
          </h2>
          <p>
            {t(
              "Next 50 appointments across the team. You are still signed in as admin.",
              "Ekibin sıradaki 50 randevusu. Yönetici olarak oturumunuz açık.",
            )}
          </p>
        </>
      )}
      {section === "activity" && (
        <h2 className="font-bold">
          {t("Latest 100 admin actions", "Son 100 yönetici işlemi")}
        </h2>
      )}
      {section === "emails" && (
        <p>
          {t(
            "Failed booking confirmations, business notifications and shop receipts. Retries go to the contact on the current record.",
            "Başarısız onaylar, işletme bildirimleri ve makbuzlar güncel kayıttaki adrese gönderilir.",
          )}
        </p>
      )}
      {data && section === "access" && (
        <>
          <h2 className="font-bold">
            {data.suspended
              ? t("Account suspended", "Hesap askıda")
              : t("Account active", "Hesap etkin")}
          </h2>
          {data.protected ? (
            t("Protected account", "Korumalı hesap")
          ) : (
            <>
              <p>
                {t(
                  "Suspension blocks owner access and hides the listing. Existing appointments remain. Restoring access leaves the listing hidden until reviewed.",
                  "Hesap askıya alındığında erişim engellenir ve ilan gizlenir. Randevular korunur. Erişim açıldığında ilan incelemeye kadar gizli kalır.",
                )}
              </p>
              <label className="block">
                {t("Reason for the audit log", "İşlem nedeni")}
                <input
                  value={reason}
                  disabled={pending !== undefined}
                  maxLength={300}
                  onChange={(e) => explain(e.target.value)}
                  className="mt-2 w-full p-3 border rounded-xl"
                />
              </label>
              <button
                className={button}
                disabled={reason.trim().length < 3 || pending !== undefined}
                onClick={() => ask(null)}
              >
                {action}
              </button>
            </>
          )}
        </>
      )}
      {pending !== undefined && (
        <div className="rounded-xl border p-4 space-y-3">
          <p>
            {pending
              ? t("Resend", "Tekrar gönder") +
                " · " +
                kind(pending.kind) +
                " #" +
                pending.source_id.slice(-8)
              : action}{" "}
            · {name}?
          </p>
          <button className={button} disabled={busy} onClick={submit}>
            {t("Confirm", "Onayla")}
          </button>{" "}
          <button disabled={busy} onClick={() => ask(undefined)}>
            {t("Cancel", "Vazgeç")}
          </button>
        </div>
      )}
      {data?.rows?.length === 0 && <p>{t("No records", "Kayıt yok")}</p>}
      {data?.rows?.map((r, j) => (
        <article key={j} className="py-3 border-t text-sm break-words">
          {section === "owner" ? (
            <>
              <strong>
                {r.date_str} · {r.time_str} · {r.service_name}
              </strong>
              <p>
                {r.customer_name} · {r.staff_name || name}
              </p>
            </>
          ) : section === "activity" ? (
            <>
              <strong>
                {r.action.replaceAll(".", " ").replaceAll("_", " ")}
              </strong>
              <p>
                {r.actor_email} ·{" "}
                {new Date(r.created_at).toLocaleString(tr ? "tr-TR" : "en-GB")}
              </p>
              <small className="break-all">{r.target}</small>
            </>
          ) : (
            <>
              <strong>
                {kind(r.kind)} · #{r.source_id.slice(-8)}
              </strong>
              <p>
                {new Date(r.failed_at).toLocaleString(tr ? "tr-TR" : "en-GB")} ·{" "}
                {r.attempts}/5
              </p>
              <button
                className={button}
                disabled={
                  pending !== undefined ||
                  r.attempts >= 5 ||
                  Date.parse(r.claimed_at) > Date.now() - 600000
                }
                onClick={() => {
                  say("");
                  ask(r);
                }}
              >
                {t("Resend", "Tekrar gönder")}
              </button>
            </>
          )}
        </article>
      ))}
    </section>
  );
}
