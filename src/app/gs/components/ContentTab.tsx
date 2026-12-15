"use client";
import { useState, useEffect } from "react";
import { useLocale } from "@/context/LocaleContext";
import { adminHeaders } from "../adminClient";
type Revision = {
  version: number;
  date?: string;
  fields: Record<string, string>;
};
export default function ContentTab({ idToken }: { idToken: string }) {
  const tr = useLocale().locale === "tr",
    t = (a: string, b: string) => (tr ? b : a);
  const pages = {
    privacy: t("Privacy policy", "Gizlilik politikası"),
    terms: t("Terms and conditions", "Şartlar ve koşullar"),
    cookiePolicy: t("Cookie policy", "Çerez politikası"),
    about: t("About us", "Hakkımızda"),
  };
  const [page, choose] = useState("privacy"),
    [locale, language] = useState(tr ? "tr" : "en"),
    [history, list] = useState<Revision[]>([]),
    [fields, edit] = useState<Revision["fields"]>({}),
    [review, preview] = useState(false),
    [message, say] = useState(""),
    [busy, lock] = useState(false),
    [revision, refresh] = useState(0),
    [filter, search] = useState("");
  const url = "/api/admin/content";
  const current = history[0],
    changes = Object.keys(fields).filter(
      (k) => fields[k] !== current?.fields[k],
    );
  useEffect(() => {
    const c = new AbortController();
    (async () => {
      const r = await fetch(url + "?" + new URLSearchParams({ page, locale }), {
        headers: await adminHeaders(idToken),
        cache: "no-store",
        signal: c.signal,
      });
      if (!r.ok) throw Error();
      const d = await r.json();
      if (!c.signal.aborted) {
        list(d.history);
        edit(d.history[0].fields);
      }
    })().catch(() => {
      if (!c.signal.aborted) say(tr ? "Sayfa yüklenemedi" : "Page unavailable");
    });
    return () => c.abort();
  }, [page, locale, idToken, revision, tr]);
  function reset() {
    drop(false);
    list([]);
    edit({});
    preview(false);
    search("");
    say("");
  }
  const [dropping, drop] = useState(false);
  function discard() {
    if (changes.length) {
      drop(true);
      return false;
    }
    return true;
  }
  async function publish() {
    if (!review || !changes.length || busy) return;
    lock(true);
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({
          page,
          locale,
          version: current.version,
          fields,
          confirm: true,
        }),
      });
      if (!r.ok) {
        say(
          r.status === 409
            ? t(
                "Another edit was published. Copy your text and reload before merging.",
                "Başka bir sürüm yayınlandı. Metni kopyalayıp yenileyin.",
              )
            : t(
                "Could not publish. Check for empty text, HTML or changed placeholders.",
                "Boş alanları, HTML ve yer tutucuları kontrol edin.",
              ),
        );
        return;
      }
      reset();
      say(t("Published", "Yayınlandı"));
      refresh((v) => v + 1);
    } catch {
      say(
        t(
          "Save unconfirmed. Reload to check.",
          "Kayıt doğrulanamadı. Sayfayı yenileyin.",
        ),
      );
    } finally {
      lock(false);
    }
  }
  const box = "border rounded-xl p-3 max-w-full bg-white text-sm";
  return (
    <section className="space-y-4 min-w-0">
      <h1 className="text-2xl font-bold">
        {t("Website & policies", "Web sitesi ve politikalar")}
      </h1>
      <p>
        {t(
          "Edit one language at a time. Keep words in braces unchanged. Review the other language separately.",
          "Her dili ayrı düzenleyin. Küme parantezlerindeki ifadeleri koruyun. Diğer dili de kontrol edin.",
        )}
      </p>
      <div className="flex flex-wrap gap-3">
        <select
          aria-label={t("Page", "Sayfa")}
          className={box}
          disabled={busy}
          value={page}
          onChange={(e) => {
            if (discard()) {
              reset();
              choose(e.target.value);
            }
          }}
        >
          {Object.entries(pages).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select
          aria-label={t("Language", "Dil")}
          className={box}
          disabled={busy}
          value={locale}
          onChange={(e) => {
            if (discard()) {
              reset();
              language(e.target.value);
            }
          }}
        >
          <option value="en">English</option>
          <option value="tr">Türkçe</option>
        </select>
        {current && !review && (
          <select
            className={box}
            aria-label={t("Restore revision", "Sürümü geri yükle")}
            value=""
            onChange={(e) => {
              if (e.target.value && discard()) {
                say("");
                drop(false);
                edit(history[Number(e.target.value)].fields);
                search("");
              }
            }}
          >
            <option value="">{t("Load a revision", "Sürüm seç")}</option>
            {history.map((r, j) => (
              <option key={r.version} value={j}>
                {r.version
                  ? "v" +
                    r.version +
                    " · " +
                    new Date(r.date!).toLocaleDateString()
                  : t("Original text", "İlk metin")}
              </option>
            ))}
          </select>
        )}
      </div>
      {changes.length > 0 && !busy && (
        <div>
          {dropping ? (
            <>
              <span>
                {t("Discard unsaved changes?", "Değişiklikler silinsin mi?")}
              </span>{" "}
              <button
                className={box}
                onClick={() => {
                  edit(current.fields);
                  drop(false);
                  preview(false);
                  say("");
                }}
              >
                {t("Confirm discard", "Sil")}
              </button>{" "}
              <button className={box} onClick={() => drop(false)}>
                {t("Keep editing", "Düzenlemeye devam et")}
              </button>
            </>
          ) : (
            <button className={box} onClick={() => drop(true)}>
              {t("Discard changes", "Değişiklikleri sil")}
            </button>
          )}
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {!current ? (
        message ? (
          <button
            onClick={() => {
              say("");
              refresh((v) => v + 1);
            }}
          >
            {t("Reload", "Yenile")}
          </button>
        ) : (
          "…"
        )
      ) : (
        <>
          <div className="flex flex-wrap gap-3 items-center">
            {!review && (
              <input
                className={box}
                placeholder={t("Find a section", "Bölüm ara")}
                value={filter}
                onChange={(e) => search(e.target.value)}
              />
            )}
            <button
              className={box}
              disabled={busy}
              onClick={() => {
                preview(!review);
                say("");
              }}
            >
              {review
                ? t("Back to editing", "Düzenle")
                : t("Review changes", "Değişiklikleri incele")}{" "}
              · {changes.length}
            </button>
            {review && changes.length > 0 && (
              <button
                className="btn-hover bg-black text-white rounded-xl p-3"
                disabled={busy}
                onClick={publish}
              >
                {t("Publish", "Yayınla")} · {pages[page as keyof typeof pages]}{" "}
                ({locale.toUpperCase()})
              </button>
            )}
          </div>
          {review && !changes.length && (
            <p>{t("No changes", "Değişiklik yok")}</p>
          )}
          {(review
            ? changes
            : Object.keys(fields).filter((k) =>
                (k + " " + fields[k])
                  .toLowerCase()
                  .includes(filter.toLowerCase()),
              )
          ).map((k) => (
            <div
              key={k}
              className="rounded-xl border bg-white p-4 space-y-2 break-words"
            >
              <label className="block font-semibold text-sm" htmlFor={k}>
                {k
                  .split(".")
                  .slice(1)
                  .join(" · ")
                  .replace(/([A-Z])/g, " $1")}
              </label>
              {review ? (
                <>
                  <del className="block text-gray-500">{current.fields[k]}</del>
                  <p className="whitespace-pre-wrap">{fields[k]}</p>
                </>
              ) : (
                <textarea
                  id={k}
                  className="w-full rounded-lg border p-3"
                  rows={Math.min(12, Math.ceil(fields[k].length / 60) + 1)}
                  maxLength={12000}
                  value={fields[k]}
                  onChange={(e) => {
                    say("");
                    drop(false);
                    edit({ ...fields, [k]: e.target.value });
                  }}
                />
              )}
            </div>
          ))}
        </>
      )}
    </section>
  );
}
