"use client";

import { useEffect, useRef } from "react";

/**
 * The 6-digit code box used everywhere a code is entered (registration,
 * banner, confirm-email dialog). One real input - so iOS/Android "from
 * Messages/Mail" autofill and password managers work - drawn as six slots.
 * Digits only; pasting "123 456" or "Code: 123456" keeps the six digits; the
 * sixth digit submits by itself.
 */
export default function CodeInput({
  id,
  value,
  onChange,
  onComplete,
  label,
  help,
  error,
  disabled,
  autoFocus,
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  onComplete: (code: string) => void;
  label: string;
  help?: string;
  error?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const submitted = useRef("");

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  useEffect(() => {
    if (value.length < 6) submitted.current = "";
  }, [value]);

  const accept = (raw: string) => {
    const digits = raw.replace(/\D/g, "").slice(0, 6);
    onChange(digits);
    if (digits.length === 6 && submitted.current !== digits && !disabled) {
      submitted.current = digits;
      onComplete(digits);
    }
  };

  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-sm font-semibold text-gray-800">{label}</label>
      {/* The real input is invisible, so the six boxes carry the focus ring. */}
      <div data-code-focus-ring className="relative rounded-xl focus-within:outline-none focus-within:ring-2 focus-within:ring-black focus-within:ring-offset-2" onClick={() => inputRef.current?.focus()}>
        <div aria-hidden="true" className="grid grid-cols-6 gap-2">
          {Array.from({ length: 6 }, (_, index) => (
            <span
              key={index}
              className={`flex h-14 items-center justify-center rounded-xl border bg-white font-mono text-2xl font-semibold ${
                error ? "border-red-400" : index === value.length ? "border-black" : "border-gray-300"
              }`}
            >
              {value[index] ?? ""}
            </span>
          ))}
        </div>
        <input
          ref={inputRef}
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={12}
          value={value}
          disabled={disabled}
          onChange={(event) => accept(event.target.value)}
          onPaste={(event) => {
            event.preventDefault();
            accept(event.clipboardData.getData("text"));
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={[help ? helpId : "", error ? errorId : ""].filter(Boolean).join(" ") || undefined}
          className="absolute inset-0 h-full w-full cursor-text opacity-0"
        />
      </div>
      {error && <p id={errorId} role="alert" className="mt-2 text-sm font-medium text-red-600">{error}</p>}
      {help && <p id={helpId} className="mt-2 text-xs text-gray-500">{help}</p>}
    </div>
  );
}
