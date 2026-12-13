"use client";

import { useMemo, useState } from "react";
import { Upload, X, CheckCircle2, AlertTriangle } from "lucide-react";
import { useLocale, useT } from "@/context/LocaleContext";
import { crmMessages } from "@/lib/i18n/messages/crm";
import { formatNumber } from "@/lib/i18n/format";
import { crmFetch } from "@/lib/crm/crmClient";
import {
  IMPORT_FIELDS,
  IMPORT_MAX_BYTES,
  IMPORT_MAX_ROWS,
  guessMapping,
  importSummary,
  mapRows,
  parseCsv,
  validateImport,
  type ImportField,
  type ImportIssue,
} from "@/lib/crm/importCsv";

const FIELD_KEYS: Record<ImportField, `import.field.${ImportField}`> = {
  name: "import.field.name",
  firstName: "import.field.firstName",
  lastName: "import.field.lastName",
  email: "import.field.email",
  phone: "import.field.phone",
  birthday: "import.field.birthday",
  tags: "import.field.tags",
  emailConsent: "import.field.emailConsent",
  smsConsent: "import.field.smsConsent",
  notes: "import.field.notes",
  ignore: "import.field.ignore",
};

const ISSUE_KEYS: Record<ImportIssue, `import.issue.${ImportIssue}`> = {
  no_contact: "import.issue.no_contact",
  bad_email: "import.issue.bad_email",
  bad_phone: "import.issue.bad_phone",
  bad_birthday: "import.issue.bad_birthday",
  duplicate_in_file: "import.issue.duplicate_in_file",
  duplicate_existing: "import.issue.duplicate_existing",
};

const SAMPLE_CSV = "Name,Email,Phone,Birthday,Tags,Email consent,SMS consent\nAyşe Yılmaz,ayse@example.com,07700 900123,14/03/1990,VIP,yes,yes\nJohn Smith,john@example.com,,1985-11-02,,yes,no\n";

export interface ExistingClient {
  id: string;
  email: string;
  phone: string;
}

/**
 * CSV import in three steps: upload -> match columns -> check and import.
 * The preview here is for the owner; /api/crm/import validates everything
 * again on the server.
 */
