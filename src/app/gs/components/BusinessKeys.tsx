"use client";
import { useEffect, useState } from "react";
import { adminHeaders, type AdminUserRow } from "../adminClient";
import { useLocale } from "@/context/LocaleContext";
import type { PublicKeysStatus } from "@/lib/businessStripeKeys";
import { ownStripeKeysMessages } from "@/lib/i18n/messages/ownStripeKeys";
export default function BusinessKeys({
  business,
  idToken,
}: {
  business: AdminUserRow;
  idToken: string;
}) {
  const { locale } = useLocale(),
    tr = locale === "tr";
  const [info, setInfo] = useState<{
    status: PublicKeysStatus;
    publishableKey: string;
  }>();
  const [action, setAction] = useState<"save" | "remove" | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [refresh, setRefresh] = useState(0);
  const [reveal, setReveal] = useState(false);
  const id = business.uid,
    name = business.businessName || business.email;
  const status = info?.status;
  useEffect(() => {
    const ctrl = new AbortController();
    async function load() {
      const response = await fetch(
        "/api/admin/business-keys?businessId=" + encodeURIComponent(id),
        {
          headers: await adminHeaders(idToken),
          cache: "no-store",
          signal: ctrl.signal,
        },
      );
      if (!response.ok) throw new Error();
      const value = await response.json();
      if (!ctrl.signal.aborted) setInfo(value);
    }
    load().catch(() => {
      if (!ctrl.signal.aborted)
        setError(
          tr ? "Anahtar bilgisi yüklenemedi." : "Could not load key status.",
        );
    });
    return () => ctrl.abort();
  }, [id, idToken, refresh, tr]);
  async function update(form: HTMLFormElement) {
    if (!action || busy || !status) return;
    const fields = new FormData(form);
    setBusy(true);
    setError("");
    setNotice("");
    setReveal(false);
    const secret = form.elements.namedItem(
      "secretKey",
    ) as HTMLInputElement | null;
    if (secret) secret.value = "";
    try {
      const response = await fetch("/api/admin/business-keys", {
        method: "POST",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({
          businessId: id,
          action,
          confirm: true,
          accountId: status.accountId,
          last4: status.last4,
          secretKey: fields.get("secretKey"),
          publishableKey: fields.get("publishableKey"),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        const lookup = ownStripeKeysMessages[locale] as Record<string, string>;
        const code = "ownKeys.error." + data.error;
        const text = lookup[code + "." + status.siteMode] || lookup[code];
        setError(
          data.error === "changed"
            ? tr
              ? "Bilgiler değişti. Yenileyin."
              : "Keys changed. Refresh before editing."
            : text && !text.includes("{")
              ? text
              : tr
                ? "Anahtarları ve izinleri kontrol edin."
                : "Check the keys and permissions, then refresh.",
        );
        return;
      }
      setNotice(
        data.webhookDeleted === false
          ? tr
            ? "Anahtarlar kaldırıldı. Stripe webhook ayarlarını kontrol edin."
            : "Keys removed. Check the webhook in Stripe."
          : tr
            ? "Güncellendi."
            : "Updated successfully.",
      );
      setAction(null);
      setInfo(undefined);
      setRefresh((v) => v + 1);
    } catch {
      setError(
        tr
          ? "Durumu kontrol etmek için yenileyin."
          : "Refresh to check whether the change saved.",
      );
    } finally {
      setBusy(false);
    }
  }
  const btn = "rounded-lg bg-black px-4 py-2 text-white disabled:opacity-50";
  return (
    <section className="max-w-3xl space-y-4 rounded-2xl bg-white p-5 text-sm">
      <h2 className="text-xl font-semibold">Stripe · {name}</h2>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!status && !error && <p>{tr ? "Yükleniyor…" : "Loading…"}</p>}
      {status && (
        <>
          <p>
            {tr ? "Ortam" : "Site mode"} · {status.siteMode} ·{" "}
            {status.connected
              ? status.usable
                ? tr
                  ? "Etkin"
                  : "Ready"
                : tr
                  ? "Kontrol gerekli"
                  : "Needs attention"
              : tr
                ? "Kayıtlı anahtar yok"
                : "No business keys saved"}
          </p>
          {status.connected && (
            <div className="space-y-2 break-all rounded-xl bg-gray-50 p-4">
              <p>
                {status.accountName} · {status.accountId} · {status.mode}
              </p>
              <p>
                {tr ? "Yayınlanabilir anahtar" : "Publishable key"} ·{" "}
                <code>{info?.publishableKey || "—"}</code>
              </p>
              <p>
                {tr ? "Gizli anahtar" : "Secret key"} · {status.keyKind} ••••{" "}
                {status.last4}
              </p>
              <p>
                Webhook · {status.webhookOk ? "OK" : tr ? "Eksik" : "Missing"}
              </p>
            </div>
          )}
          {(!status.available || !status.featureOn) && (
            <p>
              {tr
                ? "Anahtar kaydı bu ortamda kapalı."
                : "Saving keys is disabled in this environment."}
            </p>
          )}
          {!action && (
            <div className="flex flex-wrap gap-3">
              {status.available && status.featureOn && (
                <button className={btn} onClick={() => setAction("save")}>
                  {status.connected
                    ? tr
                      ? "Değiştir"
                      : "Replace keys"
                    : tr
                      ? "Anahtar ekle"
                      : "Add keys"}
                </button>
              )}
              {status.connected && (
                <button
                  className="text-red-700 underline"
                  onClick={() => setAction("remove")}
                >
                  {tr ? "Bağlantıyı kaldır" : "Disconnect keys"}
                </button>
              )}
            </div>
          )}
          {action && (
            <form
              className="space-y-4"
              autoComplete="off"
              onSubmit={(e) => {
                e.preventDefault();
                void update(e.currentTarget);
              }}
            >
              {action === "save" && (
                <>
                  <label className="block">
                    {tr ? "Yayınlanabilir anahtar" : "Publishable key"}
                    <input
                      className="mt-1 block w-full rounded-lg border p-3"
                      name="publishableKey"
                      defaultValue={info?.publishableKey}
                      required
                      autoComplete="off"
                    />
                  </label>
                  <label className="block">
                    {tr
                      ? "Kısıtlı veya gizli anahtar"
                      : "Restricted or secret key"}
                    <input
                      className="mt-1 block w-full rounded-lg border p-3"
                      name="secretKey"
                      required
                      type={reveal ? "text" : "password"}
                      autoComplete="new-password"
                    />
                  </label>
                  <button
                    type="button"
                    className="underline"
                    onClick={() => setReveal(!reveal)}
                  >
                    {reveal
                      ? tr
                        ? "Gizle"
                        : "Hide"
                      : tr
                        ? "Girilen anahtarı göster"
                        : "Show new key"}
                  </button>
                  <p>
                    {tr
                      ? "Kısıtlı anahtar kullanın. Kaydettikten sonra yalnızca son dört karakter görünür."
                      : "Use a restricted key where possible. Only the last four characters remain visible after saving."}
                  </p>
                </>
              )}
              <label className="block">
                <input type="checkbox" required />{" "}
                {action === "save"
                  ? tr
                    ? "Bu işletme için anahtarları doğrula, webhook oluştur ve kaydet"
                    : "Verify and save keys and register a webhook for"
                  : tr
                    ? "Bu işletmenin anahtarlarını kaldır. Ödemeler etkilenebilir"
                    : "Remove stored keys and webhook. This may interrupt payments for"}{" "}
                <b>{name}</b>
              </label>
              <button className={btn} disabled={busy}>
                {action === "save"
                  ? tr
                    ? "Doğrula ve kaydet"
                    : "Verify and save"
                  : tr
                    ? "Kaldır"
                    : "Confirm removal"}
              </button>
              <button
                className="ml-4"
                type="button"
                disabled={busy}
                onClick={() => {
                  setAction(null);
                  setReveal(false);
                  setError("");
                }}
              >
                {tr ? "İptal" : "Cancel"}
              </button>
            </form>
          )}
        </>
      )}
    </section>
  );
}
