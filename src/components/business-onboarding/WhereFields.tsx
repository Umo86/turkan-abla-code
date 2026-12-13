"use client";

import { useId, useState } from "react";
import { X } from "lucide-react";
import { listCities, listAreas } from "@/lib/locations";
import { hasPremises, travelRadiusOptions, usesMiles } from "@/lib/businessOnboarding";
import { postcodeRequiredIn } from "@/lib/markets";
import { CheckRow, ChoiceCards, ErrorLine, TextField } from "./FormFields";
import type { FieldMessages, WhereDraft, WizardT } from "./wizardTypes";

/**
 * Step 4's questions, shaped by the kind of business and its country:
 *   - premises in the UK: postcode, building and street, town, area (optional)
 *   - premises in Europe: street, postcode in the country's format, town
 *   - premises elsewhere: street, postcode (optional), town
 *   - premises in Türkiye: il, ilçe, açık adres; postcode optional
 *   - home-based: "Show only my area until a customer books" ticked by default
 *   - mobile: base town and how far they travel (miles in the UK, km
 *     elsewhere), with an optional list of postcode areas
 * Also used by the dashboard checklist's "Where you work" form.
 */
export default function WhereFields({ country, kind, value, onChange, errors, t }: { country: string; kind: string; value: WhereDraft; onChange: (next: WhereDraft) => void; errors: FieldMessages; t: WizardT }) {
  const premises = hasPremises(kind);
  const isTr = country === "TR";
  const isGb = country === "GB";
  const travels = !premises || value.travelsToo;
  const set = (patch: Partial<WhereDraft>) => onChange({ ...value, ...patch });
  const ilListId = useId();
  const ilceListId = useId();
  const postcodeListId = useId();
  const [postcodeDraft, setPostcodeDraft] = useState("");

  const addPostcode = () => {
    const code = postcodeDraft.trim().toUpperCase();
    if (!code || value.travelPostcodes.includes(code) || value.travelPostcodes.length >= 10) return;
    set({ travelPostcodes: [...value.travelPostcodes, code] });
    setPostcodeDraft("");
  };

  return (
    <div className="space-y-5">
      {premises && (
        <>
          {isTr ? (
            <>
              <TextField label={t("where.trIl")} value={value.city} onChange={(city) => set({ city })} error={errors.city} autoComplete="address-level1" list={ilListId} />
              <datalist id={ilListId}>{listCities("TR").map((name) => <option key={name} value={name} />)}</datalist>
              <TextField label={t("where.trIlce")} value={value.localArea} onChange={(localArea) => set({ localArea })} error={errors.localArea} autoComplete="address-level2" list={ilceListId} />
              <datalist id={ilceListId}>{listAreas("TR", value.city).map((name) => <option key={name} value={name} />)}</datalist>
              <TextField label={t("where.trAddress")} value={value.addressLine} onChange={(addressLine) => set({ addressLine })} error={errors.addressLine} autoComplete="street-address" />
              <TextField label={t("where.postcodeOptional")} value={value.postcode} onChange={(postcode) => set({ postcode })} error={errors.postcode} inputMode="numeric" autoComplete="postal-code" maxLength={5} className="max-w-[12rem]" />
            </>
          ) : (
            <>
              {isGb && <TextField label={t("where.postcode")} value={value.postcode} onChange={(postcode) => set({ postcode })} error={errors.postcode} autoComplete="postal-code" maxLength={8} className="max-w-[12rem]" />}
              <TextField label={t("where.addressLine")} value={value.addressLine} onChange={(addressLine) => set({ addressLine })} error={errors.addressLine} autoComplete="address-line1" />
              {!isGb && <TextField label={postcodeRequiredIn(country) ? t("where.postcode") : t("where.postcodeOptional")} value={value.postcode} onChange={(postcode) => set({ postcode })} error={errors.postcode} autoComplete="postal-code" maxLength={10} className="max-w-[12rem]" />}
              <TextField label={t("where.city")} value={value.city} onChange={(city) => set({ city })} error={errors.city} autoComplete="address-level2" />
              {isGb && <TextField label={t("where.localArea")} value={value.localArea} onChange={(localArea) => set({ localArea })} help={t("where.localAreaHelp")} autoComplete="address-level3" />}
            </>
          )}
          <CheckRow label={t("where.showOnlyArea")} checked={value.showOnlyArea} onChange={(showOnlyArea) => set({ showOnlyArea })} help={t("where.showOnlyAreaHelp")} />
          <CheckRow label={t("where.travelsToo")} checked={value.travelsToo} onChange={(travelsToo) => set({ travelsToo })} />
        </>
      )}

      {travels && (
        <div className={premises ? "rounded-2xl border border-gray-200 bg-gray-50 p-4" : ""}>
          <div className="space-y-5">
            {!premises && (
              <TextField label={t("where.baseTown")} value={value.baseTown} onChange={(baseTown) => set({ baseTown })} error={errors.baseTown} autoComplete="address-level2" list={isTr ? ilListId : undefined} />
            )}
            {!premises && isTr && <datalist id={ilListId}>{listCities("TR").map((name) => <option key={name} value={name} />)}</datalist>}
            <ChoiceCards
              name="travel-radius"
              legend={t("where.radius.legend")}
              columns={2}
              value={value.travelRadiusKm === null ? "" : String(value.travelRadiusKm)}
              onChange={(km) => set({ travelRadiusKm: Number(km) })}
              error={errors.travelRadiusKm}
              options={travelRadiusOptions(country).map((option) => ({ value: String(option.km), label: t(usesMiles(country) ? "where.radius.miles" : "where.radius.km", { n: option.label }) }))}
            />
            <div>
              <label htmlFor={postcodeListId} className="mb-1.5 block text-sm font-semibold text-gray-900">{t("where.postcodes")}</label>
              <div className="flex gap-2">
                <input
                  id={postcodeListId}
                  value={postcodeDraft}
                  onChange={(event) => setPostcodeDraft(event.target.value)}
                  onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addPostcode(); } }}
                  maxLength={10}
                  aria-invalid={errors.travelPostcodes ? true : undefined}
                  aria-describedby={`${postcodeListId}-help${errors.travelPostcodes ? ` ${postcodeListId}-error` : ""}`}
                  className={`min-h-[48px] w-40 rounded-xl border bg-white px-4 text-base uppercase ${errors.travelPostcodes ? "border-red-500" : "border-gray-300"}`}
                />
                <button type="button" onClick={addPostcode} className="min-h-[48px] rounded-xl border border-gray-300 bg-white px-4 font-semibold btn-hover">{t("where.addPostcode")}</button>
              </div>
              <p id={`${postcodeListId}-help`} className="mt-1.5 text-sm text-gray-600">{t("where.postcodesHelp")}</p>
              <ErrorLine id={`${postcodeListId}-error`} message={errors.travelPostcodes} />
              {value.travelPostcodes.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-2">
                  {value.travelPostcodes.map((code) => (
                    <li key={code}>
                      <button type="button" onClick={() => set({ travelPostcodes: value.travelPostcodes.filter((entry) => entry !== code) })} aria-label={t("where.removePostcode", { code })} className="inline-flex min-h-[44px] items-center gap-1.5 rounded border border-gray-300 bg-white px-3 text-sm font-semibold btn-hover">
                        {code} <X size={14} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
