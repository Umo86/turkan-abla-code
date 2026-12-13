import WhatsAppIcon from "@/components/WhatsAppIcon";
import Link from "next/link";
import Image from "next/image";
import {
  Calendar, CalendarCheck, Users, Contact, CreditCard, BellRing, Megaphone, Star,
  BarChart3, Globe2, QrCode, Gift, Sparkles, ShieldCheck, Clock, MapPin, Smartphone,
  Scissors, Store, TrendingUp, MessageSquare, Repeat, Percent, Wallet, ClipboardList,
  type LucideIcon,
} from "lucide-react";

import { serverT } from "@/utils/serverT";
import { marketingMessages } from "@/lib/i18n/messages/marketing";

// Server-renderable marketing primitives shared by the /business landing page,
// feature detail pages and industry pages. Keep these free of client hooks -
// the ones with built-in copy are async server components that resolve the
// locale themselves, so a caller only ever passes its own strings.

export const MARKETING_ICONS: Record<string, LucideIcon> = {
  calendar: Calendar, calendarCheck: CalendarCheck, users: Users, contact: Contact,
  creditCard: CreditCard, bellRing: BellRing, megaphone: Megaphone, star: Star,
  chart: BarChart3, globe: Globe2, qr: QrCode, gift: Gift, sparkles: Sparkles,
  shield: ShieldCheck, clock: Clock, mapPin: MapPin, phone: Smartphone,
  scissors: Scissors, store: Store, trending: TrendingUp, message: MessageSquare,
  repeat: Repeat, percent: Percent, wallet: Wallet, clipboard: ClipboardList,
};

export function MarketingIcon({ name, size = 22, className }: { name: string; size?: number; className?: string }) {
  const Icon = MARKETING_ICONS[name] || Sparkles;
  return <Icon size={size} className={className} />;
}

/**
 * r43 marketing hero. With a photo it is a split - words on black, the photo
 * beside them (under them on phones) at no more than its own pixel size -
 * instead of a full-bleed, upscaled background. Without one, a black band.
 * The H1 uses the shared .t-h1 token (no responsive text-* that could reset
 * its line-height).
 */
export async function Hero({ eyebrow, headline, sub, primaryLabel, primaryHref = "/business/start", secondaryLabel, secondaryHref, secondaryExternal, backgroundImage }: {
  eyebrow?: string; headline: string; sub?: string;
  primaryLabel?: string; primaryHref?: string; secondaryLabel?: string; secondaryHref?: string; secondaryExternal?: boolean;
  backgroundImage?: string;
}) {
  const t = await serverT(marketingMessages);
  const primary = primaryLabel ?? t("shell.startFree");
  const words = (
    <div className="w-full max-w-[36rem]">
      {eyebrow && <p className="eyebrow mb-4">{eyebrow}</p>}
      <h1 className="t-h1">{headline}</h1>
      {sub && <p className="t-lead mt-5 text-white/80">{sub}</p>}
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Link href={primaryHref} className="btn-gold w-full sm:w-auto">
          {primary}
        </Link>
        {secondaryLabel && secondaryHref && (secondaryExternal ? (
          <a href={secondaryHref} target="_blank" rel="noopener noreferrer" className="btn-outline-dark w-full sm:w-auto">
            <WhatsAppIcon className="h-5 w-5" />
            {secondaryLabel}
          </a>
        ) : (
          <Link href={secondaryHref} className="btn-outline-dark w-full sm:w-auto">
            {secondaryLabel}
          </Link>
        ))}
      </div>
    </div>
  );
  if (!backgroundImage) {
    return (
      <section data-on-dark className="bg-ink text-white">
        <div className="container-page py-16 md:py-24">{words}</div>
      </section>
    );
  }
  return (
    <section data-on-dark className="bg-ink text-white">
      <div className="mx-auto grid max-w-[1440px] lg:min-h-[560px] lg:grid-cols-2">
        <div className="relative aspect-[4/3] w-full sm:aspect-[16/9] lg:order-2 lg:aspect-auto lg:max-h-[640px]">
          <Image src={backgroundImage} alt="" fill preload fetchPriority="high" sizes="(min-width: 1024px) 50vw, 100vw" className="object-cover" />
        </div>
        <div className="flex items-center px-6 py-12 sm:px-10 md:py-16 lg:order-1 lg:px-12 xl:px-20">{words}</div>
      </div>
    </section>
  );
}

