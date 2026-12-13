"use client";

import Image from "next/image";
import Link from "next/link";
import { useT } from "@/context/LocaleContext";
import { commonMessages } from "@/lib/i18n/messages/common";

interface NotFoundScreenProps {
  headline?: string;
  message?: string;
}

/**
 * Rendered both from app/not-found.tsx (a server component, which may render a
 * client child) and from the booking pages, which pass their own wording. The
 * defaults come from the shared notFound.* keys rather than being hardcoded.
 */
export default function NotFoundScreen({ headline, message }: NotFoundScreenProps) {
  const t = useT(commonMessages);

  return (
    <main data-on-dark className="grid min-h-[calc(100svh-60px)] bg-ink text-white lg:min-h-[calc(100svh-72px)] lg:grid-cols-2">
      <div className="relative min-h-[260px] lg:order-2 lg:max-h-[880px]">
        <Image src="/elegant_owner.jpg" alt="" fill preload fetchPriority="high" sizes="(min-width: 1024px) 50vw, 100vw" className="object-cover object-[center_25%]" />
      </div>
      <div className="flex items-center px-6 py-14 sm:px-10 lg:px-16 xl:px-20">
        <div className="max-w-xl">
          {/* The eyebrow names the error in plain words; only the generic page
              shows it - booking pages pass their own headline. */}
          {!headline && (
            <p className="eyebrow">{t("notFound.eyebrow")}</p>
          )}
          <p className="mt-3 font-playfair text-7xl leading-none md:text-8xl">404</p>
          <h1 className="t-h1 mt-6">{headline ?? t("notFound.title")}</h1>
          <p className="t-lead mt-4 text-white/75">{message ?? t("notFound.body")}</p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link href="/" className="btn-gold w-full sm:w-auto">
              {t("notFound.cta")}
            </Link>
            <Link href="/discover" className="btn-outline-dark w-full sm:w-auto">
              {t("notFound.ctaDiscover")}
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}
