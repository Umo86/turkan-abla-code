"use client";

import { useId, type ReactNode } from "react";

/**
 * Small accessible form pieces for the business sign-up and the dashboard
 * checklist. Every field has a real <label>, its help and error lines are tied
 * to it with aria-describedby, and an invalid field carries aria-invalid -
 * which is what `focusFirstError()` looks for. Groups of choices are a
 * <fieldset> with a <legend>. Tap targets are 44px or more.
 */

/** Moves focus (and scroll) to the first invalid control after a failed save. */
export function focusFirstError(): void {
  requestAnimationFrame(() => {
    const target = document.querySelector<HTMLElement>("[aria-invalid='true'], [data-field-invalid='true'], [data-group-invalid='true'] input");
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ behavior: "smooth", block: "center" });
  });
}

export function ErrorLine({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} data-field-error className="mt-1.5 text-sm font-semibold text-red-700">
      {message}
    </p>
  );
}

export function TextField({
  label,
  value,
  onChange,
  error,
  help,
  type = "text",
  inputMode,
  autoComplete,
  placeholder,
  maxLength,
  required = false,
  disabled = false,
  name,
  list,
  className = "",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  help?: ReactNode;
  type?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  autoComplete?: string;
  placeholder?: string;
  maxLength?: number;
  required?: boolean;
  disabled?: boolean;
  name?: string;
  list?: string;
  className?: string;
}) {
  const id = useId();
  const describedBy = [help ? `${id}-help` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-gray-900">{label}</label>
      <input
        id={id}
        name={name}
        type={type}
        inputMode={inputMode}
        autoComplete={autoComplete}
        placeholder={placeholder}
        maxLength={maxLength}
        required={required}
        disabled={disabled}
        list={list}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`min-h-[48px] w-full rounded-xl border bg-white px-4 py-3 text-base outline-none transition focus:border-black focus:ring-2 focus:ring-black/10 disabled:bg-gray-100 ${error ? "border-red-500" : "border-gray-300"}`}
      />
      {help && <p id={`${id}-help`} className="mt-1.5 text-sm text-gray-600">{help}</p>}
      <ErrorLine id={`${id}-error`} message={error} />
    </div>
  );
}

export function TextArea({ label, value, onChange, error, help, rows = 4, maxLength, placeholder }: { label: string; value: string; onChange: (value: string) => void; error?: string; help?: ReactNode; rows?: number; maxLength?: number; placeholder?: string }) {
  const id = useId();
  const describedBy = [help ? `${id}-help` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-gray-900">{label}</label>
      <textarea id={id} rows={rows} maxLength={maxLength} placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} aria-invalid={error ? true : undefined} aria-describedby={describedBy} className={`w-full rounded-xl border bg-white px-4 py-3 text-base outline-none focus:border-black focus:ring-2 focus:ring-black/10 ${error ? "border-red-500" : "border-gray-300"}`} />
      {help && <p id={`${id}-help`} className="mt-1.5 text-sm text-gray-600">{help}</p>}
      <ErrorLine id={`${id}-error`} message={error} />
    </div>
  );
}

/** One choice from a short list, as large tappable cards (radio buttons). */
export function ChoiceCards<T extends string>({
  legend,
  help,
  options,
  value,
  onChange,
  error,
  columns = 1,
  name,
}: {
  legend: string;
  help?: ReactNode;
  options: { value: T; label: string; hint?: string }[];
  value: T | "" | null;
  onChange: (value: T) => void;
  error?: string;
  columns?: 1 | 2 | 3;
  name: string;
}) {
  const id = useId();
  const describedBy = [help ? `${id}-help` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  const grid = columns === 3 ? "sm:grid-cols-3" : columns === 2 ? "sm:grid-cols-2" : "";
  return (
    <fieldset aria-describedby={describedBy} data-group-invalid={error ? "true" : undefined}>
      <legend className="mb-1.5 block text-sm font-semibold text-gray-900">{legend}</legend>
      {help && <p id={`${id}-help`} className="mb-2 text-sm text-gray-600">{help}</p>}
      <div className={`grid gap-2 ${grid}`}>
        {options.map((option) => {
          const checked = value === option.value;
          return (
            <label
              key={option.value}
              className={`flex min-h-[52px] cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-base transition ${checked ? "border-black bg-black text-white" : error ? "border-red-400 bg-white" : "border-gray-300 bg-white hover:border-gray-500"}`}
            >
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={checked}
                onChange={() => onChange(option.value)}
                className="h-5 w-5 shrink-0 accent-black"
              />
              <span className="min-w-0">
                <span className="block font-semibold leading-snug">{option.label}</span>
                {option.hint && <span className={`mt-0.5 block text-sm ${checked ? "text-white/80" : "text-gray-600"}`}>{option.hint}</span>}
              </span>
            </label>
          );
        })}
      </div>
      <ErrorLine id={`${id}-error`} message={error} />
    </fieldset>
  );
}

/** Any number of choices, as pill-shaped checkboxes. */
export function ChipGroup({
  legend,
  legendClassName = "mb-2 block text-sm font-semibold text-gray-900",
  options,
  selected,
  onToggle,
  error,
  describedBy,
}: {
  legend: string;
  legendClassName?: string;
  options: { value: string; label: string }[];
  selected: readonly string[];
  onToggle: (value: string) => void;
  error?: boolean;
  describedBy?: string;
}) {
  return (
    <fieldset aria-describedby={describedBy} data-group-invalid={error ? "true" : undefined}>
      <legend className={legendClassName}>{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => {
          const checked = selected.includes(option.value);
          return (
            <label key={option.value} className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded border px-4 py-2 text-sm font-semibold transition focus-within:ring-2 focus-within:ring-black/30 ${checked ? "border-black bg-black text-white" : error ? "border-red-400 bg-white" : "border-gray-300 bg-white hover:border-gray-500"}`}>
              <input type="checkbox" className="sr-only" checked={checked} onChange={() => onToggle(option.value)} aria-invalid={error ? true : undefined} />
              <span aria-hidden="true">{checked ? "✓" : "+"}</span>
              {option.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function CheckRow({ label, checked, onChange, help, error }: { label: ReactNode; checked: boolean; onChange: (checked: boolean) => void; help?: ReactNode; error?: string }) {
  const id = useId();
  const describedBy = [help ? `${id}-help` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <label htmlFor={id} className="flex min-h-[44px] cursor-pointer items-start gap-3 py-2.5 text-base text-gray-900">
        <input id={id} type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} aria-invalid={error ? true : undefined} aria-describedby={describedBy} className="mt-0.5 h-5 w-5 shrink-0 accent-black" />
        <span>{label}</span>
      </label>
      {help && <p id={`${id}-help`} className="ml-8 text-sm text-gray-600">{help}</p>}
      <ErrorLine id={`${id}-error`} message={error} />
    </div>
  );
}
