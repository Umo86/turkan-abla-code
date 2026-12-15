"use client";
import { useEffect, useState } from "react";
import { adminHeaders, type AdminUserRow } from "../adminClient";
import { planName, staffLimit, bookingLimit } from "@/lib/plans";
import { useLocale } from "@/context/LocaleContext";
type Plan = {
  resolvedPlan: string;
  smsAllowance: number;
  smsAllowanceUsed: number;
  smsCreditBalance: number;
  subscription?: {
    stripe_subscription_id?: string;
    plan_expires_at?: string;
    plan_id: string;
  };
};
type Member = { id: string; display_name: string };
export default function BusinessOverview({
  business,
  idToken,
  team,
  changed,
}: {
  business: AdminUserRow;
  idToken: string;
  team: () => void;
  changed: () => void;
}) {
  const { locale } = useLocale(),
    tr = locale === "tr",
    t = (en: string, turkish: string) => (tr ? turkish : en);
  const [plan, set] = useState<Plan>(),
    [members, list] = useState<Member[]>(),
    [failure, fail] = useState(false),
    [editing, edit] = useState(false),
    [next, choose] = useState("big"),
    [until, date] = useState(""),
    [busy, lock] = useState(false),
    [message, say] = useState(""),
    [version, reload] = useState(0);
  const id = business.uid;
  useEffect(() => {
    const c = new AbortController();
    async function load(k: string) {
      const r = await fetch(
        "/api/admin/" + k + "?businessId=" + encodeURIComponent(id),
        {
          headers: await adminHeaders(idToken),
          signal: c.signal,
          cache: "no-store",
        },
      );
      if (!r.ok) throw Error();
      return r.json();
    }
    void Promise.allSettled([load("plan"), load("diary")]).then(([p, d]) => {
      if (c.signal.aborted) return;
      if (p.status === "fulfilled") set(p.value);
      if (d.status === "fulfilled") list(d.value.team);
      fail(p.status === "rejected" || d.status === "rejected");
    });
    return () => c.abort();
  }, [id, idToken, version]);
  const current = plan?.resolvedPlan || "free",
    expiry = plan?.subscription?.plan_expires_at,
    linked = !!plan?.subscription?.stripe_subscription_id;
  const choices =
    current === "free" ? ["small", "big"] : current === "small" ? ["big"] : [];
  async function save() {
    if (busy || !plan || linked || !choices.includes(next)) return;
    lock(true);
    say("");
    try {
      const r = await fetch("/api/admin/plan", {
        method: "PATCH",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({
          businessId: id,
          planId: next,
          planInterval: "monthly",
          planExpiresAt: until ? until + "T23:59:59.999Z" : null,
          complimentary: true,
          expectedPlan: current,
          force: false,
        }),
      });
      if (!r.ok) throw Error();
      say(t("Complimentary access granted.", "Ücretsiz erişim verildi."));
      changed();
      date("");
    } catch {
      say(
        t(
          "Upgrade not confirmed. Check the current plan and expiry.",
          "Yükseltme doğrulanamadı. Paket ve bitiş tarihini kontrol edin.",
        ),
      );
    } finally {
      lock(false);
      edit(false);
      set(undefined);
      reload((v) => v + 1);
    }
  }
  const unlimited = t("Unlimited", "Sınırsız");
  return (
    <div className="mb-6 space-y-3">
      {failure && (
        <button className="underline" onClick={() => reload((v) => v + 1)}>
          {t(
            "Some details failed to load. Retry",
            "Bazı bilgiler yüklenemedi. Tekrar dene",
          )}
        </button>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <section
          className="rounded-2xl p-5 text-white space-y-3"
          style={{ background: "#191817" }}
        >
          <p
            className="uppercase text-xs tracking-widest"
            style={{ color: "#e7bf78" }}
          >
            {t("Current package", "Mevcut paket")}
          </p>
          {plan ? (
            <>
              <h2 className="text-2xl font-semibold">
                {planName(current, locale)}
              </h2>
              <p className="text-sm">
                {t("Staff limit", "Personel sınırı")} ·{" "}
                {staffLimit(current) ?? unlimited} &nbsp;{" "}
                {t("Monthly bookings", "Aylık randevu")} ·{" "}
                {bookingLimit(current) ?? unlimited}
              </p>
              <p className="text-sm">
                {t("SMS remaining", "Kalan SMS")} ·{" "}
                {Math.max(0, plan.smsAllowance - plan.smsAllowanceUsed) +
                  plan.smsCreditBalance}
              </p>
              {expiry && current !== "free" && (
                <p>
                  {t("Expires", "Bitiş")} ·{" "}
                  {new Date(expiry).toLocaleDateString(tr ? "tr-TR" : "en-GB", {
                    timeZone: "UTC",
                  })}
                </p>
              )}
              {linked ? (
                <p className="text-sm">
                  {t(
                    "Linked subscription. Complimentary upgrades are disabled.",
                    "Bağlı abonelik. Ücretsiz yükseltme devre dışı.",
                  )}
                </p>
              ) : choices.length > 0 && !editing ? (
                <button
                  className="bg-white text-black rounded-xl px-4 py-2 text-sm font-semibold"
                  onClick={() => {
                    choose(choices[0]);
                    edit(true);
                    say("");
                  }}
                >
                  {t("Complimentary upgrade", "Ücretsiz yükselt")}
                </button>
              ) : null}
              {editing && (
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void save();
                  }}
                >
                  <label className="block">
                    {t("New package", "Yeni paket")}
                    <select
                      className="w-full bg-white text-black rounded-lg p-2"
                      value={next}
                      disabled={busy}
                      onChange={(e) => choose(e.target.value)}
                    >
                      {choices.map((k) => (
                        <option key={k} value={k}>
                          {planName(k, locale)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    {t(
                      "Last day of access (optional, UTC)",
                      "Son erişim günü (isteğe bağlı, UTC)",
                    )}
                    <input
                      type="date"
                      min={new Date().toISOString().slice(0, 10)}
                      className="w-full min-w-0 bg-white text-black rounded-lg p-2"
                      disabled={busy}
                      value={until}
                      onChange={(e) => date(e.target.value)}
                    />
                  </label>
                  <p className="text-sm">
                    {business.businessName} · {planName(next, locale)} ·{" "}
                    {until || t("No expiry", "Süresiz")} ·{" "}
                    {t("No charge", "Ücretsiz")}
                  </p>
                  {until && (
                    <p className="text-sm">
                      {t(
                        "Access returns to Bronze after expiry.",
                        "Süre sonunda Bronz pakete dönülür.",
                      )}
                    </p>
                  )}
                  <button
                    className="rounded-lg bg-white text-black p-2 font-semibold"
                    disabled={busy}
                  >
                    {t("Confirm upgrade", "Yükseltmeyi onayla")}
                  </button>{" "}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => edit(false)}
                  >
                    {t("Cancel", "Vazgeç")}
                  </button>
                </form>
              )}
            </>
          ) : (
            "…"
          )}
          {message && <p role="status">{message}</p>}
        </section>
        <section className="bg-white border rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold">
              {t("Team", "Ekip")} {members && " · " + (members.length + 1)}
            </h2>
            <button className="underline text-sm" onClick={team}>
              {t("View leave", "İzinleri gör")}
            </button>
          </div>
          <div className="overflow-y-auto" style={{ maxHeight: 220 }}>
            {[{ id, display_name: business.email }, ...(members || [])].map(
              (m, j) => (
                <div
                  key={m.id}
                  className="flex items-center gap-3 border-t py-3 text-sm"
                >
                  <span
                    className="rounded-full p-2 text-center font-semibold"
                    style={{ background: "#faf2e3", minWidth: 36 }}
                  >
                    {(m.display_name || "?")[0].toUpperCase()}
                  </span>
                  <span className="min-w-0 break-all">
                    {m.display_name || t("Unnamed", "İsimsiz")}
                  </span>
                  <span className="ml-auto text-gray-500">
                    {j ? t("Staff", "Personel") : t("Owner", "Sahip")}
                  </span>
                </div>
              ),
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
