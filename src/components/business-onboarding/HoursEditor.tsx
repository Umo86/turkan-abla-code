"use client";

import { useState } from "react";
import { Copy } from "lucide-react";
import type { OpeningDay } from "@/lib/businessFields";
import { ErrorLine } from "./FormFields";

export interface HoursEditorCopy {
  open: string;
  close: string;
  isOpen: string;
  closed: string;
  copy: string;
  copied: string;
  dayLabel: (day: string) => string;
  openOn: (day: string) => string;
  errorFor: (day: string) => string | undefined;
}

/**
 * Seven rows, Monday first. Day names are STORED in English (the booking
 * engine compares them byte for byte); only the labels are translated.
 */
export default function HoursEditor({ hours, onChange, copy, groupError }: { hours: OpeningDay[]; onChange: (next: OpeningDay[]) => void; copy: HoursEditorCopy; groupError?: string }) {
  const [notice, setNotice] = useState("");
  const update = (day: string, patch: Partial<OpeningDay>) => {
    setNotice("");
    onChange(hours.map((entry) => (entry.day === day ? { ...entry, ...patch } : entry)));
  };
  const copyMonday = () => {
    const monday = hours.find((entry) => entry.day === "Monday");
    if (!monday) return;
    onChange(hours.map((entry) => (entry.isClosed ? entry : { ...entry, open: monday.open, close: monday.close })));
    setNotice(copy.copied);
  };
  return (
    <div>
      <div className="space-y-2">
        {hours.map((entry) => {
          const error = copy.errorFor(entry.day);
          const label = copy.dayLabel(entry.day);
          const rowId = `hours-${entry.day}`;
          return (
            <fieldset key={entry.day} className={`min-w-0 rounded-xl border p-3 ${error ? "border-red-400" : "border-gray-200"} bg-white`} aria-describedby={error ? `${rowId}-error` : undefined}>
              <legend className="sr-only">{label}</legend>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="w-28 shrink-0 font-semibold text-gray-900" aria-hidden="true">{label}</span>
                <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" checked={!entry.isClosed} onChange={(event) => update(entry.day, { isClosed: !event.target.checked })} aria-label={copy.openOn(label)} className="h-5 w-5 accent-black" />
                  {entry.isClosed ? copy.closed : copy.isOpen}
                </label>
                {!entry.isClosed && (
                  // r28: a fieldset is as wide as its content by default, so on a
                  // 360px phone the two time boxes pushed the open days past
                  // the card's edge (wider than the closed rows). The boxes
                  // now share the row and may shrink.
                  <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
                    <label className="sr-only" htmlFor={`${rowId}-open`}>{`${label}: ${copy.open}`}</label>
                    <input id={`${rowId}-open`} type="time" value={entry.open} onChange={(event) => update(entry.day, { open: event.target.value })} aria-invalid={error ? true : undefined} className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-gray-300 px-1.5 text-base sm:w-[8.5rem] sm:flex-none sm:px-2" />
                    <span aria-hidden="true" className="shrink-0">–</span>
                    <label className="sr-only" htmlFor={`${rowId}-close`}>{`${label}: ${copy.close}`}</label>
                    <input id={`${rowId}-close`} type="time" value={entry.close} onChange={(event) => update(entry.day, { close: event.target.value })} aria-invalid={error ? true : undefined} className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-gray-300 px-1.5 text-base sm:w-[8.5rem] sm:flex-none sm:px-2" />
                  </div>
                )}
              </div>
              <ErrorLine id={`${rowId}-error`} message={error} />
            </fieldset>
          );
        })}
      </div>
      {groupError && <p data-field-error role="alert" className="mt-2 text-sm font-semibold text-red-700">{groupError}</p>}
      <button type="button" onClick={copyMonday} className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-gray-300 bg-white px-4 text-sm font-semibold btn-hover">
        <Copy size={16} aria-hidden="true" /> {copy.copy}
      </button>
      <p aria-live="polite" className="mt-2 text-sm text-green-800 empty:hidden">{notice}</p>
    </div>
  );
}