export default function CrmImportWizard({
  existing,
  country,
  onClose,
  onImported,
}: {
  existing: ExistingClient[];
  country: string;
  onClose: () => void;
  onImported: () => void;
}) {
  const t = useT(crmMessages);
  const { locale } = useLocale();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [error, setError] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<ImportField[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ toCreate: number; toMerge: number; consentsRecorded: number; blockedByOptOut: number } | null>(null);
  const n = (value: number) => formatNumber(locale, value);

  const onFile = async (file: File | undefined) => {
    setError("");
    if (!file) return;
    if (!/\.csv$/i.test(file.name) && file.type !== "text/csv") return setError(t("import.upload.notCsv"));
    if (file.size > IMPORT_MAX_BYTES) return setError(t("import.upload.tooLarge", { rows: n(IMPORT_MAX_ROWS) }));
    const parsed = parseCsv(await file.text());
    if (parsed.length < 2) return setError(t("import.upload.empty"));
    if (parsed.length - 1 > IMPORT_MAX_ROWS) return setError(t("import.upload.tooLarge", { rows: n(IMPORT_MAX_ROWS) }));
    setHeaders(parsed[0]);
    setRows(parsed.slice(1));
    setMapping(guessMapping(parsed[0]));
    setStep(2);
  };

  const mapped = useMemo(() => mapRows(rows, mapping), [rows, mapping]);
  const validated = useMemo(() => validateImport(mapped, existing, { confirmConsent: confirm, defaultCountry: country }), [mapped, existing, confirm, country]);
  const summary = useMemo(() => importSummary(validated), [validated]);
  const hasContact = mapping.includes("email") || mapping.includes("phone");
  const hasConsentColumn = mapping.includes("emailConsent") || mapping.includes("smsConsent");
  const importable = summary.toCreate + summary.toMerge;

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await crmFetch<{ summary: { toCreate: number; toMerge: number; consentsRecorded: number; blockedByOptOut: number } }>("/api/crm/import", {
        body: { rows: mapped, confirmConsent: confirm },
      });
      setResult(response.summary);
      setStep(4);
      onImported();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("err.importFailed"));
    } finally {
      setBusy(false);
    }
  };

  const steps = [t("import.step1"), t("import.step2"), t("import.step3")];
  const sampleHref = `data:text/csv;charset=utf-8,${encodeURIComponent(SAMPLE_CSV)}`;

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="crm-import-title">
      <div className="flex max-h-[100dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl sm:max-h-[90vh] sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <h2 id="crm-import-title" className="font-playfair text-xl font-bold">{t("import.title")}</h2>
          <button type="button" onClick={onClose} aria-label={t("import.close")} className="flex h-11 w-11 items-center justify-center rounded-full btn-hover">
            <X size={20} />
          </button>
        </div>
        {step < 4 && (
          <ol className="flex gap-2 border-b border-gray-100 px-5 py-3 text-xs sm:text-sm">
            {steps.map((label, i) => (
              <li key={label} className={`flex items-center gap-1.5 ${step === i + 1 ? "font-bold text-black" : "text-gray-500"}`}>
                <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs ${step >= i + 1 ? "bg-black text-[#F2BE71]" : "bg-gray-100"}`}>{i + 1}</span>
                <span className={step === i + 1 ? "" : "hidden sm:inline"}>{label}</span>
              </li>
            ))}
          </ol>
        )}

        <div className="flex-1 overflow-y-auto px-5 py-5">
          {error && <p role="alert" className="mb-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

          {step === 1 && (
            <div className="text-center">
              <h3 className="text-lg font-bold">{t("import.upload.title")}</h3>
              <p className="mx-auto mt-2 max-w-lg text-sm text-gray-600">{t("import.upload.body")}</p>
              <label className="mx-auto mt-6 flex min-h-[120px] max-w-md cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-gray-300 p-6 hover:border-black">
                <Upload size={28} aria-hidden />
                <span className="text-sm font-semibold">{t("import.upload.choose")}</span>
                <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
              </label>
              <p className="mt-3 text-xs text-gray-500">{t("import.upload.limits", { rows: n(IMPORT_MAX_ROWS) })}</p>
              <a href={sampleHref} download="turkan-abla-clients-sample.csv" className="mt-2 inline-flex min-h-[44px] items-center text-sm font-semibold underline">
                {t("import.upload.template")}
              </a>
            </div>
          )}

          {step === 2 && (
            <div>
              <h3 className="text-lg font-bold">{t("import.map.title")}</h3>
              <p className="mt-1 text-sm text-gray-600">{t("import.map.body")}</p>
              <div className="mt-4 space-y-3">
                {headers.map((header, i) => (
                  <div key={`${header}-${i}`} className="grid grid-cols-1 gap-1 rounded-xl border border-gray-100 p-3 sm:grid-cols-[1fr_1fr_1fr] sm:items-center sm:gap-3">
                    <p className="text-sm font-semibold break-words">{header || `#${i + 1}`}</p>
                    <p className="truncate text-xs text-gray-500" title={rows[0]?.[i]}>
                      <span className="sm:hidden">{t("import.map.sample")}: </span>
                      {rows[0]?.[i] || "—"}
                    </p>
                    <label>
                      <span className="sr-only">{t("import.map.field")}</span>
                      <select
                        value={mapping[i]}
                        onChange={(e) => setMapping((m) => m.map((v, j) => (j === i ? (e.target.value as ImportField) : v)))}
                        className="min-h-[44px] w-full rounded-lg border border-gray-200 bg-white px-3 text-sm"
                      >
                        {IMPORT_FIELDS.map((field) => (
                          <option key={field} value={field}>{t(FIELD_KEYS[field])}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                ))}
              </div>
              {!hasContact && <p className="mt-3 text-sm text-red-600">{t("import.map.needContact")}</p>}
            </div>
          )}

          {step === 3 && (
            <div>
              <h3 className="text-lg font-bold">{t("import.check.title")}</h3>
              <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <li className="rounded-xl bg-gray-50 p-3 text-sm font-semibold">{t("import.check.new", { count: summary.toCreate })}</li>
                <li className="rounded-xl bg-gray-50 p-3 text-sm">{t("import.check.merge", { count: summary.toMerge })}</li>
                <li className="rounded-xl bg-gray-50 p-3 text-sm">{t("import.check.skipped", { count: summary.skipped })}</li>
              </ul>
              {!hasConsentColumn && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{t("import.check.noConsentColumns")}</p>}
              {hasConsentColumn && (
                <div className="mt-4 rounded-xl border border-gray-200 p-3">
                  <label className="flex min-h-[44px] items-start gap-3 text-sm text-gray-900">
                    <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 rounded border-gray-300" />
                    <span>{t("import.check.confirm")}</span>
                  </label>
                  <p className="mt-1 text-xs text-gray-500">{t("import.check.confirmHint")}</p>
                  <p className="mt-2 text-sm font-semibold">{t("import.check.marketable", { email: n(summary.emailMarketable), sms: n(summary.smsMarketable) })}</p>
                </div>
              )}
              <div className="mt-4 overflow-x-auto rounded-xl border border-gray-100">
                <table className="w-full text-left text-sm">
                  <thead className="bg-gray-50 text-xs text-gray-500">
                    <tr>
                      <th className="p-2 font-medium">{t("import.check.row")}</th>
                      <th className="p-2 font-medium">{t("import.field.name")}</th>
                      <th className="p-2 font-medium">{t("import.check.status")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {validated.slice(0, 30).map((v) => {
                      const issues = [...v.errors, ...v.warnings];
                      return (
                        <tr key={v.index} className="border-t border-gray-50 align-top">
                          <td className="p-2 text-gray-500">{v.index + 2}</td>
                          <td className="p-2">
                            <p className="font-medium break-words">{v.row.name || "—"}</p>
                            <p className="text-xs text-gray-500 break-all">{[v.row.email, v.row.phone].filter(Boolean).join(" · ")}</p>
                          </td>
                          <td className="p-2">
                            {issues.length === 0 ? (
                              <span className="inline-flex items-center gap-1 text-green-700"><CheckCircle2 size={14} aria-hidden /> {t("import.issue.ok")}</span>
                            ) : (
                              issues.map((issue) => (
                                <span key={issue} className={`flex items-center gap-1 text-xs ${v.errors.includes(issue) ? "text-red-600" : "text-amber-700"}`}>
                                  <AlertTriangle size={12} aria-hidden /> {t(ISSUE_KEYS[issue])}
                                </span>
                              ))
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {step === 4 && result && (
            <div className="py-6 text-center">
              <CheckCircle2 size={40} className="mx-auto text-green-600" aria-hidden />
              <h3 className="mt-3 text-lg font-bold">{t("import.done.title")}</h3>
              <p className="mt-2 text-sm text-gray-600">
                {t("import.done.body", { created: n(result.toCreate), merged: n(result.toMerge), consents: n(result.consentsRecorded) })}
              </p>
              {result.blockedByOptOut > 0 && <p className="mt-2 text-sm text-amber-800">{t("import.done.blocked", { count: result.blockedByOptOut })}</p>}
            </div>
          )}
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-gray-100 px-5 py-4 sm:flex-row sm:justify-end">
          {step === 2 || step === 3 ? (
            <button type="button" onClick={() => setStep((s) => (s === 3 ? 2 : 1))} className="min-h-[44px] rounded-xl px-4 text-sm font-semibold text-gray-700 btn-hover">
              {t("import.back")}
            </button>
          ) : null}
          {step === 2 && (
            <button type="button" disabled={!hasContact} onClick={() => setStep(3)} className="min-h-[44px] rounded-xl bg-black px-6 text-sm font-semibold text-white disabled:opacity-40 btn-hover">
              {t("import.next")}
            </button>
          )}
          {step === 3 && (
            <button type="button" disabled={busy || importable === 0} onClick={() => void submit()} className="min-h-[44px] rounded-xl bg-black px-6 text-sm font-semibold text-white disabled:opacity-40 btn-hover">
              {busy ? t("import.importing") : t("import.submit", { count: importable })}
            </button>
          )}
          {step === 4 && (
            <button type="button" onClick={onClose} className="min-h-[44px] rounded-xl bg-black px-6 text-sm font-semibold text-white btn-hover">
              {t("import.done.close")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
