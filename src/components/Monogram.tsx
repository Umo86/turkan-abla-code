import type { ReactNode } from "react";

/**
 * r43: the stand-in for a missing business logo or staff photo - the
 * initials in gold on a black disc (gold on black, 10.6:1), instead of a
 * stock photo of a stranger. `name` is a business or a person; the first
 * letters of the first two words are used ("Ayşe Hair Studio" -> "AH").
 */
export function initialsOf(name: string, locale = "tr"): string {
  const words = name.trim().split(/\s+/).filter((word) => /\p{L}|\p{N}/u.test(word));
  const letters = words.slice(0, 2).map((word) => [...word.replace(/^[^\p{L}\p{N}]+/u, "")][0] || "");
  return letters.join("").toLocaleUpperCase(locale) || "TA";
}

export default function Monogram({
  name,
  size = 40,
  className = "",
  locale,
  icon,
}: {
  name: string;
  /** Drawn instead of the initials - e.g. a group icon for "Any available
   *  professional", whose initials ("AA") would read as a person. */
  icon?: ReactNode;
  /** Diameter in CSS pixels. */
  size?: number;
  className?: string;
  locale?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full bg-ink font-playfair leading-none text-accent ${className}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}
    >
      {icon ?? initialsOf(name, locale)}
    </span>
  );
}
