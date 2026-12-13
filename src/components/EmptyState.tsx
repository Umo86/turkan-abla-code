import type { ReactNode } from "react";

/**
 * r43: the one empty state. A calm, left-aligned block - a short Playfair
 * title, one line of help and at most two actions (primary first) - used by
 * Discover, the local landing pages and the dashboards, so "nothing here yet"
 * reads the same everywhere. `tone="plain"` drops the frame for use inside a
 * card that already has one.
 */
export default function EmptyState({
  title,
  body,
  primary,
  secondary,
  icon,
  tone = "framed",
  className = "",
  headingLevel = "h2",
}: {
  title: string;
  body?: ReactNode;
  /** The main action, usually a <Link className="btn-rose"> or a button. */
  primary?: ReactNode;
  /** An optional second action, usually a text link. */
  secondary?: ReactNode;
  icon?: ReactNode;
  tone?: "framed" | "plain";
  className?: string;
  headingLevel?: "h2" | "h3";
}) {
  const Heading = headingLevel;
  return (
    <div
      className={`${tone === "framed" ? "rounded-lg border border-black/[.08] bg-white px-6 py-10 md:px-10 md:py-14" : "py-8"} ${className}`}
    >
      {icon && <div className="mb-4 text-gray-500" aria-hidden="true">{icon}</div>}
      <Heading className="t-h3 max-w-[28ch] md:text-2xl">{title}</Heading>
      {body && <p className="mt-2 max-w-[56ch] text-[15px] leading-relaxed text-gray-600">{body}</p>}
      {(primary || secondary) && (
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
          {primary}
          {secondary}
        </div>
      )}
    </div>
  );
}
