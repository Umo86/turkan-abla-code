import Link from "next/link";

import { serverT } from "@/utils/serverT";
import { marketingMessages } from "@/lib/i18n/messages/marketing";
import DocToc from "@/components/DocToc";

interface StaticPageProps {
  eyebrow?: string;
  title: string;
  intro?: string;
  /**
   * Optional last-updated date, shown under the title (used by legal pages).
   * Already formatted by the caller - legal pages format it with
   * formatLongDate() so the month name follows the reader's language.
   */
  updated?: string;
  /** Long documents (terms, privacy): a sticky contents list beside the text on desktop. */
  toc?: boolean;
  children: React.ReactNode;
}

/**
 * Shared shell for the platform's informational/legal/marketing pages so they
 * share one premium look. The global Navbar/Footer come from the root layout,
 * so this only renders the page body.
 */
export default async function StaticPage({ eyebrow, title, intro, updated, toc = false, children }: StaticPageProps) {
  const t = await serverT(marketingMessages);

  return (
    <main className="min-h-screen bg-white">
      {/* r43: a plain off-white header (no photo), the h1-doc size. */}
      <header className="border-b border-black/[.08] bg-cream">
        <div className="container-page py-12 md:py-20">
          <div className="max-w-doc">
            {eyebrow && <p className="eyebrow mb-4">{eyebrow}</p>}
            <h1 className="t-h1-doc">{title}</h1>
            {intro && <p className="t-lead mt-5 text-gray-600">{intro}</p>}
            {updated && <p className="mt-5 text-sm text-gray-500">{t("staticPage.lastUpdated", { date: updated })}</p>}
          </div>
        </div>
      </header>

      {/* Body */}
      <div className={`container-page py-12 md:py-16 ${toc ? "lg:grid lg:grid-cols-[14rem_minmax(0,44rem)] lg:gap-16" : ""}`}>
        {toc && <DocToc label={t("staticPage.contents")} />}
        <div className="max-w-doc" data-doc>
          <div className="prose-turkan space-y-10 text-gray-700 leading-relaxed md:space-y-12">{children}</div>

          <div className="mt-12 border-t border-black/[.08] pt-8 text-sm text-gray-600 md:mt-16">
            {t("staticPage.questionsPrefix")}{" "}
            <Link href="/contact" className="font-semibold text-ink underline underline-offset-4">{t("staticPage.questionsLink")}</Link>{" "}
            {t("staticPage.questionsSuffix")}
          </div>
        </div>
      </div>
    </main>
  );
}

/** Anchor id for a section title ("Using Turkan Abla" -> "using-turkan-abla"). */
function sectionId(title: string): string {
  return title
    .toLocaleLowerCase("en")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Reusable heading for sections within a StaticPage body. */
export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 scroll-mt-24">
      <h2 id={sectionId(title) || undefined} className="t-h3 text-ink md:text-2xl">{title}</h2>
      {/* Plain paragraphs and lists are capped at a readable line length; grids and cards keep the full width. */}
      <div className="space-y-3 text-base text-gray-700 leading-relaxed [&>ol]:max-w-[68ch] [&>p]:max-w-[68ch] [&>ul]:max-w-[68ch]">{children}</div>
    </section>
  );
}
