"use client";

import Link from "next/link";
import { CircleHelp, Mail } from "lucide-react";
import { useT } from "@/context/LocaleContext";
import { commonMessages } from "@/lib/i18n/messages/common";

/**
 * Help and Contact from inside every signed-in dashboard (r30). The public
 * navbar and footer are not shown there, so without these an owner, a
 * customer or a team member had no way to reach /help or /contact. Same
 * labels as the navbar ("Help") and the footer ("Contact Us"), and the same
 * links in every market (Turkey included).
 */
export const DASHBOARD_HELP_LINKS = [
  { href: "/help", key: "nav.help", icon: CircleHelp },
  { href: "/contact", key: "footer.contact", icon: Mail },
] as const;

/** The two links, labelled, for MobileTabBar's `links` (the bottom of the "More" sheet). */
export function useDashboardHelpLinks() {
  const t = useT(commonMessages);
  return DASHBOARD_HELP_LINKS.map(({ href, key, icon }) => ({ href, label: t(key), icon }));
}

/**
 * "sidebar": two rows on the black desktop sidebar.
 * "row": one centred line for a phone menu that has no "More" sheet (staff).
 */
export default function DashboardHelpLinks({ variant, className = "" }: { variant: "sidebar" | "row"; className?: string }) {
  const links = useDashboardHelpLinks();
  if (variant === "row") {
    return (
      <ul className={`flex items-center justify-center gap-2 text-sm font-semibold text-gray-600 ${className}`} data-help-links>
        {links.map(({ href, label, icon: Icon }) => (
          <li key={href}>
            <Link href={href} className="flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 hover:bg-gray-100 hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose">
              <Icon size={16} aria-hidden="true" />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul className={`grid grid-cols-2 gap-1 ${className}`} data-help-links>
      {links.map(({ href, label, icon: Icon }) => (
        <li key={href} className="min-w-0">
          <Link href={href} className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-white/75 transition hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            <Icon size={16} aria-hidden="true" className="shrink-0" />
            <span className="whitespace-nowrap">{label}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