export function FeatureGrid({ title, sub, items, columns = 3, dense = false }: {
  title?: string; sub?: string;
  items: { icon: string; title: string; body: string; href?: string }[];
  columns?: 2 | 3 | 4;
  /** Several grids in a row (features overview): less space between them. */
  dense?: boolean;
}) {
  // r43: a numbered grid ("01", "02" ...) in place of icons in tinted circles.
  const cols =
    columns === 2 ? "md:grid-cols-2"
    : columns === 4 ? "md:grid-cols-2 lg:grid-cols-4"
    : "md:grid-cols-2 lg:grid-cols-3";
  return (
    <section className={`container-page ${dense ? "py-12 md:py-16" : "section-y"}`}>
      {title && <h2 className="section-title">{title}</h2>}
      {sub && <p className="section-lede">{sub}</p>}
      <ol className={`mt-10 grid grid-cols-1 gap-x-8 gap-y-10 md:mt-14 ${cols}`}>
        {items.map((item, index) => {
          const body = (
            <>
              <span className="numeral" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
              <h3 className="t-h3 mt-4">{item.title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-gray-600">{item.body}</p>
            </>
          );
          return (
            <li key={item.title} className="border-t border-ink pt-5">
              {item.href ? <Link href={item.href} className="group block [&_h3]:group-hover:underline [&_h3]:underline-offset-4">{body}</Link> : body}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function ScreenshotPlaceholder({ label }: { label: string }) {
  return (
    <div className="max-w-4xl mx-auto px-4">
      <div className="rounded-lg border border-black/[.08] bg-cream aspect-[16/9] flex items-center justify-center px-6">
        <p className="text-gray-600 text-sm font-medium text-center text-balance">{label}</p>
      </div>
    </div>
  );
}

export function StepList({ title, steps }: { title: string; steps: { step: string; body: string }[] }) {
  return (
    <section className="container-page section-y">
      <h2 className="section-title mb-10">{title}</h2>
      <ol className={`grid gap-x-8 gap-y-10 ${steps.length === 4 ? "md:grid-cols-2 lg:grid-cols-4" : "md:grid-cols-3"}`}>
        {steps.map((item, index) => (
          <li key={item.step} className="border-t border-ink pt-5">
            <span className="numeral" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
            <h3 className="t-h3 mt-4">{item.step}</h3>
            <p className="mt-2 text-[15px] leading-relaxed text-gray-600">{item.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

export async function FAQAccordion({ title, faqs }: { title?: string; faqs: { q: string; a: string }[] }) {
  const t = await serverT(marketingMessages);
  return (
    <section className="container-page section-y lg:grid lg:grid-cols-12 lg:gap-12">
      <h2 className="section-title mb-8 lg:col-span-4">{title ?? t("shell.faqTitle")}</h2>
      <div className="border-t border-black/[.12] lg:col-span-8">
        {faqs.map((faq) => (
          <details key={faq.q} className="group border-b border-black/[.12]">
            <summary className="flex min-h-[60px] cursor-pointer list-none items-center justify-between gap-4 py-4 text-base font-semibold [&::-webkit-details-marker]:hidden">
              {faq.q}
              <span aria-hidden="true" className="shrink-0 text-2xl font-light leading-none transition-transform group-open:rotate-45">+</span>
            </summary>
            <p className="max-w-[65ch] pb-5 text-[15px] leading-relaxed text-gray-600">{faq.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export async function CTABand({ headline, sub, primaryLabel, primaryHref = "/business/start" }: {
  headline: string; sub?: string; primaryLabel?: string; primaryHref?: string;
}) {
  const t = await serverT(marketingMessages);
  return (
    <section data-on-dark className="bg-black text-white">
      <div className="container-page flex flex-col gap-8 py-16 md:flex-row md:items-end md:justify-between md:py-20">
        <div>
          <h2 className="section-title max-w-[22ch]">{headline}</h2>
          {sub && <p className="section-lede !text-white/75">{sub}</p>}
        </div>
        <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
          <Link href={primaryHref} className="btn-gold w-full sm:w-auto">
            {primaryLabel ?? t("shell.startFree")}
          </Link>
          <Link href="/pricing" className="btn-outline-dark w-full sm:w-auto">
            {t("shell.comparePlans")}
          </Link>
        </div>
      </div>
    </section>
  );
}

export async function TestimonialRow({ testimonials }: { testimonials: { quote: string; name: string; role: string }[] }) {
  const t = await serverT(marketingMessages);
  return (
    <section className="bg-cream">
      <div className="container-page section-y">
        <h2 className="section-title mb-10">{t("shell.testimonialsTitle")}</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {testimonials.map((item) => (
            <figure key={item.name} className="card-soft p-6 md:p-8">
              <div className="flex gap-1 text-accent-ink mb-3">{Array.from({ length: 5 }).map((_, i) => <Star key={i} size={15} fill="currentColor" />)}</div>
              <blockquote className="text-sm text-gray-700 leading-relaxed">&ldquo;{item.quote}&rdquo;</blockquote>
              <figcaption className="mt-4 text-sm"><span className="font-bold">{item.name}</span> <span className="text-gray-500">· {item.role}</span></figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}
